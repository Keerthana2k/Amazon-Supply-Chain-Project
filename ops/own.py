"""Forecast one company's own cargo from its own history and the market forecast.

A team that adopts this tool has its own volumes, which are far smaller and jumpier than the whole market.
The forecast takes the company's recent tonnes and moves them the way the market forecast moves. The range comes from
how far this method missed in the past, for companies of about the same size.
Real airlines stand in for companies, because their monthly tonnes are public. The method was chosen on the practice
months, October 2020 to September 2023, from the six in METHODS, and then scored once on the test months.
"""
import numpy as np
import pandas as pd

import ai
import model as m

SMALL = 20                                       # Tonnes a month, over the last year, for a company to be forecast on a lane.
SIZES = (20, 100, 400, 1500, np.inf)             # Companies of about the same size share one range.
LEVELS = np.array(ai.QUANTILES)
MID = ai.QUANTILES.index(0.5)
METHODS = ("average", "recent", "season", "market", "market_long", "market_both")
CHOSEN = "market_both"


def centers(own, market, o, h, said):
    """Every method's single forecast. own: months x pairs, market: months x pairs (its lane), said: the market forecast."""
    year, recent = own[o - 11:o + 1].mean(0), own[o - 2:o + 1].mean(0)
    past = o + h - 12 * int(np.ceil(h / 12))
    growth = np.clip(own[o - 5:o + 1].sum(0) / np.maximum(own[o - 17:o - 11].sum(0), 1), 0.6, 1.6)
    a = recent * said / np.maximum(market[o - 2:o + 1].mean(0), 1)
    b = year * said / np.maximum(market[o - 11:o + 1].mean(0), 1)
    return dict(average=year, recent=recent, season=own[past] * growth, market=a, market_long=b, market_both=(a + b) / 2), year


def panel(db, codes):
    d = db.execute("""select UNIQUE_CARRIER as airline, DEST_COUNTRY as lane, make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as t
                      from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and YEAR >= 2015 and UNIQUE_CARRIER is not null group by all""").df()
    d["month"] = pd.to_datetime(d["month"])
    return d[d.lane.isin(codes)].pivot(index="month", columns=["airline", "lane"], values="t").fillna(0)


def rows(own, market, lane, ranges, span, lead):
    """One row for each company, lane and month: size group, forecasts by method, and the actual."""
    h, out = lead + m.LAG, []
    for t in span:
        o = t - h
        got, year = centers(own, market, o, h, ranges[h][t][lane, MID])
        use = (year >= SMALL) & (own[o] > 0)
        size = np.digitize(year, SIZES) - 1
        out.append(dict(t=np.full(use.sum(), t), size=size[use], actual=own[t][use] if t < len(own) else np.full(use.sum(), np.nan), **{k: v[use] for k, v in got.items()}))
    return {k: np.concatenate([r[k] for r in out]) for k in out[0]}


def spread(r, method, before):
    """Quantiles of actual / forecast by size group, from months published before `before`."""
    done = r["t"] < before
    ratio = r["actual"] / np.maximum(r[method], 1)
    return np.stack([np.quantile(ratio[done & (r["size"] == s)], LEVELS) if (done & (r["size"] == s)).sum() >= 40 else np.quantile(ratio[done], LEVELS) for s in range(len(SIZES) - 1)])


def judge(r, method, span, h, premium=1.3, plain=False):
    """Cost of booking each month in span by month, with ranges learned only from published months."""
    cost, volume, miss, inside = [], [], [], []
    for t in span:
        now = r["t"] == t
        c, y = r[method][now], r["actual"][now]
        if plain:
            book = c
        else:
            q = c[:, None] * spread(r, method, t - h + 1)[r["size"][now]]
            book = m.booking(q, LEVELS, premium)
            inside.append(((y >= q[:, 1]) & (y <= q[:, 17])).mean())
        cost.append(m.regret(book, y, premium).sum()), volume.append(y.sum()), miss.append(np.abs(c - y).sum())
    return np.array(cost), np.array(volume), np.array(miss), float(np.mean(inside)) if inside else None


def prepare(db, wide, codes, months, ranges):
    table = panel(db, codes).reindex(months[months >= "2015-01-01"]).fillna(0)
    skip = len(months) - len(table)
    lane = np.array([codes.index(c) for _, c in table.columns])
    market = wide[codes].values[skip:][:, lane]
    return table, table.values, market, lane, {h: r[skip:] for h, r in ranges.items()}


def study(db, wide, codes, months, ranges):
    """Test on real airlines, then the figures the page needs to forecast a reader's own cargo."""
    table, own, market, lane, cut = prepare(db, wide, codes, months, ranges)
    n, result, spreads = len(own), [], {}
    for lead in m.LEADS:
        h = lead + m.LAG
        r = rows(own, market, lane, cut, range(n - 2 * m.TEST, n), lead)
        spreads[lead] = [[round(float(v), 3) for v in q] for q in spread(r, CHOSEN, n)]
        if lead not in (1, 3, 6):
            continue
        span = range(n - m.TEST, n)
        ours, volume, miss, inside = judge(r, CHOSEN, span, h)
        plain, _, miss_plain, _ = judge(r, "recent", span, h, plain=True)
        ranged, *_ = judge(r, "recent", span, h)
        saved = lambda a, b: [round(float(x), 3) for x in m.saving_range(a[:, None], b[:, None])]
        result.append(dict(lead=lead, inside=round(inside, 3), vs_recent=saved(ours, plain), vs_ranged=saved(ours, ranged),
                           error=round(float(miss.sum() / volume.sum()), 3), error_recent=round(float(miss_plain.sum() / volume.sum()), 3), cases=int((r["t"] >= n - m.TEST).sum())))
    example = "5X"                               # UPS: real public tonnes, offered on the page as sample data.
    sample = {c: [round(float(v)) for v in table[example, c].iloc[-24:]] for c in codes if (example, c) in table and table[example, c].iloc[-12:].mean() >= SMALL}
    return dict(test=result, airlines=int(len({a for a, _ in table.columns[(own[-36:].mean(0) >= SMALL)]})), sizes=[s for s in SIZES if np.isfinite(s)], spread=spreads,
                market=dict(year=[round(float(v)) for v in wide[codes].iloc[-12:].mean()], recent=[round(float(v)) for v in wide[codes].iloc[-3:].mean()]),
                sample=dict(name="UPS", months=[d.strftime("%Y-%m") for d in table.index[-24:]], lanes=sample))
