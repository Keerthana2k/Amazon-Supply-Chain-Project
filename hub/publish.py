"""Everything that reads the central database gets its copy here: the page, the workbook, Power BI and anyone with SQL.

Writes to site/data/hub: live.json for the page, one CSV for each table, central.sqlite, tables.html and two workbooks.
"""
import csv
import datetime as dt
import html
import json
import pathlib
import sqlite3
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
import workbook  # noqa: E402

TABLES = {                          # Name: (what one row is, SQL). Power BI and the workbook use the same names.
    "kpis": ("One key figure", "select kpi, name, value, unit, target, status, changes, note, measured_at from kpis order by sort"),
    "kpi_history": ("One key figure in one update", "select h.run_at, h.kpi, k.name, h.value, k.unit from kpi_history h join kpis k using (kpi) order by run_at, sort"),
    "countries": ("One destination country now", "select country, coalesce(country_name, country) as name, region, airports, reporting, tonnes_day, tonnes_exposed from country_status order by tonnes_day desc"),
    "regions": ("One world region now", "select * from region_status order by tonnes_day desc"),
    "airports": ("One airport now", "select code, city, country, coalesce(country_name, country) as country_name, region, lat, lon, tonnes_day, status, risk, delay, event_at, arrived_at, age_minutes from airport_status order by tonnes_day desc"),
    "cargo": ("Tonnes to one country in one month, newest figure", "select c.country, coalesce(n.name, case c.country when 'ALL' then 'All destinations' else c.country end) as name, c.month, c.month || '-01' as month_start, c.tonnes, c.version from cargo_now c left join countries n using (country) where c.reporter = 'US' order by c.country, c.month"),
    "forecasts": ("One forecast from the newest set", "select f.country, n.name, f.month, f.month || '-01' as month_start, f.months_ahead, f.forecast, f.low, f.high, f.book, f.made from forecasts f join countries n using (country) where f.made = (select max(made) from forecasts) order by f.country, f.month"),
    "timeline": ("One country in one month, carried and forecast together", "with f as (select * from forecasts where made = (select max(made) from forecasts)) "
                 "select c.country, n.name, c.month, c.month || '-01' as month_start, c.tonnes as carried, null as forecast, null as low, null as high from cargo_now c join countries n using (country) where c.reporter = 'US' "
                 "union all select f.country, n.name, f.month, f.month || '-01', null, f.forecast, f.low, f.high from f join countries n using (country) order by 1, 3"),
    "accuracy": ("One tested forecast", "select a.country, n.name, a.month, a.month || '-01' as month_start, a.months_ahead, a.forecast, a.low, a.high, a.actual, abs(a.actual - a.forecast) as miss, a.inside_range from accuracy a join countries n using (country) order by a.country, a.month, a.months_ahead"),
    "both_ends": ("One country in one month, counted at both ends", "select b.country, n.name, b.month, b.month || '-01' as month_start, b.us, b.abroad, round(b.expected, 1) as expected, b.missing from both_ends b join countries n using (country) order by b.country, b.month"),
    "reporters": ("One statistics office", "select * from reporters order by newest desc, name"),
    "loads": ("One source in one update", "select * from loads where julianday(run_at) > (select julianday(now) - 14 from clock) order by run_at desc, source, region"),
}
SHOWN = 48                          # Hours of live reports in the public copy, to keep it small.


def rows(db, query, args=()):
    c = db.execute(query, args)
    return [d[0] for d in c.description], c.fetchall()


def page(db):
    """What the control tower draws: the state now, and every report of the last day with its delay in minutes."""
    now = db.execute("select now from clock").fetchone()[0]
    pack = lambda name: (lambda head, body: [dict(zip(head, r)) for r in body])(*rows(db, TABLES[name][1]))
    airports = pack("airports")
    slot = {a["code"]: i for i, a in enumerate(airports)}
    events = db.execute("select airport, round((julianday(event_at) - julianday(:now)) * 1440 + 1440), minutes_late, versions from arrivals "
                        "where julianday(event_at) > julianday(:now) - 1 and julianday(event_at) <= julianday(:now) order by event_at", {"now": now}).fetchall()
    slow = [dict(zip(("airport", "city", "country", "reports", "late", "average"), r)) for r in db.execute(
        "select airport, city, coalesce(n.name, a.country), count(*), sum(late), round(avg(max(minutes_late, 0)), 1) from arrivals a left join countries n using (country), clock "
        "where julianday(event_at) > julianday(now) - 1 group by airport having sum(late) > 0 order by sum(late) desc, 6 desc limit 8")]
    last = [dict(zip(("run_at", "source", "region", "ok", "read", "new", "corrected", "error"), r)) for r in db.execute("select * from (select *, row_number() over (partition by source, region order by run_at desc) as n from loads) where n = 1 order by source, region")]
    missed = [dict(zip(("run_at", "source", "region"), r)) for r in db.execute("select run_at, source, region from loads where ok = 0 order by run_at desc limit 5")]
    history = {}
    for kpi, run_at, value in db.execute("select kpi, run_at, value from kpi_history order by run_at"):
        history.setdefault(kpi, []).append([run_at, value])
    totals = dict(zip(("reports", "aircraft", "cargo", "revised", "updates", "models"), db.execute(
        "select (select count(*) from weather), (select count(*) from aircraft), (select count(*) from cargo), (select count(*) from cargo where version > 1), (select count(distinct run_at) from loads), (select count(*) from model_runs)").fetchone()))
    pairs = {}
    for country, name, month, _, us, seen, expected, missing in rows(db, TABLES["both_ends"][1])[1]:
        pairs.setdefault(country, dict(name=name, months=[]))["months"].append([month, round(us), round(seen), None if expected is None else round(expected), round(missing)])
    pairs = {c: p for c, p in pairs.items() if sum(m[1] + m[2] for m in p["months"][-12:]) > 6000}      # Leave out the very small ones.
    model = dict(zip(("built", "data_through"), db.execute("select built, data_through from model_runs order by built desc limit 1").fetchone()))
    return dict(now=now, kpis=pack("kpis"), regions=pack("regions"), airports=airports, events=[[slot[a], int(m), late if late is None else round(late), v] for a, m, late, v in events],
                slow=slow, loads=last, missed=missed, history={k: v[-60:] for k, v in history.items()}, totals=totals, model=model, both_ends=pairs, reporters=pack("reporters"))


def public_copy(db, path):
    """The same database with fewer hours of live reports, as one file that any SQL tool can open."""
    path.unlink(missing_ok=True)
    copy = sqlite3.connect(path)
    db.backup(copy)
    copy.execute("delete from weather where julianday(event_at) < (select julianday(now) from clock) - ?", (SHOWN / 24,))
    copy.commit()
    copy.execute("vacuum")
    copy.close()


def web_tables(tables):
    """Plain tables that Excel can read from the web and refresh."""
    cell = lambda v: "" if v is None else html.escape(str(v))
    body = "".join(f'<h2>{name}</h2><table id="{name}"><tr>{"".join(f"<th>{h}</th>" for h in head)}</tr>' + "".join(f"<tr>{''.join(f'<td>{cell(v)}</td>' for v in r)}</tr>" for r in body) + "</table>"
                   for name, (head, body) in tables.items() if name in workbook.LINKED)
    return f'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Commit Clock: tables for Excel</title></head><body><h1>Tables for Excel</h1>{body}</body></html>'


def main(central, site):
    out = pathlib.Path(site) / "data/hub"
    out.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(central)
    tables = {name: rows(db, query) for name, (_, query) in TABLES.items()}
    for name, (head, body) in tables.items():
        with (out / f"{name}.csv").open("w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerows([head, *body])
    (out / "live.json").write_text(json.dumps(page(db), separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    (out / "tables.html").write_text(web_tables(tables), encoding="utf-8")
    public_copy(db, out / "central.sqlite")
    db.close()
    now = dt.datetime.fromisoformat(tables["kpis"][1][0][-1].replace("Z", "+00:00"))
    workbook.build(tables, now, out)
