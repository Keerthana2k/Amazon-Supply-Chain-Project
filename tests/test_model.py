import datetime as dt
import json
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "pipeline"))
import fetch_live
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
    for f in (m.pool_booking, None):
        a, b = m.forecast_cube(Y, h), m.forecast_cube(changed, h)
        if f:
            assert np.allclose(f(a, Y, t, h, 1.5), f(b, changed, t, h, 1.5))
        else:
            assert np.allclose(m.interval(a, Y, t, h), m.interval(b, changed, t, h))
            assert np.allclose(m.accuracy_pick(a, Y, t, h), m.accuracy_pick(b, changed, t, h))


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


def test_ledger_never_rewrites(tmp_path):
    path = tmp_path / "ledger.json"
    e = dict(made="2026-12-23", data_through="2026-09", lane="DE", target="2027-01", forecast=100)
    run_model.update_ledger(path, [e], {})
    rows = run_model.update_ledger(path, [e | dict(forecast=999)], {("DE", "2027-01"): 110})
    assert len(rows) == 1 and rows[0]["forecast"] == 100 and rows[0]["actual"] == 110
    assert json.loads(path.read_text()) == rows
