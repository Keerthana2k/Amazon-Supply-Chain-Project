"""Load T-100 with SQL, run the backtest, forecast, and write what the dashboard reads."""
import datetime as dt
import hashlib
import json
import pathlib
import sys
import zipfile

import airportsdata
import duckdb
import numpy as np
import pandas as pd
import requests

import aftermath
import ai
import airlines
import drivers
import hybrid
import model as m
import network

LANES = 18
OLD_START = "2016-01-01"       # The first version of the forecast read 18 lanes from here. It is still scored, to show what changed.
COUNTRY = dict(DE="Germany", KR="South Korea", JP="Japan", GB="United Kingdom", MX="Mexico", CA="Canada", CN="China",
               BR="Brazil", TW="Taiwan", CO="Colombia", FR="France", NL="Netherlands", HK="Hong Kong", BE="Belgium",
               TR="Türkiye", LU="Luxembourg", AE="United Arab Emirates", AU="Australia", IN="India", SG="Singapore",
               CL="Chile", PE="Peru", EC="Ecuador", IE="Ireland", ES="Spain", IT="Italy", QA="Qatar", AR="Argentina",
               CR="Costa Rica", PA="Panama", DO="Dominican Republic", CH="Switzerland", NZ="New Zealand")
CURRENCY = dict(DE="EUR", FR="EUR", NL="EUR", BE="EUR", LU="EUR", GB="GBP", JP="JPY", KR="KRW", MX="MXN", CA="CAD",
                CN="CNY", BR="BRL", HK="HKD", AU="AUD", IN="INR", SG="SGD", ES="EUR", IT="EUR", IE="EUR")


def load(raw="work/raw"):
    out = pathlib.Path("work/csv")
    out.mkdir(parents=True, exist_ok=True)
    for path in sorted(pathlib.Path(raw).glob("*.zip")):
        with zipfile.ZipFile(path) as z:
            biggest = max((i for i in z.infolist() if i.filename.lower().endswith(".csv")), key=lambda i: i.file_size)
            (out / f"{path.stem}.csv").write_bytes(z.read(biggest))
    db = duckdb.connect()
    for name in ("market", "segment"):
        db.execute(f"create table {name} as select * from read_csv('work/csv/{name}-*.csv', union_by_name = true)")
    for name in ("lanes", "factors", "gateways", "spare", "arrivals", "silent"):
        db.execute(pathlib.Path(f"sql/{name}.sql").read_text())
    problems = db.execute(pathlib.Path("sql/quality.sql").read_text()).fetchall()
    if problems:
        raise SystemExit(f"Data quality checks failed: {problems[:10]}")
    return db


def inputs(db):
    """One short code for everything the forecast is made from: the cargo data, the saved factors and our own code.

    Training the factor model on another computer shifts the results slightly. With this code, the daily job can see
    that nothing is new and leave the saved forecast and its test figures as they are.
    """
    rows = [db.execute(f"select YEAR, MONTH, count(*), sum(FREIGHT), sum(MAIL) from {t} group by all order by all").fetchall() for t in ("market", "segment")]
    files = [p for d, ending in (("pipeline", "py"), ("sql", "sql")) for p in sorted(pathlib.Path(d).glob(f"*.{ending}")) if not p.name.startswith("fetch_")]
    seen = hashlib.sha256(json.dumps(rows, default=float).encode())
    for p in [*files, pathlib.Path("data/drivers.csv")]:
        seen.update(p.read_bytes().replace(b"\r\n", b"\n"))
    return seen.hexdigest()[:16]


def exchange_rates(months):
    """Three-month change in each currency against the dollar, by month. Empty if the feed is down."""
    try:
        reply = requests.get("https://api.frankfurter.dev/v1/2015-06-01..", timeout=40,
                             params={"base": "USD", "symbols": ",".join(sorted(set(CURRENCY.values())))})
        reply.raise_for_status()
        rates = pd.DataFrame(reply.json()["rates"]).T.astype(float)
    except Exception as err:
        print("exchange rates unavailable:", type(err).__name__)
        return None, None
    rates.index = pd.to_datetime(rates.index)
    monthly = np.log(rates.resample("MS").mean())
    return (monthly - monthly.shift(3)).reindex(months), rates.index[-1].date().isoformat()


def update_ledger(path, entries, actual):
    """Forecasts are written once and never edited. Scores are added when DOT publishes the month."""
    rows = json.loads(path.read_text()) if path.exists() else []
    key = lambda r: (r["lane"], r["target"], r["data_through"], r.get("model", "nine simple models"))
    have = {key(r) for r in rows}
    rows += [e for e in entries if key(e) not in have]
    for r in rows:
        if "actual" not in r and (r["lane"], r["target"]) in actual:
            r["actual"] = actual[r["lane"], r["target"]]
    path.write_text("[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n")
    return rows


def silent_airlines(db, wide, codes):
    """Airlines missing from the latest month, their usual tonnes, and their usual share of each lane we forecast."""
    rows = db.execute("select * from silent").df()
    rows["last_month"] = pd.to_datetime(rows["last_month"])
    out = []
    for code, r in rows[rows.last_month >= wide.index[-1] - pd.DateOffset(months=24)].groupby("airline"):
        last, total = r.last_month.iloc[0], r.tonnes.sum()
        if total < 500:
            continue
        usual = wide.loc[last - pd.DateOffset(months=11):last].mean()
        share = {x.lane: round(x.tonnes / usual[x.lane], 3) for x in r.itertuples() if x.lane in codes}
        out.append(dict(name=airlines.name(code), callsign=airlines.CALLSIGN.get(code), last=last.strftime("%Y-%m"),
                        tonnes=round(total), share={k: v for k, v in share.items() if v >= 0.01}))
    return sorted(out, key=lambda a: -a["tonnes"])


def main(data="site/data", pipeline=None, force=False):
    data = pathlib.Path(data)
    data.mkdir(parents=True, exist_ok=True)
    db = load()
    frame = db.execute("select * from lanes").df()
    frame["month"] = pd.to_datetime(frame["month"])
    wide = {c: frame.pivot(index="month", columns="lane", values=c).fillna(0)
            for c in ("tonnes", "freighter_tonnes", "freighter_payload")}
    codes = list(wide["tonnes"].iloc[-12:].mean().sort_values(ascending=False).index[:LANES])
    Y, months = wide["tonnes"][codes].values, wide["tonnes"].index
    cubes = {h: m.forecast_cube(Y, h) for h in range(1, m.LAG + max(m.LEADS) + 1)}
    n, levels = len(Y), ai.QUANTILES
    drivers.add(drivers.shift(months[-1].strftime("%Y-%m"), m.LAG))
    made_from, saved = inputs(db), data / "model.json"
    if not force and saved.exists() and json.loads(saved.read_text()).get("inputs") == made_from:
        return print("Nothing new since the last forecast, so it stays as it is. Add --force to run it again.")
    pipeline = pipeline or ai.load()
    first = n - m.TEST - m.LAG - network.FIRST - 1                         # The network replay looks this far back.
    ours, latest = hybrid.quantile_cubes(hybrid.panel(db), codes, first, pipeline)
    brain = ours["hybrid"]
    tested, scores, miss, inside = m.backtest(Y, cubes, brain, levels)
    # The same bookings with parts of the method taken away.
    old = ai.quantile_cubes(Y[-(n - months.get_loc(OLD_START)):], max(cubes), n - months.get_loc(OLD_START) - m.TEST - max(cubes), pipeline)
    old = {h: np.concatenate([np.full((months.get_loc(OLD_START), *q.shape[1:]), np.nan), q]) for h, q in old.items()}
    for name, cube in (("alone", ours["ai"]), ("factors", ours["factors"]), ("before", old)):
        scores[name] = m.score(Y, cube, levels)
    why = hybrid.reasons(latest, len(codes))
    volume = Y[tested]
    ahead = pd.date_range(months[-1], periods=max(cubes) + 1, freq="MS")[1:]
    text = lambda d: d.strftime("%Y-%m")
    leads = [m.LAG + b for b in m.LEADS]

    final = {h: brain[h][n - 1 + h] for h in cubes}                        # lanes x quantiles
    book = {(h, p): m.booking(final[h], levels, p) for h in leads for p in m.PREMIUMS}
    rival = {(h, p): m.pool_booking(cubes[h], Y, n - 1 + h, h, p) for h in leads for p in m.PREMIUMS}
    curves = [m.waiting_curve(scores["ai"][a], volume) for a in range(len(m.PREMIUMS))]

    change, fx_day = exchange_rates(months.append(ahead))
    gate = None
    if change is not None:
        h = m.LAG + 1
        signal = np.full((n + h, len(codes)), np.nan)
        for j, c in enumerate(codes):
            if c in CURRENCY:
                # A booking made one month ahead sees exchange rates up to the month before it.
                signal[2:, j] = change[CURRENCY[c]].values[:n + h - 2]
        plain, with_fx, passed = m.signal_gate(Y, cubes[h], h, signal)
        gate = dict(name="Exchange rates", through=fx_day, error_without=round(float(plain), 4),
                    error_with=round(float(with_fx), 4), used=bool(passed))

    gates = db.execute("select lane, airport, tonnes, share from gateways order by tonnes desc").df()
    spare = db.execute("select lane, airport, tonnes from spare").df()
    arrive = dict(db.execute("select lane, airport from arrivals").fetchall())
    lanes = []
    for j, c in enumerate(codes):
        g = gates[(gates.lane == c)]
        top = g[g.share >= 0.02]
        tail = slice(-48, None)
        fp = wide["freighter_payload"][c].iloc[-12:].sum()
        lanes.append(dict(
            code=c, name=COUNTRY.get(c, c),
            history=[round(v) for v in Y[tail, j]],
            freighter_payload=[round(v) for v in wide["freighter_payload"][c].values[tail]],
            freighter_fill=round(wide["freighter_tonnes"][c].iloc[-12:].sum() / fp, 3) if fp else None,
            arrives=arrive[c],
            range=[[round(v) for v in final[h][j]] for h in cubes],
            simple=[[round(v) for v in cubes[h][n - 1 + h, j]] for h in leads],
            book=[[round(book[h, p][j]) for p in m.PREMIUMS] for h in leads],
            rival=[[round(rival[h, p][j]) for p in m.PREMIUMS] for h in leads],
            regret=[[round(curves[a][b, j], 5) for a in range(len(m.PREMIUMS))] for b in range(len(m.LEADS))],
            why=[[round(float(v), 1) for v in row] for row in why[j]],
            miss=[round(miss[b, :, j].sum() / volume[:, j].sum(), 4) for b in range(len(m.LEADS))],
            gateways={r.airport: round(r.tonnes / 365, 2) for r in top.itertuples()},
            spare={r.airport: round(r.tonnes, 1) for r in spare[spare.lane == c].itertuples() if r.tonnes >= 1}))

    total = volume.sum()
    table = []
    for a, p in enumerate(m.PREMIUMS):
        for b, lead in enumerate(m.LEADS):
            row = dict(premium=p, lead=lead)
            for k, v in scores.items():
                row[k] = round(v[a, b].sum() / total, 5)
            for k in ("pool", "accuracy", "average", "alone", "before"):
                row[f"vs_{k}"] = [round(x, 4) for x in m.saving_range(scores["ai"][a, b], scores[k][a, b])]
            table.append(row)
    fresh = [dict(r, fresh=round(r["fresh"], 5), late=round(r["late"], 5), saving=[round(x, 4) for x in r["saving"]])
             for r in m.value_of_fresh_data(Y, ours["ai"], levels)]     # The AI alone on both sides, so that only the age of the data differs.
    now = dt.datetime.now(dt.timezone.utc)
    known = airportsdata.load("IATA")
    used = {l["arrives"] for l in lanes} | {a for l in lanes for a in (*l["gateways"], *l["spare"])}
    places = {a: dict(at=[round(known[a]["lat"], 2), round(known[a]["lon"], 2)], city=network.CITY.get(a, known[a]["city"]))
              for a in sorted(used) if a in known}
    result = dict(
        built=now.isoformat(timespec="seconds"), inputs=made_from, data_through=text(months[-1]),
        history_months=[text(d) for d in months[-48:]], forecast_months=[text(d) for d in ahead],
        data_from=text(months[0]), lag=m.LAG, leads=m.LEADS, premiums=m.PREMIUMS, levels=levels, names=m.NAMES, groups=list(hybrid.GROUPS),
        places=places, tested=[text(months[tested[0]]), text(months[tested[-1]])],
        coverage=[round(inside[b].mean(), 3) for b in range(len(m.LEADS))],
        error=[round(miss[b].sum() / total, 4) for b in range(len(m.LEADS))],
        backtest=table, fresh=fresh, aftermath=aftermath.study(db, Y, brain, codes, months, airlines.name), signal=gate, silent=silent_airlines(db, wide["tonnes"], codes), lanes=lanes)
    p = m.PREMIUMS.index(1.3)
    middle, low, high = levels.index(0.5), levels.index(0.1), levels.index(0.9)
    entries = [dict(model=hybrid.NAME, made=now.date().isoformat(), data_through=result["data_through"], lane=l["code"],
                    target=text(ahead[h - 1]), lead=lead, forecast=l["range"][h - 1][middle],
                    low=l["range"][h - 1][low], high=l["range"][h - 1][high], book=l["book"][b][p], rival=l["rival"][b][p])
               for l in lanes for b, (lead, h) in enumerate(zip(m.LEADS, leads))]
    actual = {(c, text(d)): round(wide["tonnes"][c][d]) for c in codes for d in months}
    ledger = update_ledger(data / "ledger.json", entries, actual)
    result["ledger"] = dict(forecasts=len(ledger), scored=sum("actual" in r for r in ledger),
                            first=ledger[0]["made"])
    (data / "model.json").write_text(json.dumps(result, separators=(",", ":")))
    print("lanes", len(lanes), "through", result["data_through"], "signal", gate)
    network.write(db, airlines.name, data, pipeline, lanes={c: {h: brain[h][:, j] for h in brain} for j, c in enumerate(codes)})


if __name__ == "__main__":
    main(force="--force" in sys.argv)
