"""The solar system's scheduled job: one run.

    python run.py OUT

OUT is the data branch: it holds the previous run's files and receives this
run's, under OUT/solar-system/. Every source is asked through the shared
fetcher (jobs/fetcher.py), which refuses a source until its cadence in
sources.json has passed and backs off after a failure. A source that fails
keeps its last good data, and its file says it failed.

  sites.json      DSN Now's sites (lat/lon) and spacecraft names, daily.
  dsn.json        DSN Now's live state: each dish's pointing, signals, targets.
  positions.json  JPL Horizons: hourly states (km, km/s) of each body, from an
                  hour ago to a day ahead, heliocentric, ecliptic of J2000.
"""

import json
import math
import os
import sys
import xml.etree.ElementTree as ET
from urllib.parse import urlencode

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(HERE)), "jobs"))

from fetcher import Fetcher, NotDue, iso, read_json, write_json  # noqa: E402

PAGE = "solar-system"
SOURCES = {
    "sites": {"id": "dsn-config"},
    "dsn": {"id": "dsn-now"},
    "positions": {"id": "horizons"},
}
ENVELOPE = ("source", "ok", "error", "attemptedAt", "fetchedAt")

DSN_CONFIG = "https://eyes.nasa.gov/dsn/config.xml"
DSN_NOW = "https://eyes.nasa.gov/dsn/data/dsn.xml"
HORIZONS = "https://ssd.jpl.nasa.gov/api/horizons.api"

# Always placed: the planets, the Moon, the craft at L1, and both Voyagers (whose
# heliopause crossings the page draws from their orbits now).
BODIES = ["199", "299", "399", "301", "499", "599", "699", "799", "899", "-92", "-78", "-31", "-32"]
TDB_MINUS_UTC = 69.184  # 32.184 s (TT - TAI) + 37 leap seconds, unchanged since 2017
HOUR = 3600


def run(out, fetcher):
    """One run into out, the page's own folder on the data branch."""
    for name, config in SOURCES.items():
        path = os.path.join(out, name + ".json")
        previous = read_json(path) or {}
        try:
            body = fetcher.visit(config["id"], lambda get: FETCH[name](get, fetcher.now, out))
        except NotDue:
            continue
        except Exception:  # reported in the source's own file, with its last good data
            body = {k: v for k, v in previous.items() if k not in ENVELOPE}
        state = fetcher.state[config["id"]]
        envelope = {"source": fetcher.lines[config["id"]]["name"]}
        envelope.update({k: state[k] for k in ENVELOPE[1:]})
        write_json(path, {**envelope, **body}, compact=True)


def sites(get, now, out):
    root = ET.fromstring(get(DSN_CONFIG))
    return {
        "sites": [
            {
                "name": s.get("name"),
                "friendlyName": s.get("friendlyName"),
                "lat": float(s.get("latitude")),
                "lon": float(s.get("longitude")),
                "dishes": {d.get("name"): d.get("type") for d in s.iter("dish")},
            }
            for s in root.iter("site")
        ],
        "spacecraft": {c.get("name").lower(): c.get("friendlyName") for c in root.iter("spacecraft")},
    }


def dsn(get, now, out):
    root = ET.fromstring(get(DSN_NOW))
    stations, dishes, station = [], [], None
    for el in root:
        if el.tag == "station":
            station = el.get("name")
            stations.append({"name": station, "friendlyName": el.get("friendlyName"), "time": int(el.get("timeUTC"))})
        elif el.tag == "dish":
            dishes.append({
                "name": el.get("name"),
                "station": station,
                "az": number(el.get("azimuthAngle")),
                "el": number(el.get("elevationAngle")),
                "activity": el.get("activity"),
                "signals": [
                    {
                        "dir": "up" if s.tag == "upSignal" else "down",
                        "active": s.get("active") == "true",
                        "type": s.get("signalType"),
                        "rate": number(s.get("dataRate")),
                        "band": s.get("band"),
                        "power": number(s.get("power")),
                        "craft": s.get("spacecraft"),
                        "id": int(s.get("spacecraftID")),
                    }
                    for s in el if s.tag in ("upSignal", "downSignal")
                ],
                "targets": [
                    {
                        "name": t.get("name"),
                        "id": -int(t.get("id")),  # DSN's ids are NAIF ids negated
                        "upRange": number(t.get("uplegRange")),
                        "downRange": number(t.get("downlegRange")),
                        "rtlt": number(t.get("rtlt")),
                    }
                    for t in el.iter("target") if t.get("id") != "99"  # 99 is the DSN itself
                ],
            })
    return {"time": int(root.findtext("timestamp")), "stations": stations, "dishes": dishes}


def positions(get, now, out):
    """One request per body, one at a time. A body Horizons has no table for is
    named as absent; the visit fails only if no body could be placed."""
    tracked = (read_json(os.path.join(out, "dsn.json")) or {}).get("dishes", [])
    ids = BODIES + [str(t["id"]) for d in tracked for t in d["targets"]]
    ids = list(dict.fromkeys(ids))
    start = now - now % HOUR - HOUR
    bodies, absent = {}, {}
    for id in ids:
        try:
            bodies[id] = table(get(horizons_url(id, start)))
        except (ValueError, KeyError, TypeError) as error:
            absent[id] = str(error)[:200]
    if not bodies:
        raise ValueError(f"no body placed: {absent}")
    return {
        "frame": "heliocentric (Sun's centre), ecliptic and mean equinox of J2000; km and km/s; times UTC, seconds since 1970",
        "bodies": bodies,
        "absent": absent,
    }


def horizons_url(id, start):
    stamp = lambda t: iso(t).replace("T", " ")[:16]
    params = {
        "format": "json", "COMMAND": f"'{id}'", "OBJ_DATA": "'NO'", "MAKE_EPHEM": "'YES'",
        "EPHEM_TYPE": "'VECTORS'", "CENTER": "'500@10'", "REF_PLANE": "'ECLIPTIC'", "REF_SYSTEM": "'ICRF'",
        "VEC_TABLE": "'2'", "VEC_CORR": "'NONE'", "OUT_UNITS": "'KM-S'", "CSV_FORMAT": "'YES'",
        "START_TIME": f"'{stamp(start)}'", "STOP_TIME": f"'{stamp(start + 26 * HOUR)}'", "STEP_SIZE": "'1 h'",
    }
    return HORIZONS + "?" + urlencode(params)


def table(reply):
    text = json.loads(reply)["result"]
    if "$$SOE" not in text:
        raise ValueError(text.strip().splitlines()[-1] if text.strip() else "empty reply")
    name = next((line.split(":", 1)[1].split("{")[0].strip() for line in text.splitlines()
                 if line.startswith("Target body name:")), "")
    rows = []
    for line in text.split("$$SOE", 1)[1].split("$$EOE", 1)[0].strip().splitlines():
        cells = [c.strip() for c in line.split(",")]
        t = (float(cells[0]) - 2440587.5) * 86400 - TDB_MINUS_UTC
        x, y, z, vx, vy, vz = (float(c) for c in cells[2:8])
        rows.append([round(t, 3), round(x, 3), round(y, 3), round(z, 3), round(vx, 6), round(vy, 6), round(vz, 6)])
    if not rows:
        raise ValueError("no rows")
    return {"name": name, "states": rows}


def number(text):
    """A figure DSN Now gives, or None where it gives no finite number ("NaN" on 16 Dec 2026, "", "Infinity"): absent,
    never zero, and never NaN, which is not JSON."""
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


FETCH = {"sites": sites, "dsn": dsn, "positions": positions}


if __name__ == "__main__":
    import time

    root = sys.argv[1]
    run(os.path.join(root, PAGE), Fetcher(root, time.time()))
