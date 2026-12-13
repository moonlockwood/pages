"""The weather above the weather's scheduled job: one run.

    python run.py OUT

OUT is the data branch: it holds the previous run's files and receives this
run's, under OUT/weather-above/. Open-Meteo is asked only through the shared
fetcher (jobs/fetcher.py), at most once an hour. Each visit first asks which
GFS run Open-Meteo serves (one small file). Only when that run is newer than
the one held does it ask for the grid: every point of the page's grid, in six
requests sent one after another, PACE seconds apart, so no minute holds more
than two (about 400 of the 600 calls a minute Open-Meteo allows; each location
is a call). So the grid is fetched once per GFS run, about every six hours, for
every viewer. A visit that fails keeps the last
good grid, and the file says it failed.

  winds.json  wind at five pressure levels on the page's grid, hourly from 3 h
              before the fetch's hour to 23 h after, in the form js/data.js reads:
              int16 tenths of m/s (u and v), little-endian, base64; -32768 is
              no data.
"""

import base64
import json
import math
import os
import re
import struct
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE_DIR = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(os.path.dirname(PAGE_DIR), "jobs"))

from fetcher import Fetcher, NotDue, iso, read_json, write_json  # noqa: E402

PAGE = "weather-above"
SOURCES = {"winds": {"id": "open-meteo"}}
ENVELOPE = ("ok", "error", "attemptedAt", "fetchedAt")

FORECAST = "https://api.open-meteo.com/v1/forecast"
META = "https://api.open-meteo.com/data/ncep_gfs025/static/meta.json"
MAX_POINTS = 230  # keeps each address under about 4,000 characters
PACE = 35  # seconds between grid requests: at most two requests (392 calls) a minute
PARAMS = "wind_speed_unit=ms&timeformat=unixtime&timezone=GMT&models=gfs_global&cell_selection=nearest"
HOUR = 3600
NAN16 = -32768


def grid():
    """The page's grid and levels, read from js/data.js, so the two never differ.
    Returns (levels, points, sig): points are (lat, lon) in cell order."""
    with open(os.path.join(PAGE_DIR, "js", "data.js"), encoding="utf-8") as f:
        text = f.read()
    levels = [token.strip() for token in re.search(r"export const LEVELS = \[([^\]]*)\]", text)[1].split(",")]
    spec = re.findall(r"\[(-?[\d.]+), ([\d.]+), (\d)\]", re.search(r"export const ROW_SPEC = \[(.*?)\n\];", text, re.S)[1])
    points = []
    for lat, dlon, _ in spec:
        n = round(360 / float(dlon))
        points += [(float(lat), round(-180 + j * float(dlon), 2)) for j in range(n)]
    sig = "|".join(":".join(row) for row in spec) + "#" + ",".join(levels)
    return [int(level) for level in levels], points, sig


def run(out, fetcher):
    """One run into out, the page's own folder on the data branch."""
    path = os.path.join(out, "winds.json")
    previous = read_json(path) or {}
    try:
        winds = fetcher.visit(SOURCES["winds"]["id"], lambda get: fetch(get, fetcher.now, previous.get("winds")))
    except NotDue:
        return
    except Exception:  # reported in the file, which keeps the last good grid
        winds = previous.get("winds")
    line = fetcher.lines[SOURCES["winds"]["id"]]
    state = fetcher.state[line["id"]]
    write_json(path, {"source": line["name"], **{k: state[k] for k in ENVELOPE}, "winds": winds}, compact=True)


def fetch(get, now, held):
    """The grid of the GFS run Open-Meteo serves now, or the held grid if it is of that run."""
    init = json.loads(get(META)).get("last_run_initialisation_time")
    if not isinstance(init, (int, float)):
        raise ValueError("Open-Meteo did not say which GFS run it serves")
    if held and held.get("runInit") == init * 1000:
        return held
    levels, points, sig = grid()
    names = [f"wind_{kind}_{level}hPa" for level in levels for kind in ("speed", "direction")]
    # One window for every request, fixed at the start: 3 h before this hour to 23 h after.
    first = now - now % HOUR - 3 * HOUR
    window = f"start_hour={stamp(first)}&end_hour={stamp(first + 26 * HOUR)}"
    parts = math.ceil(len(points) / MAX_POINTS)
    size = math.ceil(len(points) / parts)
    times, u, v = None, None, None
    for start in range(0, len(points), size):
        if start:
            time.sleep(PACE)
        chunk = points[start:start + size]
        address = (
            f"{FORECAST}?latitude={','.join(f'{lat:g}' for lat, _ in chunk)}"
            f"&longitude={','.join(f'{lon:g}' for _, lon in chunk)}&hourly={','.join(names)}&{PARAMS}&{window}"
        )
        body = json.loads(get(address))
        locations = body if isinstance(body, list) else [body]
        if len(locations) != len(chunk):
            raise ValueError(f"asked for {len(chunk)} points, answered {len(locations)}")
        for k, location in enumerate(locations):
            hourly = location["hourly"]
            if times is None:
                times = hourly["time"]
                u = {level: [math.nan] * (len(times) * len(points)) for level in levels}
                v = {level: [math.nan] * (len(times) * len(points)) for level in levels}
            if hourly["time"] != times:
                raise ValueError("the hours differ between requests")
            cell = start + k
            for level in levels:
                if location["hourly_units"][f"wind_speed_{level}hPa"] != "m/s":
                    raise ValueError("wind speed not in m/s")
                for t, (s, d) in enumerate(zip(hourly[f"wind_speed_{level}hPa"], hourly[f"wind_direction_{level}hPa"])):
                    if s is None or d is None:
                        continue  # no data stays no data, never calm
                    u[level][t * len(points) + cell] = -s * math.sin(math.radians(d))
                    v[level][t * len(points) + cell] = -s * math.cos(math.radians(d))
    return {
        "ver": 3,
        "sig": sig,
        "levels": levels,
        "times": times,
        "model": "gfs_global",
        "modelLabel": "NOAA GFS (models=gfs_global)",
        "variant": "gfs",
        "runInit": init * 1000,
        "fetchedAt": round(now * 1000),
        "requests": parts,
        "fetched": base64.b64encode(bytes([1] * len(points))).decode(),
        "u": {str(level): pack(u[level]) for level in levels},
        "v": {str(level): pack(v[level]) for level in levels},
    }


def stamp(t):
    return iso(t)[:16]


def pack(values):
    """Floats as int16 tenths, little-endian, base64; NaN is -32768."""
    ints = [NAN16 if x != x else max(-32767, min(32767, round(x * 10))) for x in values]
    return base64.b64encode(struct.pack(f"<{len(ints)}h", *ints)).decode()


if __name__ == "__main__":
    root = sys.argv[1]
    run(os.path.join(root, PAGE), Fetcher(root, time.time()))
