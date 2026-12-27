import json
import pathlib
import shutil
import subprocess
import sys

import duckdb
import pandas as pd
import pytest

ROOT = pathlib.Path(__file__).parents[1]
sys.path.insert(0, str(ROOT / "routes"))
import build as b


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
@pytest.mark.parametrize("name", ["ship", "search"])
def test_page_scripts(name):
    run = subprocess.run(["node", str(ROOT / "tests" / f"{name}.mjs")], capture_output=True, text=True)
    assert run.returncode == 0, run.stderr


def test_months_and_goods():
    assert b.month_text(b.month_number("2026-01") - 1) == "2025-12"
    codes = [c for _, plus, _ in b.GOODS for c in plus]
    assert len(codes) == len(set(codes))
    head = pd.read_csv(ROOT / "data/goods.csv", nrows=1).columns
    assert all(c in head for _, plus, minus in b.GOODS for c in plus + minus)


def test_build_adds_up(tmp_path):
    """Cargo loaded on a route comes from the market table, and flights come from the segment table."""
    db = duckdb.connect()
    base = dict(UNIQUE_CARRIER="FX", UNIQUE_CARRIER_NAME="Federal Express Corporation", ORIGIN="MEM", ORIGIN_COUNTRY="US", DEST="NRT", DEST_COUNTRY="JP", CLASS="G")
    rows = [dict(base, YEAR=2024 + (m + 9) // 12, MONTH=(m + 9) % 12 + 1, FREIGHT=22046.2 * 20, MAIL=2204.62) for m in range(24)]
    market = pd.DataFrame(rows)
    segment = market.assign(DEPARTURES_PERFORMED=10, PAYLOAD=22046.2 * 40, DISTANCE=6582, AIR_TIME=6000, AIRCRAFT_TYPE=683, AIRCRAFT_CONFIG=2)
    db.register("m", market); db.register("s", segment)
    db.execute("create table market as select * from m"); db.execute("create table segment as select * from s")
    goods = tmp_path / "goods.csv"
    codes = sorted({c for _, plus, minus in b.GOODS for c in plus + minus})
    pd.DataFrame([dict(month="2026-09", country="JP", **{c: 100 if c == "84" else 10 for c in codes})]).to_csv(goods, index=False)
    index, detail = b.build(db, goods)
    assert index["data_through"] == "2026-09" and index["routes"][0][:3] == ["MEM", "NRT", "JP"]
    mail, airlines, flights = detail["2026-09"]["air"][0]
    assert mail == 1 and airlines == [[0, 201]] and flights == [[0, 0, 1, 10, 201, 400, 10]]
    assert index["airlines"][0] == ["FX", "FedEx"] and index["aircraft"] == ["Boeing 777F"]
    assert detail["2026-09"]["goods_from"] == "2026-09"
    assert detail["2026-09"]["goods"]["JP"][index["goods"].index("Other machinery")] == 60


def test_saved_files_agree():
    folder = ROOT / "site/data/routes"
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    last = json.loads((folder / f"{index['data_through']}.json").read_text(encoding="utf-8"))
    assert all((folder / f"{m}.json").exists() for m in index["months"])
    for i, (_, _, _, _, totals) in enumerate(index["routes"]):
        carried = sum(t for _, t in last["air"].get(str(i), [0, [], []])[1])
        assert abs(carried - totals[-1]) <= 1.5
