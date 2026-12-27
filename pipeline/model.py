"""The Commit Clock model.

1. An AI model (see ai.py) gives a full range of outcomes for every lane and month.
2. The price of late space picks the point in that range to book.
3. A rival made of nine simple forecasters books the same months, so the AI has something to beat.
4. Every booking is scored by regret: what it would have cost above perfect foresight.
5. Comparing regret at one to six months ahead gives the value of waiting, lane by lane.

The rival pairs each simple forecaster with booking levels from 70% to 120% of its forecast,
and gives more weight to the pairs with low recent regret.

Every score uses only months that had been published when the decision was made.
"""
import numpy as np

LAG = 3                      # In the month a decision is made, data is available for three months earlier.
LEADS = (1, 2, 3, 4, 5, 6)   # Months between booking and departure.
PREMIUMS = (1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2.0, 2.5, 3.0)  # Late space price / early space price.
LEVELS = np.arange(0.70, 1.21, 0.05)
# Sharpness and sharing were chosen on October 2020 to September 2023, before the backtest months.
WINDOW, DECAY, SHARPNESS, SHARING = 30, 0.95, 20, 0.8
START = 36                   # Months of history needed before the first forecast.
TEST = 36                    # Months held out for the backtest.
NAMES = ("latest month", "3-month average", "6-month average", "12-month average", "same month last year",
         "last year with growth", "smoothed level", "seasonal, recent level", "seasonal, blended level")


def forecasters(history, h):
    """Nine forecasts of the value h steps after the end of history."""
    y = np.asarray(history, float)
    n = len(y)
    last_year = y[n - 1 + h - 12 * int(np.ceil(h / 12))]
    growth = np.clip(y[-6:].sum() / max(y[-18:-12].sum(), 1), 0.6, 1.6)
    level = y[0]
    for v in y[1:]:
        level = 0.35 * v + 0.65 * level
    month = np.arange(n) % 12
    ratio = np.full(n, np.nan)
    for i in range(max(12, n - 48), n):
        ratio[i] = y[i] / max(y[i - 11:i + 1].mean(), 1)
    season = np.array([np.nanmedian(ratio[month == m]) for m in range(12)])
    season /= season.mean()
    flat = y / season[month]
    ahead = season[(n - 1 + h) % 12]
    return np.array([y[-1], y[-3:].mean(), y[-6:].mean(), y[-12:].mean(), last_year, last_year * growth, level,
                     flat[-3:].mean() * ahead, (flat[-3:].mean() + flat[-12:].mean()) / 2 * ahead])


def regret(booked, demand, premium):
    """Cost above perfect foresight, in tonnes at the early price. Unused space is wasted."""
    return booked + premium * np.maximum(demand - booked, 0) - demand


def safe_share(premium):
    """How often a booking should be enough. Late space at 1.3 times the price gives 23%: book low, top up late.

    This is the classic newsvendor rule. One more tonne costs 1 if unused and saves premium - 1 if needed.
    """
    return (premium - 1) / premium


def booking(quantiles, levels, premium):
    """The point in the AI model's range where one more tonne stops paying. Last axis holds the quantiles."""
    return np.apply_along_axis(lambda q: np.interp(safe_share(premium), levels, q), -1, quantiles)


def forecast_cube(Y, h):
    """Forecasts for target rows START+h .. N-1+h, shape (N+h, lanes, forecasters)."""
    n, k = Y.shape
    F = np.full((n + h, k, len(NAMES)), np.nan)
    for t in range(START + h, n + h):
        for j in range(k):
            F[t, j] = forecasters(Y[:t - h + 1, j], h)
    return F


def known(t, h):
    """Past targets whose outcomes were published when the forecast for t was made."""
    return np.arange(max(START + h, t - h - WINDOW + 1), t - h + 1)


def pool_booking(F, Y, t, h, premium):
    """Regret-weighted booking for target t, one value per lane."""
    past = known(t, h)
    w = DECAY ** (past[-1] - past)
    f, y = F[past], Y[past]
    cost = (regret(f[..., None] * LEVELS, y[:, :, None, None], premium) * w[:, None, None, None]).sum(0)
    cost /= (y * w[:, None]).sum(0)[:, None, None]
    score = (1 - SHARING) * cost + SHARING * cost.mean(0, keepdims=True)      # Lanes borrow strength from each other.
    z = np.exp(-SHARPNESS * (score - score.min((1, 2), keepdims=True)))
    z /= z.sum((1, 2), keepdims=True)
    return (F[t][..., None] * LEVELS * z).sum((1, 2))


def accuracy_pick(F, Y, t, h):
    """The usual approach: pick each lane's most accurate forecaster and book its forecast."""
    past = known(t, h)
    w = DECAY ** (past[-1] - past)
    miss = (np.abs(F[past] - Y[past][..., None]) * w[:, None, None]).sum(0)
    return F[t][np.arange(Y.shape[1]), miss.argmin(1)]


def backtest(Y, cubes, ai, levels, test=TEST):
    """Regret by premium, lead, month and lane for the AI booking and three rivals."""
    n, k = Y.shape
    months = np.arange(n - test, n)
    shape = (len(PREMIUMS), len(LEADS), test, k)
    out = {m: np.zeros(shape) for m in ("ai", "pool", "accuracy", "average")}
    miss, inside = np.zeros((len(LEADS), test, k)), np.zeros((len(LEADS), test, k))
    middle, low, high = (int(np.argmin(np.abs(np.array(levels) - q))) for q in (0.5, 0.1, 0.9))
    for b, lead in enumerate(LEADS):
        h = lead + LAG
        F, Q = cubes[h], ai[h]
        for c, t in enumerate(months):
            pick, mean = accuracy_pick(F, Y, t, h), F[t].mean(1)
            miss[b, c] = np.abs(Q[t][:, middle] - Y[t])
            inside[b, c] = (Y[t] >= Q[t][:, low]) & (Y[t] <= Q[t][:, high])
            for a, p in enumerate(PREMIUMS):
                out["ai"][a, b, c] = regret(booking(Q[t], levels, p), Y[t], p)
                out["pool"][a, b, c] = regret(pool_booking(F, Y, t, h, p), Y[t], p)
                out["accuracy"][a, b, c] = regret(pick, Y[t], p)
                out["average"][a, b, c] = regret(mean, Y[t], p)
    return months, out, miss, inside


def score(Y, ranges, levels, test=TEST):
    """Regret of the bookings read from any set of ranges, in the shape backtest uses."""
    t = np.arange(len(Y) - test, len(Y))
    return np.array([[regret(booking(ranges[lead + LAG][t], levels, p), Y[t], p) for lead in LEADS] for p in PREMIUMS])


def value_of_fresh_data(Y, ai, levels, delay=1, test=TEST):
    """Would the AI booking cost less if last month's cargo were already known, as a tracking system could allow?

    Replays the same months with data `delay` months old, and with the official data, LAG months old.
    One row per lead and late price: regret as a share of demand for each, then the saving with its 90% range.
    """
    n = len(Y)
    months = np.arange(n - test, n)
    total, rows = Y[months].sum(), []
    for lead in LEADS:
        for p in PREMIUMS:
            fresh, late = (regret(booking(ai[lead + d][months], levels, p), Y[months], p) for d in (delay, LAG))
            rows.append(dict(premium=p, lead=lead, fresh=fresh.sum() / total, late=late.sum() / total,
                             saving=saving_range(fresh, late)))
    return rows


def waiting_curve(lane_regret, volume):
    """Regret per tonne by lead for each lane: half own record, half all lanes, never falling with lead."""
    own = lane_regret.sum(1) / volume.sum(0)                         # leads x lanes
    shared = lane_regret.sum((1, 2)) / volume.sum()
    return np.maximum.accumulate(0.5 * own + 0.5 * shared[:, None], axis=0)


def saving_range(better, worse, draws=2000, seed=7):
    """Saving of one method over another, with a 90% bootstrap range over calendar months."""
    b, w = better.sum(1), worse.sum(1)
    pick = np.random.default_rng(seed).integers(0, len(b), (draws, len(b)))
    s = 1 - b[pick].sum(1) / w[pick].sum(1)
    return 1 - b.sum() / w.sum(), *np.quantile(s, [0.05, 0.95])


def signal_gate(Y, F, h, signal):
    """Would a live signal have improved the forecast? Returns error without it, with it, and the verdict.

    signal[t, lane] must be known when the forecast for t was made; NaN where a lane has none.
    """
    n = len(Y)
    base = F.mean(2)
    r = np.log(np.maximum(Y, 1) / np.maximum(base[:n], 1))
    plain = with_signal = total = 0.0
    for t in range(n - TEST, n):
        past = np.arange(START + h, t - h + 1)
        x, e = signal[past].ravel(), r[past].ravel()
        ok = np.isfinite(x) & np.isfinite(e)
        beta = (x[ok] * e[ok]).sum() / (x[ok] ** 2).sum()
        use = np.isfinite(signal[t])
        adj = base[t, use] * np.exp(beta * signal[t, use])
        plain += np.abs(base[t, use] - Y[t, use]).sum()
        with_signal += np.abs(adj - Y[t, use]).sum()
        total += Y[t, use].sum()
    return plain / total, with_signal / total, with_signal < plain * 0.99
