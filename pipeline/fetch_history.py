"""Download two DOT T-100 tables, one zip per year.

market:  cargo by where it was loaded and unloaded. This is demand.
segment: every flight leg with its payload. This is capacity.
Legs alone would overstate demand, because Asian freighters refuel in Anchorage on the way to Mexico.
"""
import datetime as dt
import html
import pathlib
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests

URL = "https://www.transtats.bts.gov/DL_SelectFields.aspx?gnoyr_VQ={}&QO_fu146_anzr=Nv4%20Pn44vr45"
COMMON = "FREIGHT MAIL UNIQUE_CARRIER ORIGIN ORIGIN_COUNTRY DEST DEST_COUNTRY YEAR MONTH CLASS".split()
TABLES = {"market": ("FJD", COMMON), "segment": ("FJE", COMMON + ["PAYLOAD", "AIRCRAFT_CONFIG"])}
FIRST_YEAR = 2004


def fetch_year(table, year, out, tries=8):
    code, fields = TABLES[table]
    url = URL.format(code)
    for attempt in range(tries):
        try:
            session = requests.Session()
            page = session.get(url, timeout=60).text
            form = {k: html.unescape(re.search(rf'id="{k}" value="([^"]*)"', page).group(1))
                    for k in ("__VIEWSTATE", "__VIEWSTATEGENERATOR", "__EVENTVALIDATION")}
            form |= dict(cboGeography="All", cboYear=str(year), cboPeriod="All",
                         btnDownload="Download", chkDownloadZip="on")
            form |= {f: "on" for f in fields}
            reply = session.post(url, data=form, timeout=120)
            if reply.content[:2] == b"PK":
                out.write_bytes(reply.content)
                return
            problem = "site returned a page instead of a file"
        except (requests.RequestException, AttributeError) as err:
            problem = repr(err)
        time.sleep(5 * (attempt + 1))                       # The site turns some requests away when it is busy.
    raise RuntimeError(f"T-100 {table} {year}: {problem}")


def refresh(job):
    folder, table, year = job
    out = folder / f"{table}-{year}.zip"
    this_year = dt.date.today().year
    # Finished years are cached. The last two are refreshed because DOT revises them.
    if out.exists() and year < this_year - 1:
        return
    try:
        fetch_year(table, year, out)
        print("fetched", out.name)
    except RuntimeError as err:
        # Early in the year, the new year's file does not exist yet.
        if not out.exists() and year != this_year:
            raise
        print("kept previous copy:", err, file=sys.stderr)


def main(folder="work/raw"):
    folder = pathlib.Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    jobs = [(folder, t, y) for t in TABLES for y in range(FIRST_YEAR, dt.date.today().year + 1)]
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(refresh, jobs))


if __name__ == "__main__":
    main(*sys.argv[1:])
