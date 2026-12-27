"""World numbers that move air cargo, written down once for each month a decision is made.

Fuel, the dollar, air freight prices, export prices, trade policy worry and leading indicators, all from FRED.
data/drivers.csv holds one row per decision month and only ever grows. A row uses what had been published by then, so
a figure that is revised later cannot leak into an old forecast. This matters most for the leading indicators,
which are redrawn every month. Their first saved versions are from July 2018, so older rows use those versions.
"""
import csv
import datetime as dt
import io
import pathlib

import numpy as np
import requests

URL = "https://fred.stlouisfed.org/graph/fredgraph.csv"
FILE = pathlib.Path(__file__).parents[1] / "data" / "drivers.csv"
# Our name: (FRED series, how many months before the decision its newest value is).
CHANGES = dict(fuel=("DJFUELUSGULF", 1), dollar=("DTWEXBGS", 1), outbound=("IS231", 1), inbound=("IC131", 1), exports=("IQ", 1))
WORRY = ("EPUTRADE", 2)
LEADING = dict(us="USALOLITOAASTSAM", de="DEULOLITOAASTSAM", jp="JPNLOLITOAASTSAM", cn="CHNLOLITOAASTSAM")
NAMES = ([f"{k}_{n}" for k in CHANGES for n in (3, 12)] + ["trade_worry"] + [f"leading_{k}{x}" for k in LEADING for x in ("", "_3")])


def shift(month, by):
    """'2026-09' moved by a number of months."""
    k = int(month[:4]) * 12 + int(month[5:]) - 1 + by
    return f"{k // 12}-{k % 12 + 1:02d}"


def fetch(series):
    """Monthly averages by month, as published today."""
    reply = requests.get(URL, params=dict(id=series, cosd="2003-01-01"), timeout=40)
    reply.raise_for_status()
    by_month = {}
    for day, value in list(csv.reader(io.StringIO(reply.text)))[1:]:
        if value not in ("", "."):
            by_month.setdefault(day[:7], []).append(float(value))
    if not by_month:
        raise ValueError(f"no values for {series}")
    return {k: float(np.mean(v)) for k, v in by_month.items()}


def at(values, month):
    """The value for a month, or the last one before it. The October 2025 price surveys never took place, for example."""
    for back in range(4):
        if shift(month, -back) in values:
            return values[shift(month, -back)]
    raise KeyError(month)


def row(month, get):
    """The numbers for a decision made in this month. get(series) returns {month: value}."""
    out = []
    for series, age in CHANGES.values():
        v, newest = get(series), shift(month, -age)
        out += [np.log(at(v, newest) / at(v, shift(newest, -n))) for n in (3, 12)]
    out.append(np.log(at(get(WORRY[0]), shift(month, -WORRY[1]))))
    for series in LEADING.values():
        v = get(series)
        newest = shift(month, -1)
        out += [at(v, newest), at(v, newest) - at(v, shift(newest, -3))]
    return out


def read(path=FILE):
    """{decision month: list of numbers, in the order of NAMES}"""
    with open(path) as f:
        return {r["month"]: [float(r[k]) for k in NAMES] for r in csv.DictReader(f)}


def add(month, path=FILE, get=fetch):
    """Write the row for this month if it is not there yet. An existing row is never changed."""
    if month in read(path) or month > dt.date.today().strftime("%Y-%m"):
        return False
    try:
        values = row(month, get)
    except (requests.RequestException, KeyError, ValueError) as err:
        print("drivers not updated:", type(err).__name__, err)
        return False
    with open(path, "a") as f:
        f.write(month + "," + ",".join(f"{v:.5f}" for v in values) + "\n")
    return True
