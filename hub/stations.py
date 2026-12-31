"""The airports the central database listens to: where US export air cargo leaves and lands, by world region.

Tonnes a day come from the newest month of official route data. Writes data/stations.csv.
    python hub/stations.py
"""
import csv
import json
import pathlib

import airportsdata

OUT = pathlib.Path("data/stations.csv")
OVERSEAS, HOME = 150, 40           # The busiest airports on each side. They hold nearly all of the cargo.
REGIONS = {"Europe": "Europe", "Africa": "Africa", "Asia": "Asia", "Australia": "Pacific", "Pacific": "Pacific", "Indian": "Africa", "Atlantic": "Europe", "America": "Americas"}
GULF = "AE BH IL IQ IR JO KW LB OM PS QA SA SY TR YE".split()


def region(country, tz):
    if country == "US":
        return "United States"
    return "Middle East" if country in GULF else REGIONS[tz.split("/")[0]]


def build(routes="site/data/routes"):
    routes = pathlib.Path(routes)
    index = json.loads((routes / "index.json").read_text())
    known, tonnes, countries = airportsdata.load("IATA"), {}, {}
    for origin, dest, country, _, history in index["routes"]:
        for code, place in ((origin, "US"), (dest, country)):
            tonnes[code] = tonnes.get(code, 0) + history[-1] / 30
            countries[code] = place
    rows = []
    for home, most in ((True, HOME), (False, OVERSEAS)):
        codes = [c for c in tonnes if (countries[c] == "US") == home and known[c]["icao"] and tonnes[c] > 0]
        for c in sorted(codes, key=lambda c: -tonnes[c])[:most]:
            lat, lon, city, _ = index["places"][c]
            rows.append(dict(code=c, icao=known[c]["icao"], city=city, country=countries[c], region=region(countries[c], known[c]["tz"]),
                             lat=lat, lon=lon, tz=known[c]["tz"], tonnes_day=round(tonnes[c], 1)))
    return rows, sum(r["tonnes_day"] for r in rows if r["country"] != "US") / sum(v for c, v in tonnes.items() if countries[c] != "US")


def main():
    rows, share = build()
    with OUT.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, rows[0])
        w.writeheader()
        w.writerows(rows)
    print(len(rows), "airports,", f"{share:.1%} of overseas cargo")


if __name__ == "__main__":
    main()
