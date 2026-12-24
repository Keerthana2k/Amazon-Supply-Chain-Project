"""Read live airport status and forecasts, and turn them into tonnes at risk on each lane."""
import datetime as dt
import json
import pathlib
import re
import xml.etree.ElementTree as ET

import requests

FAA = "https://nasstatus.faa.gov/api/airport-status-information"
TAF = "https://aviationweather.gov/api/data/taf"
ICAO = {"ANC": "PANC", "FAI": "PAFA", "HNL": "PHNL", "SJU": "TJSJ", "GUM": "PGUM"}  # Others are K + code.
AGENT = {"User-Agent": "commit-clock-demo"}
NOT_AIRLINES = re.compile(r"NON SKED|TRANSIENT|GA ACFT|VTOL|\bPPR\b")


def parse_faa(xml):
    """{airport: reason} for programs that touch scheduled flights."""
    root = ET.fromstring(xml)
    found = {}
    for kind in root.iter("Delay_type"):
        name = kind.findtext("Name", "")
        for node in kind.iter():
            airport = node.findtext("ARPT")
            if not airport:
                continue
            reason = node.findtext("Reason", "")
            if "Closure" in name:
                if NOT_AIRLINES.search(reason) or "DLY" in reason:
                    continue                      # Notices for private aircraft or nightly closures.
                text = "Airport closed"
            else:
                label = ("Ground stop" if "Stop" in name else
                         "Ground delay" if "Ground Delay" in name else
                         "Departure delays" if node.find("Arrival_Departure[@Type='Departure']") is not None else
                         "Arrival delays" if node.find("Arrival_Departure") is not None else "Delay")
                average = node.findtext("Avg")
                cause = reason.replace("WX:", "").replace("VOL:", "").lower()
                text = f"{label}: {cause}" + (f", {average} on average" if average else "")
            found.setdefault(airport, text)
    return found, root.findtext("Update_Time")


def taf_risk(taf, now, hours=24):
    """The first serious condition forecast in the next hours, or None."""
    for part in taf.get("fcsts", []):
        if part["timeTo"] <= now or part["timeFrom"] >= now + hours * 3600:
            continue
        weather = part.get("wxString") or ""
        gust = part.get("wgst") or 0
        try:
            visibility = float(str(part.get("visib") or 10).rstrip("+"))
        except ValueError:
            visibility = 10.0
        why = ("thunderstorms" if "TS" in weather else
               "freezing rain" if "FZ" in weather else
               "heavy snow" if "+SN" in weather else
               f"gusts to {gust} knots" if gust >= 35 else
               "very low visibility" if visibility < 0.5 else None)
        if why:
            return {"why": why, "from": int(max(part["timeFrom"], now))}
    return None


def build(gateways, get=requests.get, now=None):
    """gateways: {lane: {airport: tonnes per day}}. A failed feed is reported, never guessed."""
    now = (now or dt.datetime.now(dt.timezone.utc)).replace(microsecond=0)
    airports = sorted({a for g in gateways.values() for a in g})
    feeds, active, ahead = {}, {}, {}
    try:
        reply = get(FAA, headers=AGENT, timeout=30)
        reply.raise_for_status()
        active, updated = parse_faa(reply.text)
        feeds["faa"] = {"ok": True, "updated": updated}
    except Exception as err:
        feeds["faa"] = {"ok": False, "error": type(err).__name__}
    try:
        ids = ",".join(ICAO.get(a, "K" + a) for a in airports)
        reply = get(TAF, params={"ids": ids, "format": "json"}, headers=AGENT, timeout=30)
        reply.raise_for_status()
        rows = reply.json()
        names = {v: k for k, v in ICAO.items()}
        for taf in rows:
            airport = names.get(taf["icaoId"], taf["icaoId"][1:])
            risk = taf_risk(taf, now.timestamp())
            if risk:
                ahead[airport] = risk
        feeds["weather"] = {"ok": True, "airports": len(rows)}
    except Exception as err:
        feeds["weather"] = {"ok": False, "error": type(err).__name__}
    lanes = {}
    for lane, g in gateways.items():
        total = sum(g.values())
        a = sum(v for k, v in g.items() if k in active)
        f = sum(v for k, v in g.items() if k in ahead and k not in active)
        lanes[lane] = {"active": round(a, 1), "ahead": round(f, 1), "daily": round(total, 1)}
    return {"checked": now.isoformat(timespec="seconds"), "feeds": feeds, "lanes": lanes,
            "airports": {k: {"now": active.get(k), "ahead": ahead.get(k)} for k in airports if k in active or k in ahead}}


def main(data="site/data"):
    data = pathlib.Path(data)
    model = json.loads((data / "model.json").read_text())
    live = build({l["code"]: l["gateways"] for l in model["lanes"]})
    (data / "live.json").write_text(json.dumps(live, separators=(",", ":")))
    print(live["feeds"], list(live["airports"]))


if __name__ == "__main__":
    main()
