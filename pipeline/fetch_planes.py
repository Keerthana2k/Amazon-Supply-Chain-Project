"""Where all-cargo airlines' large aircraft are right now, from adsb.lol (open data, ODbL 1.0).

Positions are what volunteers' receivers heard. Aircraft over open ocean are often missing.
"""
import datetime as dt
import json
import pathlib

import requests

URL = "https://api.adsb.lol/v2/type/"
TYPES = {"B77L": "Boeing 777", "B748": "Boeing 747-8", "B744": "Boeing 747-400", "MD11": "MD-11",
         "B763": "Boeing 767", "A306": "Airbus A300"}
# Airlines that carry only cargo. Passenger airlines fly some of the same aircraft types, so they are left out.
AIRLINES = {"FDX": "FedEx", "UPS": "UPS", "GTI": "Atlas Air", "CKS": "Kalitta Air", "PAC": "Polar Air Cargo",
            "ABX": "ABX Air", "ATN": "Air Transport International", "CJT": "Cargojet", "BOX": "AeroLogic",
            "GEC": "Lufthansa Cargo", "CLX": "Cargolux", "NCR": "National Airlines", "BCS": "DHL (EAT Leipzig)",
            "DHK": "DHL Air UK", "DHX": "DHL International", "CAO": "Air China Cargo", "AZG": "Silk Way West",
            "NCA": "Nippon Cargo", "CSS": "SF Airlines", "TAY": "ASL Airlines Belgium", "TMN": "Tasman Cargo"}
AGENT = {"User-Agent": "commit-clock-demo"}


def keep(reply):
    """Airborne aircraft of all-cargo airlines, as small records with the time each position was heard."""
    rows = []
    for a in reply.get("ac") or []:
        call = (a.get("flight") or "").strip()
        if (call[:3] not in AIRLINES or a.get("t") not in TYPES or "lat" not in a or "gs" not in a or "track" not in a
                or a.get("alt_baro") in (None, "ground") or a.get("seen_pos", 999) > 120):
            continue
        rows.append(dict(call=call, airline=AIRLINES[call[:3]], type=TYPES[a["t"]], lat=round(a["lat"], 3),
                         lon=round(a["lon"], 3), feet=a["alt_baro"], knots=round(a["gs"]), track=round(a["track"]),
                         heard=round(reply["now"] / 1000 - a.get("seen_pos", 0))))
    return rows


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
    out = build()
    if out["ok"]:                       # A failed feed leaves the last good file, whose age the page shows.
        (pathlib.Path(data) / "planes.json").write_text(json.dumps(out, separators=(",", ":")))
    print(len(out["planes"]), "aircraft", out["failed"])


if __name__ == "__main__":
    main()
