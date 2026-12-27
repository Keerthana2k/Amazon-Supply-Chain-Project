import datetime as dt
import json
import pathlib
import sys

import duckdb
import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "pipeline"))
import ai
import fetch_live
import fetch_planes
import model as m
import run_model


def series(n=100, k=4):
    rng = np.random.default_rng(1)
    t = np.arange(n)[:, None]
    return (1000 + 200 * np.arange(k)) * (1 + 0.1 * np.sin(2 * np.pi * t / 12)) * rng.normal(1, 0.08, (n, k))


def test_regret():
    assert m.regret(100, 100, 1.5) == 0
    assert m.regret(120, 100, 1.5) == 20          # 20 tonnes wasted
    assert np.isclose(m.regret(80, 100, 1.5), 10)  # 20 tonnes bought late at +50%


def test_no_peeking():
    """Changing months that were not yet published must not change a booking."""
    Y, h = series(), 5
    t = 90
    changed = Y.copy()
    changed[t - h + 1:] *= 7
    a, b = m.forecast_cube(Y, h), m.forecast_cube(changed, h)
    assert np.allclose(m.pool_booking(a, Y, t, h, 1.5), m.pool_booking(b, changed, t, h, 1.5))
    assert np.allclose(m.accuracy_pick(a, Y, t, h), m.accuracy_pick(b, changed, t, h))


class LastValue:
    """Stands in for the AI model: every quantile is a multiple of the last month it was shown."""
    def predict_quantiles(self, contexts, prediction_length, quantile_levels, batch_size):
        q = np.array(quantile_levels)
        return [c.numpy()[:, -1][:, None, None] * np.ones((1, prediction_length, 1)) * (0.5 + q) for c in contexts], None


def test_ai_no_peeking():
    """The AI row for month t may see nothing later than t-h."""
    Y = series()
    cubes = ai.quantile_cubes(Y, 6, m.START, LastValue())
    for h in (1, 4, 6):
        assert np.allclose(cubes[h][80][:, 9], Y[80 - h], rtol=1e-5)
        assert np.isnan(cubes[h][m.START + h - 1]).all()


def test_booking_is_the_cheapest_point():
    """Against many draws from the range, the chosen booking should cost least."""
    demand = np.random.default_rng(3).normal(1000, 100, 40000)
    q = np.quantile(demand, ai.QUANTILES)
    for p in (1.3, 2.0):
        cost = lambda b: m.regret(b, demand, p).mean()
        pick = float(m.booking(q[None], ai.QUANTILES, p)[0])
        assert cost(pick) <= min(cost(b) for b in range(700, 1300, 5)) * 1.002


def test_books_more_when_late_space_costs_more():
    Y, h = series(), 4
    F = m.forecast_cube(Y, h)
    assert (m.pool_booking(F, Y, 99, h, 3.0) > m.pool_booking(F, Y, 99, h, 1.2)).all()


def test_perfect_seasonal_series_is_forecast():
    y = 100 * (1 + 0.2 * np.sin(2 * np.pi * np.arange(72) / 12))
    f = m.forecasters(y[:60], 5)
    assert abs(f[4] - y[64]) < 1e-9 and abs(f[7] - y[64]) < 3


def test_waiting_never_looks_worse_than_booking_earlier():
    r = np.random.default_rng(2).random((6, 36, 4))
    assert (np.diff(m.waiting_curve(r, np.ones((36, 4))), axis=0) >= 0).all()


FAA = """<AIRPORT_STATUS_INFORMATION><Update_Time>now</Update_Time>
<Delay_type><Name>Ground Delay Programs</Name><Ground_Delay_List><Ground_Delay><ARPT>JFK</ARPT><Reason>wind</Reason>
<Avg>50 minutes</Avg></Ground_Delay></Ground_Delay_List></Delay_type>
<Delay_type><Name>Airport Closures</Name><Airport_Closure_List>
<Airport><ARPT>LAX</ARPT><Reason>LAX AD AP CLSD TO NON SKED TRANSIENT GA ACFT</Reason></Airport>
<Airport><ARPT>MIA</ARPT><Reason>MIA AD AP CLSD</Reason></Airport></Airport_Closure_List></Delay_type>
</AIRPORT_STATUS_INFORMATION>"""


class Reply:
    def __init__(self, text="", rows=None):
        self.text, self.rows = text, rows

    def raise_for_status(self):
        pass

    def json(self):
        return self.rows


def test_live_exposure():
    now = dt.datetime(2026, 12, 23, tzinfo=dt.timezone.utc)
    s = int(now.timestamp())
    taf = [{"icaoId": "PANC", "fcsts": [{"timeFrom": s, "timeTo": s + 9000, "wgst": 45, "visib": "6+"}]}]
    get = lambda url, **k: Reply(FAA) if url == fetch_live.FAA else Reply(rows=taf)
    out = fetch_live.build({"XX": {"JFK": 10, "LAX": 20, "MIA": 5, "ANC": 7}}, get, now)
    assert out["lanes"]["XX"] == {"active": 15, "ahead": 7, "daily": 42}
    assert "LAX" not in out["airports"]           # Closed to private aircraft only.


def test_failed_feed_is_reported():
    def broken(*a, **k):
        raise ConnectionError
    out = fetch_live.build({"XX": {"JFK": 10}}, broken)
    assert not out["feeds"]["faa"]["ok"] and not out["feeds"]["weather"]["ok"]


def test_planes_keep_only_airborne_cargo_airlines():
    a = dict(flight="FDX12 ", t="B77L", lat=1, lon=2, gs=480, track=90, alt_baro=35000, seen_pos=3)
    others = [a | dict(flight="UAL9"), a | dict(alt_baro="ground"), a | dict(seen_pos=900), {"flight": "FDX13"}]
    rows = fetch_planes.keep({"now": 1_000_000, "ac": [a, *others]})
    assert [r["call"] for r in rows] == ["FDX12"] and rows[0]["heard"] == 997


def test_sightings_need_a_low_aircraft_near_a_us_airport():
    airports = {"MIA": [25.79, -80.29], "CVG": [39.05, -84.66]}
    low = dict(call="CJT1", lat=25.8, lon=-80.2, feet=1800, heard=50)
    high, far = low | dict(call="CKS1", feet=35000), low | dict(call="GTI1", lat=30)
    old = {"CJT": dict(call="CJT9", airport="CVG", heard=10), "ABX": dict(call="ABX1", airport="CVG", heard=5)}
    seen = fetch_planes.sightings([low, high, far], airports, old)
    assert seen["CJT"] == dict(call="CJT1", airport="MIA", heard=50) and seen["ABX"] == old["ABX"] and len(seen) == 2


def test_failed_plane_feed_is_reported():
    def broken(*a, **k):
        raise ConnectionError
    out = fetch_planes.build(broken)
    assert not out["ok"] and len(out["failed"]) == len(fetch_planes.TYPES)


def test_silent_airline_is_found():
    """A steady airline that stops filing is listed. An occasional one is not."""
    db = duckdb.connect()
    rows = [("AA", "US", "DE", 1, m) for m in range(1, 13)] + [("ZZ", "US", "DE", 1, m) for m in range(1, 11)] + \
           [("QQ", "US", "DE", 1, m) for m in (2, 5)]
    db.execute("create table market (UNIQUE_CARRIER text, ORIGIN_COUNTRY text, DEST_COUNTRY text, FREIGHT double, "
               "MAIL double, YEAR int, MONTH int)")
    db.executemany("insert into market values (?, ?, ?, 2204.62 * ?, 0, 2026, ?)", rows)
    db.execute((pathlib.Path(__file__).parents[1] / "sql/silent.sql").read_text())
    found = db.execute("select airline, month(last_month), tonnes from silent").fetchall()
    assert [(a, b) for a, b, _ in found] == [("ZZ", 10)] and np.isclose(found[0][2], 1)


def test_ledger_never_rewrites(tmp_path):
    path = tmp_path / "ledger.json"
    e = dict(made="2026-12-23", data_through="2026-09", lane="DE", target="2027-01", forecast=100)
    run_model.update_ledger(path, [e], {})
    rows = run_model.update_ledger(path, [e | dict(forecast=999)], {("DE", "2027-01"): 110})
    assert len(rows) == 1 and rows[0]["forecast"] == 100 and rows[0]["actual"] == 110
    assert json.loads(path.read_text()) == rows


def test_same_inputs_same_forecast():
    """The daily job leaves the saved forecast alone unless the cargo, the factors or the code changed."""
    db = duckdb.connect()
    for t in ("market", "segment"):
        db.execute(f"create table {t} as select 2026 as YEAR, 9 as MONTH, 1000.0 as FREIGHT, 5.0 as MAIL")
    before = run_model.inputs(db)
    assert run_model.inputs(db) == before
    db.execute("update market set FREIGHT = 1001")
    assert run_model.inputs(db) != before
