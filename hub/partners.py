"""The other end of the route: what European countries say arrived by air from the US.

Each country's statistics office files its own monthly figure with Eurostat, at its own speed. Two countries that count the
same flights should agree. When the US figure suddenly falls far below what the other side saw, a US airline report is
probably missing. This checks the official data. It does not change the forecast.
"""
import statistics

import requests

URL = "https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/avia_goocc"
ASK = {"format": "JSON", "lang": "EN", "freq": "M", "unit": "T", "tra_meas": "FRM_NLD", "schedule": "TOTAL", "partner": "US", "sinceTimePeriod": "2023-01"}
CODES = {"EL": "GR", "UK": "GB"}    # Eurostat's own codes for Greece and the United Kingdom.
ENOUGH, SHORT, LEAST = 9, 0.7, 500  # Normal months needed first. Then flag a month under 70% of what is expected and at least 500 tonnes short.


def fetch(get=requests.get, agent=None):
    """([(country, month, tonnes unloaded from the US)], {country: name})"""
    reply = get(URL, params=ASK, headers=agent, timeout=60)
    reply.raise_for_status()
    data = reply.json()
    if list(data["id"])[-3:] != ["geo", "time", "schedule"] or data["size"][-1] != 1:
        raise ValueError("Eurostat changed the shape of its answer")
    places, months = (list(data["dimension"][k]["category"]["index"]) for k in ("geo", "time"))
    rows = [(places[int(i) // len(months)], months[int(i) % len(months)], float(t)) for i, t in data["value"].items()]
    names = {CODES.get(c, c): n for c, n in data["dimension"]["geo"]["category"]["label"].items() if len(c) == 2}
    return [(CODES.get(c, c), m, t) for c, m, t in rows if len(c) == 2], names


def compare(us, abroad):
    """us and abroad: {month: tonnes} for one country. Returns [(month, us, abroad, expected US figure, missing)].

    The two sides never count in exactly the same way, so each country is compared with its own usual ratio: the median
    of its last 24 normal months. Months that were flagged do not count as normal.
    """
    normal, out = [], []
    for month in sorted(set(us) & set(abroad)):
        a, b = us[month], abroad[month]
        expected = b / statistics.median(normal[-24:]) if len(normal) >= ENOUGH and statistics.median(normal[-24:]) else None
        short = expected is not None and a < SHORT * expected and expected - a > LEAST
        out.append((month, a, b, expected, round(expected - a, 1) if short else 0.0))
        if not short and a > 0:
            normal.append(b / a)
    return out


def match(db):
    """Compare both ends for every country that reports, and save the result."""
    figures = {}
    for reporter, country, month, tonnes in db.execute("select reporter, country, month, tonnes from cargo_now"):
        figures.setdefault((reporter == "US", country), {})[month] = tonnes
    db.execute("delete from both_ends")
    for (home, country), abroad in figures.items():
        if not home and (True, country) in figures:
            db.executemany("insert into both_ends values (?,?,?,?,?,?)", [(country, *row) for row in compare(figures[True, country], abroad)])
