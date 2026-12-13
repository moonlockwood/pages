"""The internet weather's scheduled job: one run.

    python run.py OUT [--cache DIR]

OUT holds the previous run's files (the data branch) and receives this run's.
Each source is fetched only when its own cadence is due, and after a failure
it backs off, doubling, up to six hours. A source that fails keeps its last
good data with the time that data refers to, and its file says it failed.
--cache keeps the RIRs' daily files for reuse between local runs.
"""

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import common  # noqa: E402
import births  # noqa: E402
import countries  # noqa: E402
import outages  # noqa: E402
import tides  # noqa: E402
import routing  # noqa: E402
from common import from_iso, iso, read_json, write_json  # noqa: E402

SLACK = 120  # the scheduler runs late or early by a minute or two
MAX_BACKOFF = 6 * 3600

SOURCES = {
    "countries": {
        "cadence": countries.CADENCE,
        "source": "AFRINIC, APNIC, ARIN, LACNIC and RIPE NCC delegated statistics",
        "about": countries.ABOUT,
    },
    "routing": {
        "cadence": 600,
        "source": "RIPE NCC RIPE RIS update dumps (data.ris.ripe.net)",
        "about": routing.ABOUT,
    },
    "outages": {
        "cadence": 1800,
        "source": "IODA, Georgia Tech (api.ioda.inetintel.cc.gatech.edu)",
        "about": outages.ABOUT,
    },
    "tides": {
        "cadence": 600,  # the exchanges publish every 5 minutes; the job runs every 10
        "source": "Netnod, INEX and LONAP public traffic statistics",
        "about": tides.ABOUT,
    },
    "births": {
        "cadence": 600,
        "source": "Certificate transparency logs in Google's log list (each log's operator)",
        "about": births.ABOUT,
    },
}


def run(out, now, fetch, cache=None):
    meta = read_json(os.path.join(out, "meta.json")) or {"sources": {}}
    for name, config in SOURCES.items():
        state = meta["sources"].get(name, {})
        if not due(state, config["cadence"], now):
            continue
        path = os.path.join(out, name + ".json")
        previous = read_json(path)
        try:
            data = fetch_source(name, out, now, previous, fetch, cache)
        except Exception as error:  # any failure is reported in the source's own file
            failures = state.get("failures", 0) + 1
            state = {
                **state,
                "ok": False,
                "error": f"{type(error).__name__}: {error}"[:300],
                "attemptedAt": iso(now),
                "failures": failures,
                "nextAttemptAfter": iso(now + min(config["cadence"] * 2 ** failures, MAX_BACKOFF)),
            }
            body = {k: v for k, v in (previous or {}).items() if k not in envelope_keys}
        else:
            state = {
                "ok": True,
                "error": None,
                "attemptedAt": iso(now),
                "fetchedAt": iso(now),
                "refersTo": data["refersTo"],
                "failures": 0,
                "nextAttemptAfter": None,
            }
            body = {k: v for k, v in data.items() if k != "refersTo"}
        state.setdefault("fetchedAt", None)
        state.setdefault("refersTo", None)
        meta["sources"][name] = state
        write_json(path, {**envelope(name, config, state), **body}, compact=(name == "countries"))
    meta["generatedAt"] = iso(now)
    write_json(os.path.join(out, "meta.json"), meta)
    return meta


envelope_keys = ("source", "about", "ok", "error", "attemptedAt", "fetchedAt", "refersTo")


def envelope(name, config, state):
    """What every file starts with: whose data, whether this attempt worked, and the time the data refers to."""
    return {
        "source": config["source"],
        "about": config["about"],
        "ok": state["ok"],
        "error": state["error"],
        "attemptedAt": state["attemptedAt"],
        "fetchedAt": state["fetchedAt"],
        "refersTo": state["refersTo"],
    }


def due(state, cadence, now):
    last = from_iso(state.get("attemptedAt"))
    if last is not None and now - last < cadence - SLACK:
        return False
    wait = from_iso(state.get("nextAttemptAfter"))
    return wait is None or now >= wait - SLACK


def fetch_source(name, out, now, previous, fetch, cache):
    if name == "countries":
        return countries.update(cached(fetch, cache) if cache else fetch)
    if name == "outages":
        return outages.update(now, fetch)
    if name == "tides":
        return tides.update(previous, now, fetch)
    if name == "births":
        return births.update(previous, now, fetch)
    hours_path = os.path.join(out, "state", "routing-hours.json")
    data, hours = routing.update(previous, read_json(hours_path), now, fetch)
    write_json(hours_path, hours, compact=True)
    return data


def cached(fetch, folder):
    def get(url):
        path = os.path.join(folder, url.rsplit("/", 1)[1])
        if not os.path.exists(path):
            body = fetch(url)
            os.makedirs(folder, exist_ok=True)
            with open(path, "wb") as f:
                f.write(body)
        with open(path, "rb") as f:
            return f.read()

    return get


if __name__ == "__main__":
    arguments = sys.argv[1:]
    cache = None
    if "--cache" in arguments:
        i = arguments.index("--cache")
        cache = arguments[i + 1]
        del arguments[i : i + 2]
    meta = run(arguments[0], int(time.time()), common.http_get, cache)
    for name, state in meta["sources"].items():
        print(name, "ok" if state["ok"] else "FAILED " + state["error"], "refers to", state["refersTo"])
