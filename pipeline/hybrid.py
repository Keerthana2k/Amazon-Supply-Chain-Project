"""The forecast: an AI model and a factor model, averaged.

1. Chronos-2 reads the cargo history of 48 countries together, back to 2004, and gives a range for each month ahead.
2. A second model learns from past months where that range was too high or too low. It looks at the lane's own pattern,
   flights and space, airlines, imports, the calendar, fuel, the dollar, freight prices, trade policy worry and
   leading economic indicators. It learns from 78 countries at once and corrects the AI's range.
3. The forecast is the average of the two ranges, point by point. Weights learned from recent results did no better.

Everything was chosen on October 2020 to September 2023. The second model is trained again every twelve months, and only on
months whose cargo had been published by then.
"""
import hashlib
import pathlib

import numpy as np
import pandas as pd

import ai
import drivers
import model as m

NAME = "Chronos-2 with factors"
READ, LEARN = 48, 78         # Countries the AI model reads together, and countries the factor model learns from.
SIZED = ("2016-01", "2020-09")   # Countries are picked by their cargo in these months, before the first practice month.
FIRST = 36                   # Months of history needed before the first forecast.
AHEAD = 9                    # Months from the last published month to the furthest forecast.
POINTS = np.array([0.05, 0.15, 0.25, 0.35, 0.5, 0.65, 0.8, 0.95])      # Points of the range the factor model learns.
TREES = dict(objective="quantile", learning_rate=0.03, num_leaves=7, min_data_in_leaf=200, feature_fraction=0.5, bagging_fraction=0.7,
             bagging_freq=1, lambda_l2=5, seed=1, deterministic=True, force_row_wise=True, verbose=-1)
ROUNDS, REFIT, CLIP = 100, 12, 1.5
NEW_YEAR = {2004: 1, 2005: 2, 2006: 1, 2007: 2, 2008: 2, 2009: 1, 2010: 2, 2011: 2, 2012: 1, 2013: 2, 2014: 1, 2015: 2, 2016: 2, 2017: 1,
            2018: 2, 2019: 2, 2020: 1, 2021: 2, 2022: 2, 2023: 1, 2024: 2, 2025: 1, 2026: 2, 2027: 2, 2028: 1, 2029: 2, 2030: 2}   # Lunar New Year month

GROUPS = {
    "Its own pattern": ["last_1", "last_2", "last_3", "average_3", "average_12", "average_24", "average_48", "year_ago", "two_years_ago", "season",
                        "season_now", "growth_3", "growth_12", "swing", "jump", "size", "ahead", "ai_middle", "ai_low", "ai_high"],
    "Calendar": ["month", "workdays", "new_year", "new_year_ago"],
    "Flights and space": ["space_12", "space_3", "freighters", "freighters_12", "fill"],
    "Airlines": ["airlines_12", "biggest_airline", "biggest_airline_12"],
    "Imports and world cargo": ["imports_3", "imports_12", "balance", "world_3", "world_12"],
    "Fuel and the dollar": ["fuel_3", "fuel_12", "dollar_3", "dollar_12"],
    "Freight and export prices": ["outbound_3", "outbound_12", "inbound_3", "inbound_12", "exports_3", "exports_12"],
    "Trade policy worry": ["trade_worry"],
    "Leading indicators": [k for k in drivers.NAMES if k.startswith("leading")],
}
FACTORS = [k for names in GROUPS.values() for k in names]


def panel(db):
    """{measure: months x countries}, with countries in a fixed order: largest first in the months before the practice period."""
    d = db.execute("select * from factors").df()
    d["month"] = pd.to_datetime(d["month"])
    index = pd.date_range(d.month.min(), d.month.max(), freq="MS")
    wide = {c: d.pivot(index="month", columns="lane", values=c).reindex(index).fillna(0.0) for c in d.columns if c not in ("lane", "month")}
    order = wide["tonnes"].loc[SIZED[0]:SIZED[1]].mean().sort_values(ascending=False, kind="stable").index
    return {k: v[order] for k, v in wide.items()}


def order(wide, codes):
    """The forecast lanes first, then the largest other countries."""
    return [*codes, *[c for c in wide["tonnes"].columns if c not in codes]][:LEARN]


def backcasts(Y, first, pipeline, folder="work/hybrid"):
    """What the AI model said at each past month: origins x countries x months ahead x quantiles. Saved on disk, one file a month."""
    import torch
    n, k = Y.shape
    folder = pathlib.Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    out = np.full((n, k, AHEAD, len(ai.QUANTILES)), np.nan, np.float32)
    for lo in range(0, k, READ):
        todo, group = [], Y[:, lo:lo + READ]
        for o in range(first, n):
            path = folder / (hashlib.sha256(np.round(group[:o + 1], 2).tobytes()).hexdigest()[:20] + ".npy")
            if path.exists():
                out[o, lo:lo + READ] = np.load(path)
            else:
                todo.append((o, path))
        for at in range(0, len(todo), 4):
            some = todo[at:at + 4]
            got, _ = pipeline.predict_quantiles([torch.tensor(group[:o + 1].T, dtype=torch.float32) for o, _ in some],
                                                prediction_length=AHEAD, quantile_levels=ai.QUANTILES, batch_size=256)
            for (o, path), q in zip(some, got):
                q = np.maximum(np.sort(np.asarray(q, np.float32), axis=2), 0)
                np.save(path, q)
                out[o, lo:lo + READ] = q
    return out


def factors(w, world, months, outside, o, h, said):
    """All factors for every country at one moment. Row o is the last published month, and o + h is the month to forecast.

    w: {measure: months x countries}. said: the AI model's range at o for o + h. Returns factors and each country's usual level.
    """
    log, y, t = np.log, w["tonnes"][:o + 1], o + h
    level, one = y[-6:].mean(0) + 10, np.ones(y.shape[1])
    near = lambda x: log((x + 10) / level)
    ratio = lambda a, b, small: log((a + small) / (b + small))
    past = t - 12 * int(np.ceil(h / 12))
    season = [ratio(y[q], y[q - 6:q + 6].mean(0), 10) for q in range(past, 5, -12) if q + 6 <= o + 1][:4]
    season_now = [ratio(y[q - 5:q + 1].mean(0), y[q - 11:q + 1].mean(0), 10) for q in range(o - 12, 11, -12)][:4]
    space, big = w["space"][:o + 1], w["freighter_space"][:o + 1]
    imports, airlines, biggest = w["imports"][:o + 1], w["airlines"][:o + 1], w["biggest_airline"][:o + 1]
    share = lambda a, b: big[a:b].sum(0) / (space[a:b].sum(0) + 1)
    days = lambda i: np.busday_count(months[i].date(), (months[i] + pd.DateOffset(months=1)).date())
    new_year = lambda i: float(NEW_YEAR[months[i].year] == months[i].month)
    ai_level = log((said + 10) / level[:, None])
    f = dict(
        last_1=near(y[-1]), last_2=near(y[-2]), last_3=near(y[-3]), average_3=near(y[-3:].mean(0)), average_12=near(y[-12:].mean(0)),
        average_24=near(y[-24:].mean(0)), average_48=near(y[-48:].mean(0)), year_ago=near(y[past]), two_years_ago=near(y[past - 12]),
        season=np.mean(season, 0), season_now=np.mean(season_now, 0), growth_3=ratio(y[-3:].sum(0), y[-15:-12].sum(0), 30),
        growth_12=ratio(y[-12:].sum(0), y[-24:-12].sum(0), 30), swing=log(y[-24:] + 10).std(0), jump=np.diff(log(y[-13:] + 10), axis=0).std(0),
        size=log(level), ahead=h * one, ai_middle=ai_level[:, 9], ai_low=ai_level[:, 9] - ai_level[:, 1], ai_high=ai_level[:, 17] - ai_level[:, 9],
        month=(months[t].month - 1) * one, workdays=log(days(t) / days(t - 12)) * one, new_year=new_year(t) * one, new_year_ago=new_year(t - 12) * one,
        space_12=ratio(space[-3:].mean(0), space[-15:-12].mean(0), 100), space_3=ratio(space[-3:].mean(0), space[-12:].mean(0), 100),
        freighters=share(-3, None), freighters_12=share(-3, None) - share(-15, -12), fill=log((y[-3:].sum(0) + 10) / (space[-3:].sum(0) + 100)),
        airlines_12=airlines[-1] - airlines[-13], biggest_airline=biggest[-3:].mean(0), biggest_airline_12=biggest[-3:].mean(0) - biggest[-12:].mean(0),
        imports_3=ratio(imports[-3:].mean(0), imports[-12:].mean(0), 10), imports_12=ratio(imports[-3:].sum(0), imports[-15:-12].sum(0), 10),
        balance=ratio(y[-12:].sum(0), imports[-12:].sum(0), 10), world_3=log(world[o - 2:o + 1].mean() / world[o - 11:o + 1].mean()) * one,
        world_12=log(world[o - 2:o + 1].sum() / world[o - 14:o - 11].sum()) * one)
    f |= {k: v * one for k, v in zip(drivers.NAMES, outside)}
    return np.stack([f[k] for k in FACTORS], 1).astype(np.float32), level


def table(wide, names, said, outside, first=FIRST):
    """One row for every moment, country and month ahead: factors, usual level, the AI's middle, and the actual if known."""
    months = wide["tonnes"].index
    w, world, n = {k: v[names].values for k, v in wide.items()}, wide["tonnes"].values.sum(1), len(months)
    months = months.union(pd.date_range(months[-1], periods=AHEAD + 1, freq="MS"))
    X, level, key = [], [], []
    for o in range(first, n):
        known = outside.get(drivers.shift(months[o].strftime("%Y-%m"), m.LAG)) or [np.nan] * len(drivers.NAMES)
        for h in range(m.LAG + 1, AHEAD + 1):
            x, v = factors(w, world, months, known, o, h, said[o, :, h - 1])
            X.append(x), level.append(v), key.append(np.stack([np.full(len(names), o), np.full(len(names), h), np.arange(len(names))], 1))
    X, level, key = np.concatenate(X), np.concatenate(level), np.concatenate(key)
    middle = X[:, FACTORS.index("ai_middle")].astype(float)
    target = np.full(len(X), np.nan)
    done = key[:, 0] + key[:, 1] < n
    target[done] = np.log((w["tonnes"][key[done, 0] + key[done, 1], key[done, 2]] + 10) / level[done]) - middle[done]
    return X, level, key, middle, target


def train(X, level, target, rows):
    import lightgbm
    data = lightgbm.Dataset(X[rows], np.clip(target[rows], -CLIP, CLIP), weight=np.sqrt(level[rows]), free_raw_data=False)
    return [lightgbm.train(TREES | dict(alpha=p), data, ROUNDS) for p in POINTS]


def corrected(X, level, middle, models):
    """The AI model's middle, moved and stretched by what the factor model learned. Returns quantiles in tonnes."""
    p = np.sort(np.stack([b.predict(X) for b in models], 1), 1)
    p = np.stack([np.interp(ai.QUANTILES, POINTS, r) for r in p])
    return np.maximum(np.exp(p + middle[:, None]) * level[:, None] - 10, 0)


def quantile_cubes(wide, codes, start, pipeline, outside=None, folder="work/hybrid", without=()):
    """{h: months + h x lanes x quantiles} for the hybrid, the AI model alone and the factor model alone, from origin `start` on.

    The row for month t uses only what was published at t - h. The factor model is trained again every REFIT months.
    `without` hides some factors from it, to test what they add. Also returns the latest factor model with its rows.
    """
    names = order(wide, codes)
    Y, k = wide["tonnes"][names].values, len(codes)
    n = len(Y)
    said = backcasts(Y, FIRST - 1, pipeline, folder)
    X, level, key, middle, target = table(wide, names, said, outside if outside is not None else drivers.read())
    X[:, [FACTORS.index(f) for f in without]] = np.nan
    fixed = np.full((n, k, AHEAD, len(ai.QUANTILES)), np.nan)
    for block in range(start, n, REFIT):
        models = train(X, level, target, np.isfinite(target) & (key[:, 0] + key[:, 1] <= block))
        rows = (key[:, 0] >= block) & (key[:, 0] < block + REFIT) & (key[:, 2] < k)
        fixed[key[rows, 0], key[rows, 2], key[rows, 1] - 1] = corrected(X[rows], level[rows], middle[rows], models)
    cubes = {name: {} for name in ("hybrid", "ai", "factors")}
    for h in range(1, AHEAD + 1):
        for name, a in (("ai", said[:, :k]), ("factors", fixed)):
            cubes[name][h] = np.full((n + h, k, len(ai.QUANTILES)), np.nan)
            cubes[name][h][h:] = a[:, :, h - 1]
        a, b = cubes["ai"][h], cubes["factors"][h]
        cubes["hybrid"][h] = (a + b) / 2 if h > m.LAG else a          # Months already flown need no booking, so the AI alone fills them in.
    last = key[:, 0] == n - 1
    return cubes, dict(models=models, X=X[last], key=key[last], names=names)


def reasons(latest, k):
    """How far each group of factors moves the middle of the live hybrid forecast, in percent: lanes x months ahead x groups."""
    middle = latest["models"][int(np.argmin(np.abs(POINTS - 0.5)))]
    part = middle.predict(latest["X"], pred_contrib=True)[:, :-1] / 2          # Half, because the hybrid is an average of two.
    out = np.zeros((k, AHEAD - m.LAG, len(GROUPS)))
    for g, names in enumerate(GROUPS.values()):
        total = part[:, [FACTORS.index(c) for c in names]].sum(1)
        for (_, h, j), v in zip(latest["key"], total):
            if j < k:
                out[j, h - m.LAG - 1, g] = 100 * np.expm1(v)
    return out
