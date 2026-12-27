"""The whole network: every US airport to every country, planned six months ahead.

A person cannot recheck thousands of plans each month. This finds the few worth checking.
1. Forecast every route and book each month six months ahead.
2. When new data arrives, work out how much each plan would save if it were changed.
3. Show people the plans with the largest expected saving. Leave the rest alone.
The replay tests this on past months, against other ways of choosing which plans to check.
"""
import hashlib
import json
import pathlib

import airportsdata
import numpy as np
import pandas as pd

import ai
import model as m

SMALLEST = 5                 # Tonnes a month, over the last year, for a route to be planned.
LATE, RISE, FEE = 1.3, 0.003, 0.10       # Late price, monthly rise of the early price, and what is lost on released space.
FIRST = max(m.LEADS)         # Every plan is made this many months ahead, then reviewed monthly.
SHARES = (0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1.0)       # Shares of plans a team could check.
START = "2016-01-01"         # Airport routes are read from here. Older history did not help them in the practice months.
RULES = ("value", "change", "size", "random")
CITY = {"CVG": "Cincinnati"}   # Known by the city it serves, not the town it stands in.
LEVELS = np.array(ai.QUANTILES)


def usual(Y, o):
    return Y[max(0, o - 11):o + 1].mean(0)


def forecasts(Y, country, origins, folder="work/network", pipeline=None):
    """{origin: routes x months ahead x quantiles}. Saved on disk, because a full replay takes several minutes."""
    folder, out = pathlib.Path(folder), {}
    folder.mkdir(parents=True, exist_ok=True)
    for o in origins:
        pick = np.where(np.any([usual(Y, p) >= SMALLEST for p in range(max(0, o - 5), o + 1)], axis=0))[0]
        name = hashlib.sha256(np.round(Y[:o + 1, pick], 3).tobytes() + pick.tobytes()).hexdigest()[:20]
        path = folder / f"{name}.npy"
        if path.exists():
            q = np.load(path)
        else:
            import torch
            pipeline = pipeline or ai.load()
            groups = [np.where(country[pick] == c)[0] for c in dict.fromkeys(country[pick])]     # One country's airports are read together.
            series = [torch.tensor(Y[:o + 1, pick[g]].T, dtype=torch.float32) for g in groups]
            got, _ = pipeline.predict_quantiles(series, prediction_length=m.LAG + FIRST, quantile_levels=ai.QUANTILES, batch_size=256)
            q = np.zeros((len(pick), m.LAG + FIRST, len(LEVELS)), np.float32)
            for g, x in zip(groups, got):
                q[g] = np.maximum(np.sort(np.asarray(x, np.float32), axis=2), 0)
            np.save(path, q)
        out[o] = np.full((Y.shape[1], *q.shape[1:]), np.nan, np.float32)
        out[o][pick] = q
    return out


def add_up(cubes, country, lanes, before=0):
    """Scale each airport's range so that the airports of a country add up to that country's own forecast.

    lanes: {country: {months ahead: months x quantiles}}. before: rows of older history in lanes that cubes does not have.
    """
    middle = int(np.argmin(np.abs(LEVELS - 0.5)))
    for o, q in cubes.items():
        for c, ranges in lanes.items():
            here = np.where((country == c) & np.isfinite(q[:, 0, 0]))[0]
            for h in range(m.LAG + 1, q.shape[1] + 1):
                whole, parts = ranges[h][o + before + h][middle], q[here, h - 1, middle].sum()
                if np.isfinite(whole) and parts > 0:
                    q[here, h - 1] *= np.clip(whole / parts, 0.5, 2)
    return cubes


def point(q, share):
    """Read each row of quantiles at its own share."""
    x = np.clip((np.broadcast_to(share, len(q)) - LEVELS[0]) / 0.05, 0, len(LEVELS) - 1.0001)
    i, r = x.astype(int), np.arange(len(q))
    return q[r, i] + (q[r, i + 1] - q[r, i]) * (x - i)


def outcomes(q, n=100):
    """Equally likely demands for each row. Beyond the outer quantiles the last slope carries on a little."""
    x = np.clip(((np.arange(n) + 0.5) / n - LEVELS[0]) / 0.05, -0.8, len(LEVELS) - 0.2)
    i = np.clip(np.floor(x).astype(int), 0, len(LEVELS) - 2)
    return np.maximum(q[:, i] + (q[:, i + 1] - q[:, i]) * (x - i), 0)


def review(held, q, price):
    """The best change to each plan under the new range, what it costs, and what it should save.

    Buying more pays off up to one point in the range. Releasing pays off only above a higher point.
    Between the two, the plan is best left alone. These two points are the plan's limits.
    """
    low = point(q, (LATE - price) / LATE)
    high = np.maximum(low, point(q, (LATE - (1 - FEE)) / LATE))
    new = np.clip(held, low, high)
    pay = np.where(new > held, (new - held) * price, (new - held) * (1 - FEE))
    d = outcomes(q)
    short = lambda b: np.maximum(d - b[:, None], 0).mean(1)
    return new, pay, LATE * (short(held) - short(new)) - pay, low, high


def replay(Y, cubes, test=m.TEST, shares=(0.0, *SHARES), rules=RULES, seed=0):
    """Avoidable cost by month for each rule and share, then the savings promised and the open plans under the value rule at 1%."""
    n = len(Y)
    first, plans, rng = n - test, {}, np.random.default_rng(seed)
    cost = {(r, s): np.zeros(test) for r in rules for s in shares}
    volume, seen, promised, opened = np.zeros(test), 0, 0.0, None
    for now in range(first - FIRST, n + m.LAG):                       # The month in which decisions are made.
        o = now - m.LAG
        due = [now + k for k in range(1, FIRST) if now + k in plans]
        if due:
            ids = np.concatenate([plans[t]["ids"] for t in due])
            lead = np.concatenate([np.full(len(plans[t]["ids"]), t - now) for t in due])
            q, before = cubes[o][ids, lead + m.LAG - 1], cubes[o - 1][ids, lead + m.LAG]
            price, size = (1 + RISE) ** (FIRST - lead), usual(Y, o)[ids]
            change = np.abs(q[:, 9] - before[:, 9])
            seen += len(ids) * (now + 1 < n)
            for key in cost:
                rule, share = key
                held = np.concatenate([plans[t][key][0] for t in due])
                new, pay, gain, low, high = review(held, q, price)
                rank = dict(value=gain, change=change, size=size, random=rng.random(len(ids)))[rule]
                act = np.zeros(len(ids), bool)
                act[np.argsort(-rank, kind="stable")[:round(share * len(ids))]] = True
                act &= gain > 0
                if key == ("value", 0.01):
                    promised += gain[act & (now + lead < n)].sum()
                if now == n + m.LAG - 1 and key == ("value", 0.01):
                    opened = dict(ids=ids, lead=lead, held=held, new=new, gain=gain, low=low, high=high, q=q, before=before, price=price)
                at = 0
                for t in due:
                    k = slice(at, at + len(plans[t]["ids"]))
                    b, paid = plans[t][key]
                    plans[t][key] = (np.where(act[k], new[k], b), paid + np.where(act[k], pay[k], 0))
                    at = k.stop
        t = now + FIRST                                               # Plan a new month.
        if t >= first:
            ids = np.where(usual(Y, o) >= SMALLEST)[0]
            b = point(cubes[o][ids, m.LAG + FIRST - 1], m.safe_share(LATE))
            plans[t] = dict(ids=ids) | {key: (b.copy(), b.copy()) for key in cost}
        t = now + 1                                                   # Score the month about to start.
        if t in plans:
            done = plans.pop(t)
            if t < n:
                y = Y[t, done["ids"]]
                volume[t - first] = y.sum()
                for key in cost:
                    b, paid = done[key]
                    cost[key][t - first] = (paid + LATE * np.maximum(y - b, 0) - y).sum()
    return cost, volume, seen, promised, opened


def span(part, whole, draws=3000, seed=7):
    """A ratio of sums over months, with its 90% bootstrap range."""
    k = np.random.default_rng(seed).integers(0, len(part), (draws, len(part)))
    return [round(float(x), 3) for x in (part.sum() / whole.sum(), *np.quantile(part[k].sum(1) / whole[k].sum(1), [0.05, 0.95]))]


def routes(db):
    """Tonnes by month for every US airport and foreign country."""
    d = db.execute("""select DEST_COUNTRY as country, ORIGIN as airport, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as t
                      from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' group by all having t > 0""").df()
    d["month"] = pd.to_datetime(d["month"])
    wide = d.pivot_table(index="month", columns=["country", "airport"], values="t", fill_value=0.0).asfreq("MS", fill_value=0.0)
    wide = wide.sort_index(axis=1).loc[START:]
    return wide.values, wide


def drift(plan, routes, names, history):
    """Every plan against its safe zone, last month and now, with more detail for the plans most worth checking.

    A row holds: route, months ahead, tonnes planned, safe zone last month (low, high), safe zone now (low, high), expected saving.
    """
    _, _, _, low, high = review(plan["held"], plan["before"], plan["price"] / (1 + RISE))
    r = lambda v: round(float(v), 1) if abs(v) < 100 else round(float(v))
    index = {int(i): k for k, i in enumerate(routes)}
    extra = [i for i in dict.fromkeys(int(i) for i in plan["ids"]) if i not in index]        # Planned earlier, but too small to plan now.
    index |= {i: len(routes) + k for k, i in enumerate(extra)}
    rows = [[index[int(plan["ids"][k])], int(plan["lead"][k]), *(r(plan[c][k]) if c else r(v[k]) for c, v in (("held", 0), ("", low), ("", high), ("low", 0), ("high", 0), ("gain", 0)))] for k in range(len(plan["ids"]))]
    best = [k for k in np.argsort(-plan["gain"])[:200] if plan["gain"][k] > 0]
    detail = [dict(now=[r(v) for v in plan["q"][k]], was=[r(v) for v in plan["before"][k]], past=[r(v) for v in history[-36:, plan["ids"][k]]]) for k in best]
    return dict(rows=rows, detail=detail, extra=[[names[i][1], names[i][0]] for i in extra])


def build(db, silent, pipeline=None, lanes=None):
    Y, wide = routes(db)
    n, country = len(wide), wide.columns.get_level_values(0).values
    cubes = forecasts(Y, country, range(n - m.TEST - m.LAG - FIRST - 1, n), pipeline=pipeline)
    if lanes:
        rows = len(next(iter(lanes.values()))[1]) - 1                 # Months of history behind the country forecasts.
        cubes = add_up(cubes, country, lanes, rows - n)
    cost, volume, seen, promised, plan = replay(Y, cubes)
    none, full = cost["value", 0.0], cost["value", 1.0]
    text = lambda k: (wide.index[-1] + pd.DateOffset(months=int(k))).strftime("%Y-%m")

    known = airportsdata.load("IATA")
    arrive = dict(db.execute("select lane, airport from arrivals").fetchall())
    size = usual(Y, n - 1)
    live = [i for i in np.where(size >= SMALLEST)[0]]
    quiet = {}                                                        # Routes where an airline that stopped reporting used to matter.
    for a in db.execute("""with last as (select coalesce(UNIQUE_CARRIER, 'NA') as airline, max(make_date(YEAR, MONTH, 1)) as month from market group by 1)
                           select s.airline, DEST_COUNTRY as country, ORIGIN as airport, sum(FREIGHT + MAIL) / 2204.62 / 12 as t
                           from (select distinct airline, last_month from silent) s join market on coalesce(UNIQUE_CARRIER, 'NA') = s.airline
                           where ORIGIN_COUNTRY = 'US' and make_date(YEAR, MONTH, 1) > s.last_month - interval 12 month
                             and s.last_month > (select max(month) from last) - interval 24 month group by all""").df().itertuples():
        if (a.country, a.airport) in wide.columns:
            i = wide.columns.get_loc((a.country, a.airport))
            if a.t >= 0.1 * (size[i] + a.t):
                quiet.setdefault(i, []).append(silent(a.airline))

    order, r = np.argsort(-plan["gain"])[:200], lambda x: round(float(x), 1)
    inbox = [dict(route=live.index(i) if i in live else -1, country=wide.columns[i][0], airport=wide.columns[i][1], month=text(m.LAG + plan["lead"][k]),
                  lead=int(plan["lead"][k]), held=r(plan["held"][k]), new=r(plan["new"][k]), saves=r(plan["gain"][k]), was=r(plan["before"][k, 9]),
                  now=r(plan["q"][k, 9]), limits=[r(plan["low"][k]), r(plan["high"][k])], quiet=sorted(set(quiet.get(i, []))))
             for k in order if plan["gain"][k] > 0 for i in [int(plan["ids"][k])]]
    airports = sorted({wide.columns[i][1] for i in live} | {arrive[country[i]] for i in live if country[i] in arrive} | {wide.columns[int(i)][1] for i in plan["ids"]} | {arrive[country[int(i)]] for i in plan["ids"] if country[int(i)] in arrive})
    return drift(plan, live, wide.columns, Y), dict(
        data_through=wide.index[-1].strftime("%Y-%m"), smallest=SMALLEST, late=LATE, rise=RISE, fee=FEE,
        tonnes=round(float(size[live].sum())), share=round(float(size[live].sum() / size.sum()), 4),
        plans=len(plan["ids"]) + len(live), reviewed=len(plan["ids"]), outside=int((plan["gain"] > 0).sum()), all_saves=round(float(np.maximum(plan["gain"], 0).sum())),
        routes=[[wide.columns[i][1], country[i], round(float(size[i]), 1)] for i in live],
        arrives={c: arrive[c] for c in sorted({country[i] for i in live} | {country[int(i)] for i in plan["ids"]}) if c in arrive},
        places={a: [round(known[a]["lat"], 2), round(known[a]["lon"], 2), CITY.get(a, known[a]["city"])] for a in airports if a in known},
        inbox=inbox,
        replay=dict(months=m.TEST, reviews=seen, each=round(seen / m.TEST), none=round(float(none.sum() / volume.sum()), 4), all=round(float(full.sum() / volume.sum()), 4),
                    cut=span(none - full, none), promised=round(float(promised)), saved=round(float((none - cost["value", 0.01]).sum())), shares=SHARES,
                    kept={rule: [span(none - cost[rule, s], none - full) for s in SHARES] for rule in RULES}))


def write(db, silent, data="site/data", pipeline=None, lanes=None):
    plans, result = build(db, silent, pipeline, lanes)
    (pathlib.Path(data) / "plans.json").write_text(json.dumps(plans, separators=(",", ":")))
    (pathlib.Path(data) / "network.json").write_text(json.dumps(result, separators=(",", ":")))
    print("network", len(result["routes"]), "routes,", result["plans"], "open plans, 1% keeps", result["replay"]["kept"]["value"][1])
