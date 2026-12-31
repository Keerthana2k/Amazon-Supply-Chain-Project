import csv
import datetime as dt
import json
import pathlib
import sqlite3
import sys
import zipfile

import pytest

ROOT = pathlib.Path(__file__).parents[1]
sys.path[:0] = [str(ROOT / "hub"), str(ROOT / "pipeline")]
import partners
import powerbi
import publish
import run
import workbook

NOW = "2026-12-31T06:00:00Z"
PLACES = [dict(code="FRA", icao="EDDF", city="Frankfurt", country="DE", region="Europe", lat=50.0, lon=8.5, tz="Europe/Berlin", tonnes_day=100.0),
          dict(code="NBO", icao="HKJK", city="Nairobi", country="KE", region="Africa", lat=-1.3, lon=36.9, tz="Africa/Nairobi", tonnes_day=10.0)]


def report(icao, at, got, **more):
    return dict(icaoId=icao, reportTime=at, receiptTime=got, visib="6+", **more)


class Reply:
    status_code = 200

    def __init__(self, data):
        self.data, self.text = data, "x"

    def raise_for_status(self):
        pass

    def json(self):
        return self.data


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setattr(run, "PACE", 0)
    db = run.open_central(tmp_path / "central.db")
    db.executemany("insert into airports values (:code,:icao,:city,:country,:region,:lat,:lon,:tz,:tonnes_day)", PLACES)
    return db


def load(db, folder, region, reports, now=NOW, fail=False):
    def get(url, **_):
        if fail:
            raise ConnectionError
        return Reply(reports)
    part = run.collect(region, [p for p in PLACES if p["region"] == region], [], folder, 3, get)
    run.merge(db, part, now)
    return part


def test_a_late_report_is_filed_under_its_own_time_and_repeats_change_nothing(db, tmp_path):
    late, on_time = report("HKJK", "2026-12-31T04:00:00.000Z", "2026-12-31T05:30:00.000Z"), report("HKJK", "2026-12-31T05:00:00.000Z", "2026-12-31T05:04:00.000Z")
    load(db, tmp_path, "Africa", [on_time])
    load(db, tmp_path, "Africa", [on_time, late], "2026-12-31T06:10:00Z")
    load(db, tmp_path, "Africa", [on_time, late], "2026-12-31T06:20:00Z")
    assert db.execute("select event_at, minutes_late, late from arrivals order by event_at").fetchall() == [("2026-12-31T04:00:00Z", 90.0, 1), ("2026-12-31T05:00:00Z", 4.0, 0)]
    assert db.execute("select rows_new from loads order by run_at").fetchall() == [(1,), (1,), (0,)]
    assert db.execute("select event_at from airport_status where code = 'NBO'").fetchone()[0] == "2026-12-31T05:00:00Z"      # The late one never replaces a newer one.


def test_a_correction_replaces_the_first_report_and_an_older_copy_does_not(db, tmp_path):
    first, fixed = report("EDDF", "2026-12-31T05:20:00Z", "2026-12-31T05:25:00Z", wxString="TS"), report("EDDF", "2026-12-31T05:20:00Z", "2026-12-31T05:40:00Z")
    load(db, tmp_path, "Europe", [first])
    assert db.execute("select status from airport_status where code = 'FRA'").fetchone()[0] == "bad weather"
    load(db, tmp_path, "Europe", [fixed], "2026-12-31T06:10:00Z")
    load(db, tmp_path, "Europe", [first], "2026-12-31T06:20:00Z")
    assert db.execute("select risk, versions from weather").fetchall() == [(None, 2)]


def test_one_failed_region_does_not_hold_up_the_others(db, tmp_path):
    load(db, tmp_path, "Africa", [], fail=True)
    load(db, tmp_path, "Europe", [report("EDDF", "2026-12-31T05:20:00Z", "2026-12-31T05:25:00Z")])
    assert dict(db.execute("select code, status from airport_status")) == {"FRA": "normal", "NBO": "silent"}
    assert db.execute("select region, ok, error from loads order by region").fetchall() == [("Africa", 0, "ConnectionError"), ("Europe", 1, None)]


def test_a_reply_that_was_cut_short_is_asked_again_in_halves(monkeypatch, tmp_path):
    monkeypatch.setattr(run, "PACE", 0)
    monkeypatch.setattr(run, "MOST", 2)
    asked = []

    def get(url, params, **_):
        ids = params["ids"].split(",")
        asked.append(len(ids))
        return Reply([report(i, "2026-12-31T05:00:00Z", "2026-12-31T05:01:00Z") for i in ids][:2])
    places = [PLACES[0] | {"icao": f"ED{i:02}", "code": f"X{i}"} for i in range(4)]
    part = run.collect("Europe", places, [], tmp_path, 3, get)
    assert asked[0] == 4 and sqlite3.connect(part["path"]).execute("select count(distinct airport) from weather").fetchone()[0] == 4


def test_a_revised_cargo_figure_is_a_new_version_and_the_old_one_stays(db):
    assert run.add_cargo(db, "US", [("DE", "2026-09", 100.0)], NOW) == (1, 0)
    assert run.add_cargo(db, "US", [("DE", "2026-09", 100.0)], NOW) == (0, 0)
    assert run.add_cargo(db, "US", [("DE", "2026-09", 120.0), ("DE", "2026-10", 90.0)], NOW) == (1, 1)
    assert db.execute("select tonnes, version from cargo_now order by month").fetchall() == [(120.0, 2), (90.0, 1)]
    assert db.execute("select count(*) from cargo").fetchone()[0] == 3


def test_a_missing_airline_shows_as_a_gap_and_a_steady_difference_does_not():
    months = [f"2025-{m:02}" for m in range(1, 13)]
    abroad = {m: 1300.0 for m in months}                       # The other side always counts 30% more.
    us = {m: 1000.0 for m in months} | {"2025-11": 100.0, "2025-12": 90.0}
    rows = {m: missing for m, _, _, _, missing in partners.compare(us, abroad)}
    assert rows["2025-11"] == 900 and rows["2025-12"] == 910   # The first gap does not become the new normal.
    assert not any(v for m, v in rows.items() if m < "2025-11")


def test_eurostat_answers_are_read_by_country_and_month():
    data = dict(id=["freq", "geo", "time", "schedule"], size=[1, 3, 2, 1], value={"0": 5, "3": 7, "4": 9},
                dimension=dict(geo=dict(category=dict(index={"EL": 0, "DE": 1, "EU28": 2}, label={"EL": "Greece", "DE": "Germany", "EU28": "EU"})), time=dict(category=dict(index={"2026-01": 0, "2026-02": 1}))))
    assert partners.fetch(lambda *_, **__: Reply(data)) == ([("GR", "2026-01", 5.0), ("DE", "2026-02", 7.0)], {"GR": "Greece", "DE": "Germany"})


def test_a_damaged_database_is_set_aside(tmp_path):
    (tmp_path / "central.db").write_bytes(b"not a database, but long enough to look like one" * 40)
    assert run.open_central(tmp_path / "central.db").execute("select count(*) from weather").fetchone() == (0,)
    assert (tmp_path / "central.damaged").exists()


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    """A full run on the real monthly files, with made-up live feeds."""
    folder, site = tmp_path_factory.mktemp("hub"), tmp_path_factory.mktemp("site")
    for name in ("data", "reports"):
        (site / name).symlink_to(ROOT / "site" / name) if name == "reports" else (site / name).mkdir()
    for name in ("routes", "model.json", "desk.json", "network.json", "ledger.json"):
        (site / "data" / name).symlink_to(ROOT / "site/data" / name)

    def get(url, params=None, **_):
        if "metar" in url:
            return Reply([report(i, "2026-12-31T05:30:00Z", "2026-12-31T05:35:00Z") for i in params["ids"].split(",")])
        if "frankfurter" in url:
            return Reply({"rates": {"2026-12-30": {"EUR": 0.9}}})
        raise ConnectionError
    keep, run.PACE = run.PACE, 0
    run.main(folder, site, get, dt.datetime(2026, 12, 31, 6, tzinfo=dt.timezone.utc))
    run.PACE = keep
    return site


def test_every_copy_shows_the_same_figures(site):
    out = site / "data/hub"
    live, network, desk = json.loads((out / "live.json").read_text()), json.loads((ROOT / "site/data/network.json").read_text()), json.loads((ROOT / "site/data/desk.json").read_text())
    kpis = {k["kpi"]: k for k in live["kpis"]}
    table = {r["kpi"]: r for r in csv.DictReader((out / "kpis.csv").open())}
    assert kpis["plans_outside"]["value"] == network["outside"] and kpis["cargo"]["value"] == desk["total"][-1]
    assert kpis["airports_reporting"]["value"] == 1 and all(float(table[k]["value"] or 0) == (v["value"] or 0) for k, v in kpis.items())
    copy = sqlite3.connect(out / "central.sqlite")
    assert copy.execute("select value from kpis where kpi = 'cargo'").fetchone()[0] == kpis["cargo"]["value"]
    import openpyxl
    book = openpyxl.load_workbook(out / "commit-clock-live.xlsx", data_only=True)
    assert [c.value for c in book["Dashboard"]["B"][4:13]] == [kpis[k]["value"] or 0 for k in kpis]


def test_the_refreshing_workbook_points_at_tables_that_exist(site):
    out = site / "data/hub"
    page = (out / "tables.html").read_text()
    with zipfile.ZipFile(out / "commit-clock-live-refresh.xlsx") as z:
        links = z.read("xl/connections.xml").decode()
    assert all(f'<s v="{t}"/>' in links and f'<table id="{t}">' in page for t in workbook.LINKED)


def test_power_bi_reads_the_columns_that_are_published(site):
    for name, columns in powerbi.TABLES.items():
        with (site / f"data/hub/{name}.csv").open() as f:
            assert next(csv.reader(f)) == list(columns), name
    assert set(powerbi.TABLES) <= set(publish.TABLES)
