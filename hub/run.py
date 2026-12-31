"""The central database: every world region collects by itself, and SQL joins the parts into one.

1. Seven regions collect at the same time, each into its own small database in work/hub/regions.
2. sql/merge.sql joins each part into work/hub/central.db. Late reports find their place by the time of the event,
   corrections replace the first version, and repeats change nothing.
3. Official cargo, plans, forecasts and accuracy are loaded from the files the forecast writes. Revised cargo figures are
   kept as new versions.
4. hub/publish.py writes what the pages, the workbook and Power BI read.
    python hub/run.py
"""
import csv
import datetime as dt
import json
import pathlib
import sqlite3
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import requests

HERE, ROOT = pathlib.Path(__file__).parent, pathlib.Path(__file__).parents[1]
sys.path[:0] = [str(HERE), str(ROOT / "pipeline")]
import fetch_live  # noqa: E402
import fetch_planes  # noqa: E402
import partners  # noqa: E402

METAR, RATES = "https://aviationweather.gov/api/data/metar", "https://api.frankfurter.dev/v1/"
FIRST, KEEP, MOST = 26, 7, 400      # Hours to read on the first run, days of live reports to keep, and the most rows one reply can hold.
PACE, turn = 0.8, threading.Lock()  # Seconds between two questions to the weather service, which allows 100 a minute.
SQL = {p.stem: p.read_text() for p in (HERE / "sql").glob("*.sql")}


def stamp(t):
    return t.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read(text):
    return dt.datetime.fromisoformat(text.replace("Z", "+00:00"))


def risk(report):
    """The first serious condition in an airport's weather report, or None. Same limits as the US forecasts in fetch_live."""
    sky, gust = report.get("wxString") or "", report.get("wgst") or 0
    try:
        sees = float(str(report.get("visib") if report.get("visib") is not None else 10).rstrip("+"))
    except ValueError:
        sees = 10.0
    return ("thunderstorms" if "TS" in sky else "freezing rain" if "FZRA" in sky or "FZDZ" in sky else "heavy snow" if "+SN" in sky else
            f"gusts to {gust} knots" if gust >= 35 else "very low visibility" if sees < 0.5 else None)


def collect(region, airports, planes, folder, hours, get=requests.get):
    """One region reads its own airports into its own database. Returns how it went, and never raises."""
    path, names = folder / f"{region.lower().replace(' ', '-')}.db", {a["icao"]: a["code"] for a in airports}
    path.unlink(missing_ok=True)
    db, rows, error = sqlite3.connect(path), [], None
    db.executescript(SQL["regional"])
    try:
        ids = list(names)
        waiting = [ids[i:i + 40] for i in range(0, len(ids), 40)] if hours < 6 else [ids[i:i + 8] for i in range(0, len(ids), 8)]
        while waiting:
            part = waiting.pop()
            with turn:
                time.sleep(PACE)
            reply = get(METAR, params={"ids": ",".join(part), "format": "json", "hours": hours}, headers=fetch_live.AGENT, timeout=60)
            reply.raise_for_status()
            if reply.status_code == 204 or not reply.text.strip():
                continue
            answer = reply.json()
            if len(answer) >= MOST and len(part) > 1:        # The reply was cut short, so ask again in two halves.
                waiting += [part[:len(part) // 2], part[len(part) // 2:]]
                continue
            for r in answer:
                if r.get("icaoId") in names and r.get("reportTime") and r.get("receiptTime"):
                    sees = r.get("visib")
                    rows.append((names[r["icaoId"]], stamp(read(r["reportTime"])), stamp(read(r["receiptTime"])), r.get("wgst"),
                                 float(str(sees).rstrip("+")) if sees not in (None, "") else None, r.get("wxString"), risk(r)))
    except Exception as err:
        error = type(err).__name__
    db.executemany("insert into weather values (?,?,?,?,?,?,?)", rows)
    db.executemany("insert into aircraft values (:call,:event_at,:airline,:type,:lat,:lon,:feet,:airport)", planes)
    db.commit()
    db.close()
    return dict(region=region, path=path, error=error, read=len(rows))


def nearest(planes, airports):
    """Each aircraft report goes to the region of the closest airport in the list."""
    out = {}
    for p in planes:
        near = min(airports, key=lambda a: fetch_planes.distance((p["lat"], p["lon"]), (a["lat"], a["lon"])))
        close = p["feet"] <= fetch_planes.LOW_FEET and fetch_planes.distance((p["lat"], p["lon"]), (near["lat"], near["lon"])) <= fetch_planes.NEAR_KM
        out.setdefault(near["region"], []).append(p | {"event_at": stamp(dt.datetime.fromtimestamp(p["heard"], dt.timezone.utc)), "airport": near["code"] if close else None})
    return out


def merge(db, part, now):
    """Join one region. Returns how many reports were new and how many were corrections."""
    count = lambda: db.execute("select count(*), coalesce(sum(versions - 1), 0) from weather").fetchone()
    before = count()
    db.execute("attach ? as local", (str(part["path"]),))
    for statement in SQL["merge"].split(";\n"):
        if statement.strip():
            db.execute(statement, {"now": now, "region": part["region"]})
    db.commit()
    db.execute("detach local")
    after = count()
    db.execute("insert or replace into loads values (?,?,?,?,?,?,?,?)", (now, "airport weather", part["region"], part["error"] is None, part["read"], after[0] - before[0], after[1] - before[1], part["error"]))


def add_cargo(db, reporter, rows, now):
    """rows: (country, month, tonnes). A changed figure becomes a new version. Returns (new, changed)."""
    old = {(c, m): (v, t) for c, m, v, t in db.execute("select country, month, version, tonnes from cargo_now where reporter = ?", (reporter,))}
    new, changed = [], []
    for country, month, tonnes in rows:
        have = old.get((country, month))
        if have is None:
            new.append((reporter, country, month, 1, tonnes, now))
        elif abs(have[1] - tonnes) > 0.05:
            changed.append((reporter, country, month, have[0] + 1, tonnes, now))
    db.executemany("insert into cargo values (?,?,?,?,?,?)", new + changed)
    return len(new), len(changed)


def sheet(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def official(db, site, now):
    """The monthly side: cargo, plans, forecasts and accuracy, from the files that the forecast writes."""
    data = site / "data"
    index, model = json.loads((data / "routes/index.json").read_text()), json.loads((data / "model.json").read_text())
    total = {}
    for _, _, country, _, history in index["routes"]:
        for month, t in zip(index["history"], history):
            total[country, month] = total.get((country, month), 0) + t
    desk = json.loads((data / "desk.json").read_text())
    total |= {(l["code"], m): t for l in model["lanes"] for m, t in zip(desk["total_months"], l["history"])}     # The 18 largest, with every route.
    total |= {("ALL", m): t for m, t in zip(desk["total_months"], desk["total"])}
    new, changed = add_cargo(db, "US", [(c, m, round(t, 1)) for (c, m), t in total.items()], now)
    db.execute("insert or replace into loads values (?,?,?,?,?,?,?,?)", (now, "official cargo", "United States", 1, len(total), new, changed, None))
    db.executemany("insert or replace into countries values (?,?)", [*desk["names"].items(), ("US", "United States")])
    db.execute("delete from plans")
    db.executemany("insert into plans values (?,?,?,?,?,?,?,?,?)", [(r["airport"], r["country_code"], r["month"], int(r["months_ahead"]), *(float(r[k]) for k in "planned safe_from safe_to change expected_saving".split())) for r in sheet(site / "reports/plans.csv")])
    network = json.loads((data / "network.json").read_text())
    db.executemany("insert or replace into plan_totals values (?,?)", [(k, network[k]) for k in ("plans", "reviewed", "outside", "all_saves")])
    db.execute("delete from accuracy")
    db.executemany("insert into accuracy values (?,?,?,?,?,?,?,?,?)", [(r["country_code"], r["month"], int(r["months_ahead"]), *(float(r[k]) for k in "forecast low high booked actual".split()), int(r["inside_range"])) for r in sheet(site / "reports/accuracy.csv")])
    db.executemany("insert or replace into forecasts values (?,?,?,?,?,?,?,?,?,?)", [(r["made"], r.get("model") or "First version", r["lane"], r["target"], r["lead"], r["forecast"], r["low"], r["high"], r["book"], r.get("actual")) for r in json.loads((data / "ledger.json").read_text())])
    db.execute("insert or ignore into model_runs values (?,?,?,?)", (model["inputs"], model["built"], model["data_through"], now))


def world(db, now, get=requests.get):
    """The two feeds that belong to no region: US airport delays and exchange rates."""
    try:
        reply = get(fetch_live.FAA, headers=fetch_live.AGENT, timeout=30)
        reply.raise_for_status()
        active, _ = fetch_live.parse_faa(reply.text)
        before = db.execute("select max(run_at) from loads where source = 'airport delays' and ok = 1").fetchone()[0]
        for airport, reason in active.items():
            open_now = db.execute("select first_seen from delays where airport = ? and last_seen = ?", (airport, before)).fetchone()
            db.execute("insert or replace into delays values (?,?,?,?)", (airport, open_now[0] if open_now else now, now, reason))
        done = (1, len(active), len(active), 0, None)
    except Exception as err:
        done = (0, 0, 0, 0, type(err).__name__)
    db.execute("insert or replace into loads values (?,?,?,?,?,?,?,?)", (now, "airport delays", "United States", *done))
    try:
        have = db.execute("select max(day) from rates").fetchone()[0]
        reply = get(RATES + (f"{have}.." if have else f"{read(now).date() - dt.timedelta(days=90)}.."), params={"base": "USD"}, headers=fetch_live.AGENT, timeout=30)
        reply.raise_for_status()
        rows = [(c, day, now, r) for day, q in reply.json()["rates"].items() for c, r in q.items()]
        fresh = db.executemany("insert or ignore into rates values (?,?,?,?)", rows).rowcount
        done = (1, len(rows), fresh, 0, None)
    except Exception as err:
        done = (0, 0, 0, 0, type(err).__name__)
    db.execute("insert or replace into loads values (?,?,?,?,?,?,?,?)", (now, "exchange rates", "All", *done))


def open_central(path):
    """Open the central database. A damaged file is set aside, and the live side fills up again by itself."""
    db = sqlite3.connect(path)
    try:
        if db.execute("pragma quick_check").fetchone()[0] != "ok":
            raise sqlite3.DatabaseError
    except sqlite3.DatabaseError:
        db.close()
        path.replace(path.with_suffix(".damaged"))
        print("The central database was damaged. Starting a new one.")
        db = sqlite3.connect(path)
    db.executescript(SQL["schema"] + SQL["views"])
    return db


def abroad(db, now, get=requests.get):
    """Cargo as counted by other countries. Eurostat publishes at most daily, so ask once a day."""
    last = db.execute("select max(run_at) from loads where source = 'cargo counted abroad' and ok = 1").fetchone()[0]
    if last and read(now) - read(last) < dt.timedelta(hours=20):
        return
    try:
        (found, names), by = partners.fetch(get, fetch_live.AGENT), {}
        db.executemany("insert or ignore into countries values (?,?)", names.items())
        for country, month, tonnes in found:
            by.setdefault(country, []).append((country, month, tonnes))
        counts = [add_cargo(db, country, rows, now) for country, rows in by.items()]
        done = (1, len(found), sum(c[0] for c in counts), sum(c[1] for c in counts), None)
    except Exception as err:
        done = (0, 0, 0, 0, type(err).__name__)
    db.execute("insert or replace into loads values (?,?,?,?,?,?,?,?)", (now, "cargo counted abroad", "Europe", *done))


def main(folder="work/hub", site="site", get=requests.get, now=None):
    folder, site, began = pathlib.Path(folder), pathlib.Path(site), time.time()
    (folder / "regions").mkdir(parents=True, exist_ok=True)
    now = stamp(now or dt.datetime.now(dt.timezone.utc))
    db = open_central(folder / "central.db")
    airports = [a | {k: float(a[k]) for k in ("lat", "lon", "tonnes_day")} for a in sheet(ROOT / "data/stations.csv")]
    db.execute("delete from airports")
    db.executemany("insert into airports values (:code,:icao,:city,:country,:region,:lat,:lon,:tz,:tonnes_day)", airports)
    seen = json.loads((site / "data/planes.json").read_text())["planes"] if (site / "data/planes.json").exists() else []
    planes = nearest(seen, airports)
    regions = sorted({a["region"] for a in airports})

    def job(region):                 # Each region reads from its own last success, so that an outage leaves no gap.
        last = done.get(region)
        hours = FIRST if not last else min(FIRST, int((read(now) - read(last)).total_seconds() // 3600) + 3)
        return collect(region, [a for a in airports if a["region"] == region], planes.get(region, []), folder / "regions", hours, get)

    done = dict(db.execute("select region, max(run_at) from loads where source = 'airport weather' and ok = 1 group by region"))
    with ThreadPoolExecutor(4) as pool:
        parts = list(pool.map(job, regions))
    for part in parts:
        merge(db, part, now)
    world(db, now, get)
    official(db, site, now)
    abroad(db, now, get)
    partners.match(db)
    old = stamp(read(now) - dt.timedelta(days=KEEP))
    for table in ("weather", "aircraft"):
        db.execute(f"delete from {table} where event_at < ?", (old,))
    db.execute("delete from loads where run_at < ?", (stamp(read(now) - dt.timedelta(days=60)),))
    db.execute("insert or replace into kpi_history select measured_at, kpi, value from kpis where value is not null")
    db.commit()
    db.close()
    import publish
    publish.main(folder / "central.db", site)
    print(f"{sum(p['read'] for p in parts):,} reports read in {time.time() - began:.0f} s,", [p["region"] for p in parts if p["error"]] or "every region answered")


if __name__ == "__main__":
    main()
