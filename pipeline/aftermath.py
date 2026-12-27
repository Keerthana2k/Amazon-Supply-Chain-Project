"""What happens after a forecast goes wrong: how often, how costly, how long it lasts, and how much a monthly check wins back.

Every number comes from the 36 test months and the 18 lanes, so the page can say what usually follows a miss.
"""
import numpy as np

import ai
import model as m
import network

LOW, MIDDLE, HIGH = (int(np.argmin(np.abs(np.array(ai.QUANTILES) - q))) for q in (0.1, 0.5, 0.9))
WORST = 0.1                  # The share of bookings called the worst ones.


def misses(Y, ranges, test=m.TEST):
    """How far the cargo landed from the middle forecast, by months ahead: 21 evenly spaced points from the lowest to the highest."""
    t = np.arange(len(Y) - test, len(Y))
    return [np.quantile(Y[t] / ranges[lead + m.LAG][t][..., MIDDLE] - 1, np.linspace(0, 1, 21)) for lead in m.LEADS]


def lasting(Y, ranges, lead=3, later=6, test=m.TEST):
    """After a month outside the 80% range, how often is the same lane outside on the same side in the months that follow?

    Each month is judged by the forecast made `lead` months before it, which could learn only from data published by then.
    Returns the usual share of months outside on one side, then the share 1 to `later` months after a miss.
    """
    t = np.arange(len(Y) - test, len(Y))
    q = ranges[lead + m.LAG][t]
    side = np.where(Y[t] > q[..., HIGH], 1, np.where(Y[t] < q[..., LOW], -1, 0))
    usual = ((side == 1).mean() ** 2 + (side == -1).mean() ** 2) / max((side != 0).mean(), 1e-9)
    return usual, [float((side[k:] == side[:-k])[side[:-k] != 0].mean()) for k in range(1, later + 1)]


def recovery(Y, ranges, test=m.TEST):
    """Book six months ahead, then either leave the booking alone or fix it each month as the forecast changes.

    Prices are those of the network replay. stop[k] is the cost when checking ends k months before departure.
    Returns one row per booking: tonnes carried, cost if left alone, cost if checked every month, and cost by last check.
    """
    rows = []
    for t in range(len(Y) - test, len(Y)):
        y, first = Y[t], ranges[network.FIRST + m.LAG][t]
        held = network.point(first, m.safe_share(network.LATE))
        done = lambda b, paid: paid + network.LATE * np.maximum(y - b, 0) - y
        paid, costs = held.copy(), [done(held, held)]
        for lead in range(network.FIRST - 1, 0, -1):
            held, pay, *_ = network.review(held, ranges[lead + m.LAG][t], (1 + network.RISE) ** (network.FIRST - lead))
            paid = paid + pay
            costs.append(done(held, paid))
        rows.append(np.stack([y, *costs], 1))
    return np.stack(rows)                                   # months x lanes x (tonnes, cost left alone, cost after each check)


def missing(db, lane, month):
    """Airlines that had gone silent by that month, with their usual share of the lane.

    Silent means no cargo filed anywhere since a last report up to a year earlier, after six months of reports without a gap.
    """
    return db.execute("""
        with filed as (select coalesce(UNIQUE_CARRIER, 'NA') as airline, make_date(YEAR, MONTH, 1) as month,
                              coalesce(sum(FREIGHT + MAIL) filter (DEST_COUNTRY = $lane), 0) as here
                       from market where ORIGIN_COUNTRY = 'US' and DEST_COUNTRY <> 'US' and make_date(YEAR, MONTH, 1) <= $month::date
                       group by all having sum(FREIGHT + MAIL) > 0),
             last as (select airline, max(month) as last from filed group by 1),
             gone as (select airline, last, sum(here) as here from filed join last using (airline)
                      where last < $month::date and last >= $month::date - interval 12 month and month > last - interval 6 month
                      group by all having count(*) = 6)
        select airline, here / (select sum(here) from filed where month > last - interval 6 month and month <= last) as share
        from gone where share >= 0.05 order by share desc""", dict(lane=lane, month=month)).fetchall()


def study(db, Y, ranges, names, months, airline):
    test, n = m.TEST, len(Y)
    t = np.arange(n - test, n)
    usual, after = lasting(Y, ranges)
    rec = recovery(Y, ranges)
    alone, checked = rec[..., 1], rec[..., -1]
    bad = alone >= np.quantile(alone / rec[..., 0], 1 - WORST) * rec[..., 0]
    keep = lambda part: [round(float(x), 3) for x in m.saving_range(np.where(part, checked, 0), np.where(part, alone, 0))]
    q = ranges[3 + m.LAG][t]
    book = m.booking(q, ai.QUANTILES, network.LATE)
    cost, y = m.regret(book, Y[t], network.LATE), Y[t]
    order = np.dstack(np.unravel_index(np.argsort(-cost, axis=None), cost.shape))[0][:8]
    big = np.sort(cost.ravel())[::-1]
    return dict(
        misses=[[round(float(v), 3) for v in row] for row in misses(Y, ranges)],
        usual=round(float(usual), 3), after=[round(v, 3) for v in after],
        unused=round(float(np.maximum(book - y, 0).sum() / cost.sum()), 3),
        worst=round(float(big[:round(WORST * big.size)].sum() / big.sum()), 3),
        won_back=dict(all=keep(np.ones_like(bad)), worst=keep(bad), rest=keep(~bad)),
        by_check=[round(float(1 - rec[..., k][bad].sum() / alone[bad].sum()), 3) for k in range(1, rec.shape[2])],
        examples=[dict(lane=names[j], month=months[t[i]].strftime("%Y-%m"), low=round(float(q[i, j, LOW])), middle=round(float(q[i, j, MIDDLE])),
                       high=round(float(q[i, j, HIGH])), booked=round(float(book[i, j])), actual=round(float(y[i, j])), cost=round(float(cost[i, j])),
                       missing=[[airline(a), round(share, 2)] for a, share in missing(db, names[j], months[t[i]].strftime("%Y-%m-%d"))]) for i, j in order])
