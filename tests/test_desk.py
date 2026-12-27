import json
import pathlib
import sys

import duckdb
import numpy as np
import pandas as pd
import pytest

ROOT = pathlib.Path(__file__).parents[1]
sys.path[:0] = [str(ROOT / "ops"), str(ROOT / "pipeline"), str(ROOT / "analysis")]
import desk
import model as m
import own
import reports
import risks

MONTHS = pd.date_range("2015-01-01", periods=80, freq="MS")
LEVELS = own.LEVELS


def ranges(Y):
    """Each range is centred on the last month seen, so it holds nothing from later months."""
    out = {}
    for h in range(1, 10):
        out[h] = np.full((len(Y) + h, Y.shape[1], len(LEVELS)), np.nan)
        out[h][h:] = Y[:, :, None] * (0.8 + 0.4 * LEVELS)
    return out


def test_the_parts_of_a_miss_add_up():
    t = pd.DataFrame(np.random.default_rng(1).uniform(0, 100, (80, 7)), index=MONTHS, columns=list("ABCDEFG"))
    parts = desk.split_miss(t, MONTHS, 70, 6, 500)
    assert np.isclose(sum(e for e, _ in parts.values()), 500)
    assert np.isclose(sum(a - e for e, a in parts.values()), t.iloc[70].sum() - 500)


def test_verdict_names_an_airline_that_vanished_and_admits_when_it_cannot_tell():
    tag, why = desk.verdict(dict(A=(400, 0), B=(600, 610)), 610, 1000, False, str)
    assert tag == "missing" and "A" in why
    assert desk.verdict(dict(A=(300, 200), B=(300, 210), C=(400, 490)), 900, 1000, False, str)[0] in ("one", "unclear")
    assert desk.verdict(dict(A=(250, 200), B=(250, 200), C=(250, 200), D=(250, 200)), 800, 1000, False, str)[0] == "broad"
    assert desk.verdict(dict(A=(400, 390)), 390, 400, True, str)[0] == "normal"


def test_warning_signs_never_see_later_months():
    Y = np.random.default_rng(2).uniform(90, 110, (80, 3))
    later = Y.copy()
    later[61:] *= 3
    parts = lambda Y: {d: {c: pd.DataFrame(np.outer(Y[:, j], [0.6, 0.4]), index=MONTHS, columns=["A", "B"]) for j, c in enumerate("XYZ")} for d in ("airline", "airport")}
    a, b = (risks.signs(60, y, ranges(y), parts(y), MONTHS, list("XYZ")) for y in (Y, later))
    assert all((a[s] == b[s]).all() for s in a)
    assert a["one_airline"].all()


def test_own_forecast_never_sees_later_months():
    rng = np.random.default_rng(3)
    mine, market = rng.uniform(40, 60, (80, 4)), rng.uniform(900, 1100, (80, 4))
    more = mine.copy()
    more[61:] *= 5
    lane = np.arange(4)
    a, b = (own.centers(x, market, 60, 6, ranges(market)[6][66][lane, own.MID])[0] for x in (mine, more))
    assert all(np.allclose(a[k], b[k]) for k in a)
    r = own.rows(mine, market, lane, ranges(market), range(30, 80), 3)
    changed = dict(r, actual=np.where(r["t"] >= 60, 9999.0, r["actual"]))
    assert np.allclose(own.spread(r, own.CHOSEN, 60), own.spread(changed, own.CHOSEN, 60))


def test_the_check_finds_an_airline_that_filed_legs_as_trips():
    db = duckdb.connect()
    rows = [(a, y, mo, 5e6, 5e6 if a == "AA" and (y, mo) == (2025, 6) else 1e7) for a in ("AA", "BB") for y in (2024, 2025) for mo in range(1, 13)]
    for name, k in (("market", 3), ("segment", 4)):
        frame = pd.DataFrame([dict(UNIQUE_CARRIER=r[0], YEAR=r[1], MONTH=r[2], FREIGHT=float(r[k]), MAIL=0.0, ORIGIN_COUNTRY="US", DEST_COUNTRY="DE") for r in rows])
        db.register(name, frame)
    got = db.execute((ROOT / "ops/checks/legs_as_trips.sql").read_text()).fetchall()
    assert len(got) == 1 and str(got[0][0]) == "2025-06-01" and got[0][2] == "AA" and abs(got[0][1] - 5e6 / 2204.62) < 1


def test_saved_results_agree_with_the_page():
    data = {f: json.loads((ROOT / f"site/data/{f}.json").read_text()) for f in ("desk", "model", "network", "causes")}
    if data["desk"]["data_through"] != data["model"]["data_through"]:
        pytest.skip("The desk has not been rebuilt for the newest month yet.")       # Must not stop the next forecast.
    assert [l["code"] for l in data["desk"]["lanes"]] == [l["code"] for l in data["model"]["lanes"]]
    A = data["desk"]["accuracy"]
    assert len(A["months"]) == m.TEST == len(A["actual"])
    for lane, rows in data["causes"].items():
        j = [l["code"] for l in data["desk"]["lanes"]].index(lane)
        for t, r in enumerate(rows):
            assert abs(sum(a - e for _, e, a in r["airline"]) - (A["actual"][t][j] - A["leads"]["3"]["middle"][t][j])) < 12


def test_reports_are_written(tmp_path, monkeypatch):
    monkeypatch.setattr(reports, "OUT", tmp_path)
    reports.main()
    index = json.loads((tmp_path / "index.json").read_text())
    assert {"Daily brief", "Business review", "Space plan memo"} <= {r["name"] for r in index["reports"]}
    for p in tmp_path.glob("*.html"):
        assert "nan" not in p.read_text().lower().replace("finance", "") and "{" not in p.read_text().split("</style>")[1]


def test_normal_limits_flag_only_a_clear_jump():
    calm = [0.10, 0.11, 0.09, 0.10, 0.12, 0.10, 0.11, 0.09]
    _, top = reports.limits(calm)
    assert max(calm) < top < 0.2
