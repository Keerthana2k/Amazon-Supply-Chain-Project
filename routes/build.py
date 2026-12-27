"""What flew on each airport-to-airport route in each month, for the Routes view on the globe.

It reads the same two DOT T-100 tables as the forecast, with more columns: airline names, aircraft types and flights.
It is kept apart from pipeline/, so that a change here never makes the forecast train again.
Goods come from data/goods.csv: the value of US exports by air, by country and month, from the Census Bureau.
Writes site/data/routes/index.json, and one file a month that the page loads when it needs it.
"""
import json
import pathlib
import re
import shutil
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor

import airportsdata
import duckdb
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).parent.parent / "pipeline"))
import fetch_history  # noqa: E402

DETAIL, HISTORY = 24, 36         # Months with full details, and months of totals.
COMMON = "FREIGHT MAIL UNIQUE_CARRIER UNIQUE_CARRIER_NAME ORIGIN ORIGIN_COUNTRY DEST DEST_COUNTRY YEAR MONTH CLASS".split()
TABLES = {"market": ("FJD", COMMON), "segment": ("FJE", COMMON + "DEPARTURES_PERFORMED PAYLOAD DISTANCE AIR_TIME AIRCRAFT_TYPE AIRCRAFT_CONFIG".split())}
AIRLINES = {
    "FX": "FedEx", "5X": "UPS", "5Y": "Atlas Air", "UA": "United", "AA": "American", "DL": "Delta", "3S": "AeroLogic", "KAQ": "Kalitta Air", "M6": "Amerijet",
    "QT": "Avianca Cargo", "KE": "Korean Air", "CI": "China Airlines", "TK": "Turkish Airlines", "BR": "EVA Air", "CX": "Cathay Pacific", "LH": "Lufthansa",
    "CZ": "China Southern", "BA": "British Airways", "CK": "China Cargo Airlines", "CV": "Cargolux", "LA": "LATAM", "VS": "Virgin Atlantic", "CA": "Air China",
    "NH": "ANA", "AF": "Air France", "PO": "Polar Air Cargo", "L7": "LATAM Cargo Colombia", "OZ": "Asiana", "KJ": "AirZeta", "JL": "Japan Airlines",
    "SQ": "Singapore Airlines", "LX": "Swiss", "ABX": "ABX Air", "KL": "KLM", "W8": "Cargojet", "QR": "Qatar Airways", "M3": "LATAM Cargo Brasil", "QF": "Qantas",
    "LO": "LOT Polish", "X7": "Challenge Airlines", "NC": "Northern Air Cargo", "XL": "LATAM Ecuador", "JJ": "LATAM Brasil", "IB": "Iberia", "LY": "El Al", "EI": "Aer Lingus",
    "GCA": "GlobalX", "DHQ": "DHL Aero Expreso", "AI": "Air India", "TN": "Air Tahiti Nui", "ZG": "ZIPAIR", "HU": "Hainan Airlines", "RJ": "Royal Jordanian", "KQ": "Kenya Airways",
    "SN": "Brussels Airlines", "DE": "Condor", "MS": "EgyptAir", "E7": "Estafeta", "AV": "Avianca", "CM": "Copa", "U7": "USA Jet", "CC": "Air Atlanta Icelandic", "Y4": "Volaris",
    "TA": "Avianca El Salvador", "VB": "Viva", "NOS": "Neos", "N8": "National Airlines", "ADB": "Antonov Airlines", "KU": "Kuwait Airways", "AY": "Finnair", "TP": "TAP Air Portugal",
    "SK": "SAS", "AZ": "ITA Airways", "SV": "Saudia", "AD": "Azul", "7L": "Silk Way West", "C8": "Cargolux Italia", "MU": "China Eastern", "PR": "Philippine Airlines", "VN": "Vietnam Airlines",
    "FJ": "Fiji Airways", "GF": "Gulf Air", "JX": "STARLUX", "LP": "LATAM Peru", "8R": "Edelweiss", "JQ": "Jetstar", "RV": "Air Canada Rouge", "3U": "Sichuan Airlines", "N3": "Volaris El Salvador",
    "Q6": "Volaris Costa Rica", "2K": "Avianca Ecuador", "5D": "Aeromexico Connect", "HA": "Hawaiian"}
AIRCRAFT = {
    683: "Boeing 777F", 626: "Boeing 767-300", 821: "Boeing 747-8", 627: "Boeing 777-200", 819: "Boeing 747-400", 820: "Boeing 747-400F", 637: "Boeing 777-300ER", 889: "Boeing 787-9",
    696: "Airbus A330-200", 359: "Airbus A350-900", 887: "Boeing 787-8", 836: "Airbus A350-1000", 837: "Boeing 787-10", 687: "Airbus A330-300", 882: "Airbus A380", 740: "MD-11",
    339: "Airbus A330-900", 824: "Airbus A330-900", 622: "Boeing 757-200", 624: "Boeing 767-400", 691: "Airbus A300-600", 817: "Boeing 747-200/300", 871: "Airbus A340-300", 818: "Boeing 747 Combi",
    699: "Airbus A321neo", 721: "Airbus A321neo", 722: "Airbus A320neo", 838: "Boeing 737 MAX 8", 839: "Boeing 737 MAX 9", 874: "Airbus A340-600", 614: "Boeing 737-800", 625: "Boeing 767-200",
    110: "Small feeder aircraft", 442: "ATR 72", 619: "Boeing 737-300", 617: "Boeing 737-400", 612: "Boeing 737-700", 888: "Boeing 737-900", 430: "Convair 580", 880: "Antonov An-124",
    694: "Airbus A320", 698: "Airbus A319", 655: "MD-80", 416: "Cessna Caravan", 715: "Boeing 727-200", 489: "Shorts 360", 724: "Airbus A220-300", 723: "Airbus A220-100", 556: "Lockheed L-100"}
CITY = {"CVG": "Cincinnati", "RFD": "Rockford", "FRA": "Frankfurt", "HHN": "Frankfurt-Hahn", "LGG": "Liège", "GRU": "São Paulo", "BOG": "Bogotá", "DWC": "Dubai", "NLU": "Mexico City",
        "QRO": "Querétaro", "MDE": "Medellín", "ONT": "Ontario, California", "YVR": "Vancouver", "YYZ": "Toronto", "YUL": "Montreal", "YMX": "Montreal", "NGO": "Nagoya", "IST": "Istanbul",
        "PTY": "Panama City", "CUR": "Curaçao", "BSL": "Basel", "EZE": "Buenos Aires", "GSP": "Greenville", "TFU": "Chengdu", "SAP": "San Pedro Sula", "LFW": "Lomé", "DSS": "Dakar", "PBM": "Paramaribo",
        "BEG": "Belgrade", "VCE": "Venice", "NAP": "Naples", "SGN": "Ho Chi Minh City", "HAN": "Hanoi", "CEB": "Cebu", "DMM": "Dammam", "ANU": "Antigua", "AUA": "Aruba", "PLS": "Providenciales", "BLR": "Bengaluru"}
# Groups of goods, as Census codes to add and to take away. A narrower code is taken out of the wider one, so nothing counts twice.
GOODS = [("Computer chips", ["8542"], []), ("Computers and servers", ["8471"], []), ("Computer parts", ["8473"], []), ("Phones and network gear", ["8517"], []),
         ("Chip-making machines", ["8486"], []), ("Jet engines and turbines", ["8411"], []), ("Aircraft parts", ["8807"], []),
         ("Other machinery", ["84"], ["8471", "8473", "8486", "8411"]), ("Other electrical goods", ["85"], ["8517", "8542"]),
         ("Medical devices", ["9018"], []), ("Instruments and optics", ["90"], ["9018"]), ("Vaccines and blood products", ["3002"], []), ("Other medicines", ["30"], ["3002"]),
         ("Chemicals", ["29", "38"], []), ("Plastics", ["39"], []), ("Steel and iron parts", ["73"], []), ("Cars and parts", ["87"], []), ("Clothing", ["61", "62"], []),
         ("Toys and games", ["95"], []), ("Beauty products", ["33"], []), ("Fish and seafood", ["03"], []), ("Fruit and nuts", ["08"], []), ("Art and antiques", ["97"], []),
         ("Gold, jewelry and gems", ["71"], [])]


def download(folder, last):
    """The years needed, from the DOT site. Cached years are kept, except the last two, which DOT revises."""
    folder.mkdir(parents=True, exist_ok=True)
    fetch_history.TABLES = TABLES
    jobs = [(folder, t, y) for t in TABLES for y in range(last // 12 - 3, last // 12 + 1)]
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(fetch_history.refresh, jobs))


def load(folder):
    out = folder / "csv"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    for path in folder.glob("*.zip"):
        with zipfile.ZipFile(path) as z:
            biggest = max((i for i in z.infolist() if i.filename.lower().endswith(".csv")), key=lambda i: i.file_size)
            (out / f"{path.stem}.csv").write_bytes(z.read(biggest))
    db = duckdb.connect()
    for name in TABLES:
        db.execute(f"create table {name} as select * from read_csv('{out}/{name}-*.csv', union_by_name = true, nullstr = '')")
    return db


def month_text(i):
    return f"{i // 12}-{i % 12 + 1:02d}"


def month_number(text):
    return int(text[:4]) * 12 + int(text[5:7]) - 1


def tidy(name):
    """An airline's legal name without the legal part."""
    name = re.split(r"\s+d/?b/?a\s+|,|\(", name)[0]
    return re.sub(r"\s+(Inc|LLC|Ltd|Plc|S\.?A|S\.?P\.?A|N\.?V|Co|Corp|Corporation|Company|Limited|Oy|GmbH|International LLC)\.?$", "", name.strip(), flags=re.I).strip()


def goods(path, countries):
    """{month: {country: [thousand dollars for each group]}}"""
    table, out = pd.read_csv(path, keep_default_na=False), {}
    for row in table.to_dict("records"):
        if row["country"] in countries:
            values = [max(0, sum(row[c] for c in plus) - sum(row[c] for c in minus)) for _, plus, minus in GOODS]
            out.setdefault(row["month"], {})[row["country"]] = values
    return out


def build(db, goods_path="data/goods.csv"):
    last = month_number(db.execute("select max(strftime(make_date(YEAR, MONTH, 1), '%Y-%m')) from market").fetchone()[0])
    months, history = [month_text(last - i) for i in reversed(range(DETAIL))], [month_text(last - i) for i in reversed(range(HISTORY))]
    script = pathlib.Path(__file__).with_name("routes.sql").read_text()
    for part in script.split(";\n"):
        if part.strip():
            db.execute(part, {"months": DETAIL, "first": months[0]} if "$first" in part else None)
    known = airportsdata.load("IATA")
    routes = [r for r in db.execute("select origin, dest, country from routes").fetchall() if r[0] in known and r[1] in known]
    number = {r[:2]: i for i, r in enumerate(routes)}
    carried = db.execute("select origin, dest, month, airline, freight, mail from carried semi join routes using (origin, dest) order by freight + mail desc, airline").fetchall()
    flown = db.execute("select origin, dest, month, airline, aircraft, freighter, flights, tonnes, space, km, hours, timed from flown semi join routes using (origin, dest) "
                       "order by tonnes desc, airline, aircraft").fetchall()
    legal = dict(db.execute("select UNIQUE_CARRIER, max_by(UNIQUE_CARRIER_NAME, make_date(YEAR, MONTH, 1)) from market group by 1").fetchall())
    codes, types, total, km = [], [], {}, {}
    slot = lambda table, key: table.index(key) if key in table else (table.append(key), len(table) - 1)[1]
    detail = {m: {"air": {}, "goods": {}} for m in months}
    at = {m: i for i, m in enumerate(history)}
    for origin, dest, month, airline, freight, mail in carried:
        r = number.get((origin, dest))
        if r is None or month not in at:
            continue
        total.setdefault(r, [0.0] * HISTORY)[at[month]] += freight + mail
        if month in detail:
            x = detail[month]["air"].setdefault(r, [0.0, [], []])
            x[0] += mail
            x[1].append([slot(codes, airline), round(freight + mail, 1)])
    for origin, dest, month, airline, aircraft, freighter, flights, tonnes, space, length, hours, timed in flown:
        r = number.get((origin, dest))
        if r is None or month not in at:
            continue
        km[r] = round(length)
        if month in detail:
            x = detail[month]["air"].setdefault(r, [0.0, [], []])
            x[2].append([slot(codes, airline), slot(types, aircraft), int(freighter), round(flights), round(tonnes, 1), round(space, 1), round(hours / timed, 1) if timed and hours else 0])
    for m in months:
        for x in detail[m]["air"].values():
            x[0] = round(x[0], 1)
    values = goods(goods_path, {r[2] for r in routes})
    for m in months:                             # If the customs file is behind, use its latest month. The page names the month used.
        use = max((x for x in values if x <= m), default=min(values))
        detail[m] |= dict(goods=values[use], goods_from=use)
    used = {a for r in routes for a in r[:2]}
    index = dict(
        data_through=months[-1], months=months, history=history, goods=[g[0] for g in GOODS],
        airlines=[[c, AIRLINES.get(c) or tidy(legal.get(c) or c)] for c in codes], aircraft=[AIRCRAFT.get(k, "Other aircraft") for k in types],
        places={a: [round(known[a]["lat"], 2), round(known[a]["lon"], 2), CITY.get(a, known[a]["city"]), known[a]["name"]] for a in sorted(used)},
        routes=[[*r, km.get(i, 0), [round(v, 1) if v < 10 else round(v) for v in total.get(i, [0] * HISTORY)]] for i, r in enumerate(routes)])
    return index, detail


def main(out="site/data/routes", folder="work/raw/routes", model="site/data/model.json"):
    out, folder = pathlib.Path(out), pathlib.Path(folder)
    through = json.loads(pathlib.Path(model).read_text())["data_through"]
    now = out / "index.json"
    if now.exists() and json.loads(now.read_text())["data_through"] == through and "--force" not in sys.argv:
        print("routes already hold", through)
        return
    download(folder, month_number(through))
    index, detail = build(load(folder))
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.json"):
        old.unlink()
    save = lambda name, data: (out / f"{name}.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    save("index", index)
    for month, data in detail.items():
        save(month, data)
    print(len(index["routes"]), "routes,", index["months"][0], "to", index["data_through"])


if __name__ == "__main__":
    main()
