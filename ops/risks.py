"""Early-warning signs for each lane, and whether they really came before a miss.

Every sign uses only what had been published when the forecast was made. A sign is trusted only if lanes that showed it
missed more often than usual in both periods: the practice months and the later test months.
"""
import numpy as np

import ai
import model as m

LEAD = 3                                         # Judged on forecasts made three months ahead.
LOW, MIDDLE, HIGH = (ai.QUANTILES.index(q) for q in (0.1, 0.5, 0.9))
SIGNS = dict(
    gone="An airline with 5% or more of the lane stopped reporting",
    missed="The newest published month fell outside its likely range",
    moved="The forecast moved more than 8% since last month",
    one_airline="One airline carries at least half of the lane",
    one_airport="One US airport handles at least half of the lane",
    wide="The likely range is among the widest quarter")


def signs(o, Y, ranges, tables, months, codes):
    """{sign: lanes, yes or no} at one moment. Row o is the last published month."""
    h, k = LEAD + m.LAG, len(codes)
    out = {s: np.zeros(k, bool) for s in SIGNS}
    q, before, past = ranges[h][o + h], ranges[h + 1][o + h], ranges[h][o]
    width = (q[:, HIGH] - q[:, LOW]) / q[:, MIDDLE]
    out["wide"] = width >= np.quantile(width, 0.75)
    out["moved"] = np.abs(q[:, MIDDLE] / before[:, MIDDLE] - 1) > 0.08
    out["missed"] = (Y[o] < past[:, LOW]) | (Y[o] > past[:, HIGH])
    for j, c in enumerate(codes):
        a = tables["airline"][c].reindex(months[o - 11:o + 1]).fillna(0)
        p = tables["airport"][c].reindex(months[o - 11:o + 1]).fillna(0)
        half = a.iloc[-7:-1]                     # The six months before the newest one.
        steady = half.columns[(half > 0).all() & (half.sum() >= 0.05 * half.values.sum())]
        out["gone"][j] = (a.iloc[-1][steady] == 0).any()
        out["one_airline"][j] = a.sum().max() >= 0.5 * a.values.sum()
        out["one_airport"][j] = p.sum().max() >= 0.5 * p.values.sum()
    return out


def study(Y, ranges, tables, months, codes):
    n, h = len(Y), LEAD + m.LAG
    periods = dict(practice=range(n - 2 * m.TEST, n - m.TEST), test=range(n - m.TEST, n))
    rate, usual = {s: {} for s in SIGNS}, {}
    for name, span in periods.items():
        seen = [signs(t - h, Y, ranges, tables, months, codes) for t in span]
        q, y = ranges[h][list(span)], Y[list(span)]
        out = (y < q[..., LOW]) | (y > q[..., HIGH])
        usual[name] = round(float(out.mean()), 3)
        for s in SIGNS:
            on = np.array([x[s] for x in seen])
            rate[s][name] = [round(float(out[on].mean()), 3) if on.any() else None, int(on.sum())]
    now = signs(n - 1, Y, ranges, tables, months, codes)
    works = {s: all(rate[s][p][0] is not None and rate[s][p][1] >= 20 and rate[s][p][0] > usual[p] * 1.2 for p in periods) for s in SIGNS}
    return dict(usual=usual, signs=[dict(id=s, name=SIGNS[s], works=bool(works[s]), **rate[s], lanes=[c for c, on in zip(codes, now[s]) if on]) for s in SIGNS])
