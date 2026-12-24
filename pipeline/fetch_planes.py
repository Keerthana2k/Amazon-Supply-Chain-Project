"""Where all-cargo airlines' large aircraft are right now, from adsb.lol (open data, ODbL 1.0).

Positions are what volunteers' receivers heard. Aircraft over open ocean are often missing.
It also remembers when each airline was last seen landing at or leaving a US airport. The page uses that to spot airlines
that still fly here but are missing from the official cargo data.
"""
import datetime as dt
import json
import math
import pathlib

import requests

from airlines import CARGO

URL = "https://api.adsb.lol/v2/type/"
TYPES = {"B77L": "Boeing 777", "B748": "Boeing 747-8", "B744": "Boeing 747-400", "MD11": "MD-11",
         "B763": "Boeing 767", "A306": "Airbus A300"}
NEAR_KM, LOW_FEET = 40, 12000     # Close and low enough to be landing at or leaving an airport.
AGENT = {"User-Agent": "commit-clock-demo"}


def keep(reply):
    """Airborne aircraft of all-cargo airlines, as small records with the time each position was heard."""
    rows = []
    for a in reply.get("ac") or []:
        call = (a.get("flight") or "").strip()
        if (call[:3] not in CARGO or a.get("t") not in TYPES or "lat" not in a or "gs" not in a or "track" not in a
                or a.get("alt_baro") in (None, "ground") or a.get("seen_pos", 999) > 120):
            continue
        rows.append(dict(call=call, airline=CARGO[call[:3]][0], type=TYPES[a["t"]], lat=round(a["lat"], 3),
                         lon=round(a["lon"], 3), feet=a["alt_baro"], knots=round(a["gs"]), track=round(a["track"]),
                         heard=round(reply["now"] / 1000 - a.get("seen_pos", 0))))
    return rows


def distance(a, b):
    """Kilometres between two (latitude, longitude) points."""
    (la, lo), (lb, lp) = (map(math.radians, p) for p in (a, b))
    return 12742 * math.asin(math.sqrt(math.sin((lb - la) / 2) ** 2 + math.cos(la) * math.cos(lb) * math.sin((lp - lo) / 2) ** 2))


def sightings(planes, airports, seen):
    """Latest time each airline was low and close to a US airport, added to what earlier runs saw."""
    seen = dict(seen)
    for p in planes:
        if p["feet"] > LOW_FEET or not airports:
            continue
        code = min(airports, key=lambda a: distance((p["lat"], p["lon"]), airports[a]))
        prefix = p["call"][:3]
        if distance((p["lat"], p["lon"]), airports[code]) <= NEAR_KM and p["heard"] >= seen.get(prefix, {"heard": 0})["heard"]:
            seen[prefix] = dict(call=p["call"], airport=code, heard=p["heard"])
    return seen


def build(get=requests.get, now=None):
    now = (now or dt.datetime.now(dt.timezone.utc)).replace(microsecond=0)
    rows, failed = {}, []
    for kind in TYPES:
        try:
            reply = get(URL + kind, headers=AGENT, timeout=30)
            reply.raise_for_status()
            rows |= {r["call"]: r for r in keep(reply.json())}
        except Exception as err:
            failed.append(f"{kind}: {type(err).__name__}")
    return {"checked": now.isoformat(timespec="seconds"), "ok": bool(rows), "failed": failed,
            "planes": sorted(rows.values(), key=lambda r: r["call"])}


def main(data="site/data"):
    data, out = pathlib.Path(data), build()
    path = data / "planes.json"
    if out["ok"]:                       # A failed feed leaves the last good file, whose age the page shows.
        model = json.loads((data / "model.json").read_text())
        used = {a for lane in model["lanes"] for a in (*lane["gateways"], *lane["spare"])}
        airports = {a: model["places"][a]["at"] for a in used if a in model["places"]}
        before = json.loads(path.read_text()).get("seen", {}) if path.exists() else {}
        out["seen"] = sightings(out["planes"], airports, before)
        path.write_text(json.dumps(out, separators=(",", ":")))
    print(len(out["planes"]), "aircraft", out["failed"])


if __name__ == "__main__":
    main()
