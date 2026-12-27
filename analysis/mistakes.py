"""Where the forecast went wrong, and whether missing airline reports explain it.

Run from the project folder after pipeline/fetch_history.py: python analysis/mistakes.py
Setting: booked three months ahead, late space 30% dearer.

An airline counts as silent in a month if it filed no cargo anywhere in the data, after filing cargo in each of the six
months before. Its missing tonnes are estimated as its average on that lane over its last three reported months.
"""
import pathlib
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "pipeline"))
import ai
import hybrid
import model as m
import network
import run_model

LEAD, PREMIUM = 3, 1.3
NAMES = {"TK": "Turkish Airlines", "EK": "Emirates", "KAQ": "Kalitta Air", "CI": "China Airlines", "W8": "Cargojet",
         "CZ": "China Southern", "AC": "Air Canada", "QT": "Avianca Cargo", "SQ": "Singapore Airlines"}


def silent(total):
    """Airline months with no filing, as (month row, airline column, last reported row). total is months x airlines."""
    found = []
    for a in range(total.shape[1]):
        for i in range(6, len(total)):
            if total[i, a] > 0:
                continue
            last = i - 1
            while last > i - 3 and total[last, a] == 0:
                last -= 1
            if last >= 5 and (total[last - 5:last + 1, a] > 0).all():
                found.append((i, a, last))
    return found


def main():
    db = run_model.load()
    wide = db.execute("select * from lanes").df().pivot(index="month", columns="lane", values="tonnes").fillna(0)
    codes = list(wide.iloc[-12:].mean().sort_values(ascending=False).index[:run_model.LANES])
    Y, months = wide[codes].values, pd.to_datetime(wide.index).strftime("%Y-%m")
    n, h = len(Y), LEAD + m.LAG
    rows = db.execute("""select coalesce(UNIQUE_CARRIER, 'NA') as airline, DEST_COUNTRY as lane,
        make_date(YEAR, MONTH, 1) as month, sum(FREIGHT + MAIL) / 2204.62 as tonnes from market
        where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' group by all""").df()
    cube = rows.pivot_table(index="month", columns=["airline", "lane"], values="tonnes", aggfunc="sum").fillna(0)
    airlines = sorted(rows.airline.unique())
    total = rows.pivot_table(index="month", columns="airline", values="tonnes", aggfunc="sum").fillna(0)[airlines].values
    by_lane = np.stack([cube.xs(c, level="lane", axis=1).reindex(columns=airlines, fill_value=0).values for c in codes], 2)

    missing, notes = np.zeros_like(Y), []
    for i, a, last in silent(total):
        guess = by_lane[last - 2:last + 1, a].mean(0)
        back = (total[i + 1:i + 4, a] > 0).any()      # It filed again within three months, so the gap is likely false.
        if back:
            missing[i] += guess
        if guess.sum() > 3000 and i >= n - 72:
            notes.append((months[i], NAMES.get(airlines[a], airlines[a]), round(guess.sum()), "filed again" if back else "not yet"))

    brain = hybrid.quantile_cubes(hybrid.panel(db), codes, n - m.TEST - m.LAG - network.FIRST - 1, ai.load())[0]["hybrid"][h]
    cube9 = m.forecast_cube(Y, h)
    test = np.arange(n - m.TEST, n)
    book = m.booking(brain[test], ai.QUANTILES, PREMIUM)
    rival = np.array([m.pool_booking(cube9, Y, t, h, PREMIUM) for t in test])
    y, fixed = Y[test], (Y + missing)[test]
    cost, other = m.regret(book, y, PREMIUM), m.regret(rival, y, PREMIUM)
    print("Largest silent airline months since the development period began:")
    for note in sorted(notes):
        print("  ", *note)
    gap = missing[test] > 0.03 * fixed
    print(f"Lane months missing over 3% of cargo: {gap.sum()} of {gap.size}, with {cost[gap].sum() / cost.sum():.1%} of avoidable cost")
    a, b = m.regret(book, fixed, PREMIUM), m.regret(rival, fixed, PREMIUM)
    print(f"Avoidable cost as published {cost.sum() / y.sum():.2%}, with missing tonnes estimated {a.sum() / fixed.sum():.2%}")
    print("Saving against the rival, as published", np.round(m.saving_range(cost, other), 3), "estimated", np.round(m.saving_range(a, b), 3))
    waste = np.maximum(book - y, 0).sum() / cost.sum()
    print(f"Unused space {waste:.0%} of the cost, late space {1 - waste:.0%}")
    lanes = pd.DataFrame(dict(lane=[run_model.COUNTRY[c] for c in codes], cost=cost.sum(0) / y.sum(0), rival=other.sum(0) / y.sum(0),
                              cost_fixed=a.sum(0) / fixed.sum(0))).sort_values("cost", ascending=False)
    print(lanes.round(3).to_string(index=False))
    print("Lanes where our forecast cost less than the rival:", (lanes.cost < lanes.rival).sum(), "of", len(lanes))
    order = np.dstack(np.unravel_index(np.argsort(-cost, axis=None)[:15], cost.shape))[0]
    print("Costliest lane months: month, lane, booked, carried, estimated missing, cost, share of all cost")
    for i, j in order:
        print("  ", months[test[i]], run_model.COUNTRY[codes[j]], round(book[i, j]), round(y[i, j]), round(missing[test[i], j]),
              round(cost[i, j]), f"{cost[i, j] / cost.sum():.1%}")
    w = airlines.index("W8")
    ends = list(months).index("2025-01")
    share = by_lane[ends - 5:ends + 1, w].sum(0) / Y[ends - 5:ends + 1].sum(0)
    first = (months[test] >= "2025-02") & (months[test] <= "2025-07")
    hit = share > 0.05
    print("Cargojet share of each lane, August 2024 to January 2025:",
          {run_model.COUNTRY[c]: f"{s:.0%}" for c, s in zip(codes, share) if s > 0.05},
          f"tonnes a month {by_lane[ends - 5:ends + 1, w].sum() / 6:.0f}, all destinations {total[ends - 5:ends + 1, w].mean():.0f};",
          f"those lanes in the first six silent months hold {cost[np.ix_(first, hit)].sum() / cost.sum():.1%} of cost in",
          f"{first.sum() * hit.sum() / cost.size:.1%} of lane months")
    war = [(months[test[i]], round(cost[i, codes.index('AE')])) for i in range(len(test)) if "2026-03" <= months[test[i]] <= "2026-08"]
    print("United Arab Emirates cost, March to August 2026:", war, f"{sum(x[1] for x in war) / cost.sum():.1%} of all cost")


if __name__ == "__main__":
    main()
