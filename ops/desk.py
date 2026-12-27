"""Build what the operations desk reads: accuracy, causes of misses, space, risks and data checks.

Run after pipeline/run_model.py. It reads the same forecasts and never changes them.
    python ops/desk.py
"""
import datetime as dt
import hashlib
import json
import pathlib
import sys

import airportsdata
import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).parent
sys.path[:0] = [str(HERE), str(HERE.parent / "pipeline"), str(HERE.parent / "analysis")]
import ai
import airlines
import hybrid
import model as m
import network
import own
import risks
import run_model
from excel import NAMES

LATE = network.LATE
COUNTRIES = NAMES | dict(AZ="Azerbaijan", BN="Brunei", BY="Belarus", CI="Ivory Coast", CV="Cape Verde", KZ="Kazakhstan", PK="Pakistan", RO="Romania", RU="Russia", RW="Rwanda", SK="Slovakia", TH="Thailand",
                         AM="Armenia", LK="Sri Lanka", OM="Oman", TZ="Tanzania", WS="Samoa", TO="Tonga", NC="New Caledonia", GP="Guadeloupe", MQ="Martinique", BG="Bulgaria", AO="Angola", HR="Croatia", LR="Liberia")
LEADS = (1, 3, 6)                                # Months ahead shown in the accuracy view.
LOW, MIDDLE, HIGH = (ai.QUANTILES.index(q) for q in (0.1, 0.5, 0.9))
CLASSES = dict(F="Passenger airline flights", G="Scheduled freighters", L="Charter passenger flights", P="Charter freighters")
CHECKS = [   # File, name, limit for "look", limit for "problem", unit, what it means for the forecast, what to ask the data team
    ("missing_airlines", "Every usual airline has filed", 1000, 4000, "tonnes",
     "Forecasts on that airline's lanes are likely too low.", "Has this airline's report arrived late, moved to another code, or stopped?"),
    ("legs_as_trips", "Trips are not filed as flight legs", 500, 1500, "tonnes",
     "Demand looks too high in that month, and next year's forecast for the same season may copy it.", "Was the market table filled from the segment table for this airline?"),
    ("network_swing", "Total is in line with last year", 0.15, 0.25, "share",
     "A partial file would pull every forecast down.", "Is the newest month complete?"),
    ("country_jumps", "No country jumps without a reason", 1, 4, "count",
     "A real change needs a new plan. A filing error needs a correction.", "Did an airline change the country or airport code it files under?"),
    ("repeated_rows", "No row is counted twice", 50, 500, "tonnes",
     "Cargo is overstated.", "Can the repeated rows be removed at the source?"),
    ("overfull_flights", "No flight carries more than it can lift", 1, 100, "tonnes",
     "Space or cargo is wrong, so how full flights are cannot be trusted.", "Which field is wrong, the weight or the payload?"),
]


MORE = dict(LH="Lufthansa", UA="United Airlines", DL="Delta Air Lines", AA="American Airlines", QT="Avianca Cargo", LY="El Al", SK="SAS", PR="Philippine Airlines",
            JX="Starlux", KU="Kuwait Airways", MS="EgyptAir", RJ="Royal Jordanian", TN="Air Tahiti Nui", HA="Hawaiian Airlines", AZ="ITA Airways", AM="Aeromexico", DE="Condor",
            KE="Korean Air", CX="Cathay Pacific", BA="British Airways", AF="Air France", KL="KLM", NH="ANA", JL="Japan Airlines", BR="EVA Air", LA="LATAM", UC="LATAM Cargo Chile",
            CA="Air China", MU="China Eastern", CK="China Cargo Airlines", ET="Ethiopian Airlines", VS="Virgin Atlantic", EY="Etihad", LX="Swiss", IB="Iberia", QF="Qantas", AV="Avianca", CM="Copa")


def airline(code):
    """The airline's name, or its code if we do not know it."""
    known = airlines.name(code)
    return MORE.get(code, code) if known == code else known


class Lazy:
    """The AI model is loaded only if a forecast is missing from the saved files."""
    model = None

    def __getattr__(self, name):
        Lazy.model = Lazy.model or ai.load()
        return getattr(Lazy.model, name)


def text(d):
    return pd.Timestamp(d).strftime("%Y-%m")


def tonnes(v):
    return round(float(v), 1) if abs(v) < 10 else round(float(v))


def by_lane(db, codes, group):
    """{lane: months x groups}, for the airline, US airport or kind of flight that carried the cargo."""
    d = db.execute(f"""select DEST_COUNTRY as lane, coalesce({group}, 'NA') as part, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as t
                       from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2016 group by all""").df()
    d["month"] = pd.to_datetime(d["month"])
    return {c: d[d.lane == c].pivot(index="month", columns="part", values="t") for c in codes}


def split_miss(table, months, t, h, forecast):
    """Share the forecast out by who carried the lane in the year known at the time, then compare with who carried it.

    The differences add up to the whole miss. Returns {part: (expected, actual)}.
    """
    known = table.reindex(months[t - h - 11:t - h + 1]).fillna(0).sum()
    actual = table.reindex(months[t:t + 1]).fillna(0).iloc[0]
    expected = known / known.sum() * forecast
    return {k: (float(expected[k]), float(actual[k])) for k in table.columns if expected[k] >= 0.5 or actual[k] >= 0.5}


def part(share):
    return "all" if share >= 0.95 else f"{share:.0%}"


def verdict(parts, actual, forecast, inside, name):
    """One plain sentence about where the miss came from, and a tag. It says "unclear" when it is unclear."""
    miss = actual - forecast
    if inside:
        return "normal", "Inside the likely range. No cause is needed."
    side = np.sign(miss)
    moved = sorted(((a - e) * side, k, e, a) for k, (e, a) in parts.items())[::-1]
    top, k, e, a = moved[0]
    share = top / abs(miss)
    if side < 0 and a == 0 and e >= 0.05 * forecast:
        return "missing", f"{name(k)} usually carries {e / forecast:.0%} of this lane and shows nothing this month. That explains {part(share)} of the miss. Check its report before changing the plan."
    if e == 0 and share >= 0.4:
        return "new", f"{name(k)} is new on this lane and explains {part(share)} of the miss."
    if share >= 0.5:
        return "one", f"{name(k)} alone explains {part(share)} of the miss."
    same = sum(e for g, _, e, _ in moved if g > 0) / max(sum(e for *_, e, _ in moved), 1)
    if same >= 0.7:
        return "broad", f"Airlines that carry {same:.0%} of this lane all moved the same way, so demand itself probably changed."
    return "unclear", "Airlines moved in different directions. The data does not show one clear cause."


def causes(db, Y, months, codes, ranges, lead=3):
    """For each lane and test month: the miss split by airline, US airport and kind of flight."""
    dims = dict(airline=("UNIQUE_CARRIER", airline), airport=("ORIGIN", str), flight=("CLASS", lambda c: CLASSES.get(c, c)))
    tables = {d: by_lane(db, codes, column) for d, (column, _) in dims.items()}
    out, h = {}, lead + m.LAG
    for j, c in enumerate(codes):
        rows = []
        for t in range(len(Y) - m.TEST, len(Y)):
            q = ranges[h][t, j]
            forecast, inside = q[MIDDLE], q[LOW] <= Y[t, j] <= q[HIGH]
            row, first = dict(month=text(months[t])), None
            for d, (_, name) in dims.items():
                parts = split_miss(tables[d][c], months, t, h, forecast)
                first = first or parts
                big = sorted(parts, key=lambda k: -abs(parts[k][1] - parts[k][0]))
                rest = [sum(parts[k][i] for k in big[6:]) for i in (0, 1)]
                row[d] = [[name(k), tonnes(parts[k][0]), tonnes(parts[k][1])] for k in big[:6]] + ([["All others", *map(tonnes, rest)]] if big[6:] else [])
            row["tag"], row["why"] = verdict(first, Y[t, j], forecast, inside, airline)
            rows.append(row)
        out[c] = rows
    return out, tables


def accuracy(Y, cubes, ranges, months):
    """Everything needed to work out any accuracy measure: actual, forecast, range, booking and three simpler forecasts."""
    t, out = np.arange(len(Y) - m.TEST, len(Y)), {}
    for lead in LEADS:
        h = lead + m.LAG
        q, simple = ranges[h][t], cubes[h][t]
        out[lead] = dict(middle=q[..., MIDDLE], low=q[..., LOW], high=q[..., HIGH], book=m.booking(q, ai.QUANTILES, LATE),
                         last=simple[..., 0], year=simple[..., 4], average=simple.mean(2))
        out[lead] = {k: [[round(float(x)) for x in r] for r in v] for k, v in out[lead].items()}
    return dict(months=[text(months[i]) for i in t], actual=[[round(float(x)) for x in r] for r in Y[t]], leads=out)


def space(db, codes, months):
    """Lift offered and used on each lane: all flights, and freighters alone."""
    d = db.execute("""select DEST_COUNTRY as lane, make_date(YEAR, MONTH, 1) as month, sum(PAYLOAD) / 2204.62 as lift,
                             coalesce(sum(PAYLOAD) filter (AIRCRAFT_CONFIG = 2), 0) / 2204.62 as freighter,
                             coalesce(sum(FREIGHT + MAIL) filter (AIRCRAFT_CONFIG = 2), 0) / 2204.62 as used
                      from segment where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' group by all""").df()
    d["month"] = pd.to_datetime(d["month"])
    last = months[-36:]
    return {c: {k: [round(float(v)) for v in d[d.lane == c].set_index("month")[k].reindex(last).fillna(0)] for k in ("lift", "freighter", "used")} for c in codes}


def checks(db, months):
    """Run every data check on each of the last 24 months."""
    last, out = [pd.Timestamp(d) for d in months[-24:]], []
    for file, name, look, problem, unit, effect, ask in CHECKS:
        sql = (HERE / "checks" / f"{file}.sql").read_text()
        got = {pd.Timestamp(d): (float(v or 0), t or "") for d, v, t in db.execute(f"select month, value, detail from ({sql.strip().rstrip(';')})").fetchall()}
        rows = []
        for d in last:
            v, detail = got.get(d, (0.0, ""))
            codes = [x for x in detail.split(", ") if x] if file != "repeated_rows" else [detail] if detail else []
            named = codes if file in ("country_jumps", "repeated_rows") else [airline(x) for x in codes]
            state = "problem" if abs(v) >= problem else "look" if abs(v) >= look else "ok"
            rows.append([state, round(v, 3) if unit == "share" else tonnes(v), named[:6]])
        out.append(dict(id=file, name=name, look=look, problem=problem, unit=unit, effect=effect, ask=ask, sql=sql.strip(), rows=rows))
    known = airportsdata.load("IATA")
    odd = {}
    for d, a, t in db.execute("""select make_date(YEAR, MONTH, 1) as month, ORIGIN, sum(FREIGHT + MAIL) / 2204.62 from market
                                 where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2021 group by all having sum(FREIGHT) > 0""").fetchall():
        if a not in known:
            v = odd.setdefault(pd.Timestamp(d), [0.0, []])
            v[0] += t
            v[1].append(a)
    rows = [["problem" if odd.get(d, [0])[0] >= 500 else "look" if odd.get(d, [0])[0] >= 50 else "ok", tonnes(odd.get(d, [0.0])[0]), odd.get(d, [0, []])[1][:6]] for d in last]
    out.append(dict(id="unknown_airports", name="Every airport code is known", look=50, problem=500, unit="tonnes", effect="The cargo cannot be placed on a route.",
                    ask="Is this a new airport, or a typing error?", sql="-- Compares each origin code with the public IATA airport list, in ops/desk.py.", rows=rows))
    return dict(months=[text(d) for d in last], checks=out)


def overstated(db, months, codes):
    """Months in which an airline filed flight legs as trips, and roughly how much too high each lane looks.

    The estimate compares the airline's cargo on the lane with the nearest months that were filed as usual.
    """
    sql = (HERE / "checks" / "legs_as_trips.sql").read_text().replace("select month, sum(usual) as value, string_agg(airline, ', ') as detail", "select month, airline, usual").replace("group by month;", "")
    bad = [(pd.Timestamp(d), a, u) for d, a, u in db.execute(sql).fetchall() if pd.Timestamp(d) >= months[-24]]
    out = []
    for d, a, usual in sorted(bad):
        spoiled = {x for x, b, _ in bad if b == a}
        near = sorted((x for x in months if x not in spoiled and abs((x - d).days) < 100), key=lambda x: abs((x - d).days))[:2]
        rows = db.execute("""select DEST_COUNTRY, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 from market
                             where ORIGIN_COUNTRY = 'US' and UNIQUE_CARRIER = ? group by all""", [a]).df()
        rows.columns = ["lane", "month", "t"]
        rows["month"] = pd.to_datetime(rows["month"])
        wide = rows.pivot(index="month", columns="lane", values="t").fillna(0)
        extra = wide.loc[d] - wide.loc[near].mean()
        out.append(dict(airline=airline(a), month=text(d), tonnes=round(usual), lanes={c: round(float(extra[c])) for c in codes if c in extra and extra[c] >= 200}))
    return out


def fingerprint(model):
    seen = hashlib.sha256(str(model.get("inputs")).encode())
    for p in sorted([*HERE.glob("*.py"), *HERE.glob("checks/*.sql")]):
        if p.name not in ("reports.py", "send.py", "workbook.py"):
            seen.update(p.read_bytes().replace(b"\r\n", b"\n"))
    return seen.hexdigest()[:16]


def main(data="site/data", force=False):
    data = pathlib.Path(data)
    model = json.loads((data / "model.json").read_text())
    made_from, saved = fingerprint(model), data / "desk.json"
    if not force and saved.exists() and json.loads(saved.read_text()).get("inputs") == made_from:
        return print("The desk is up to date.")
    db = run_model.load()
    frame = db.execute("select lane, month, tonnes from lanes").df()
    frame["month"] = pd.to_datetime(frame["month"])
    wide = frame.pivot(index="month", columns="lane", values="tonnes").fillna(0)
    codes, months = [l["code"] for l in model["lanes"]], wide.index
    Y, n = wide[codes].values, len(wide)
    first = n - 2 * m.TEST - m.LAG - max(m.LEADS) - 1          # Also covers the practice months, on which the risk signs and the own-data method were chosen.
    ranges = hybrid.quantile_cubes(hybrid.panel(db), codes, first, Lazy())[0]["hybrid"]
    cubes = {h: m.forecast_cube(Y, h) for h in {b + m.LAG for b in LEADS}}
    why, tables = causes(db, Y, months, codes, ranges)
    share = {c: tables["airline"][c].reindex(months[-12:]).fillna(0).sum() for c in codes}
    flaws = overstated(db, months, codes)
    result = dict(
        built=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), inputs=made_from, data_through=text(months[-1]), late=LATE, names=COUNTRIES,
        lanes=[dict(code=l["code"], name=l["name"]) for l in model["lanes"]],
        total=[round(float(v)) for v in wide.sum(axis=1).iloc[-48:]], total_months=[text(d) for d in months[-48:]],
        accuracy=accuracy(Y, cubes, ranges, months), space=space(db, codes, months), space_months=[text(d) for d in months[-36:]],
        airlines={c: [[airline(a), round(float(v / share[c].sum()), 3)] for a, v in share[c].sort_values(ascending=False).items() if v / share[c].sum() >= 0.02][:10] for c in codes},
        checks=checks(db, months), overstated=flaws,
        risks=risks.study(Y, ranges, tables, months, codes),
        own=own.study(db, wide, codes, months, ranges))
    saved.write_text(json.dumps(result, separators=(",", ":")))
    (data / "causes.json").write_text(json.dumps(why, separators=(",", ":")))
    print("desk", len(codes), "lanes through", result["data_through"])


if __name__ == "__main__":
    main(force="--force" in sys.argv)
