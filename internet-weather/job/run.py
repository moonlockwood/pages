"""The internet weather's scheduled job: one run.

    python run.py OUT [--cache DIR]

OUT is the data branch: it holds the previous run's files and receives this
run's, the internet weather's under OUT/internet-weather/. Every source is
asked through the shared fetcher (jobs/fetcher.py), which refuses a source
until its cadence in sources.json has passed, and backs off after a failure.
A source that fails keeps its last good data with the time that data refers
to, and its file says it failed. --cache keeps the RIRs' daily files for reuse
between local runs.
"""

import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(HERE)), "jobs"))

import births  # noqa: E402
import countries  # noqa: E402
import outages  # noqa: E402
import tides  # noqa: E402
import routing  # noqa: E402
from fetcher import Fetcher, NotDue, iso, read_json, write_json  # noqa: E402

PAGE = "internet-weather"

# Each file, and the line in sources.json of the source it is made from.
SOURCES = {
    "countries": {"id": "rir-delegated", "about": countries.ABOUT},
    "routing": {"id": "ris-dumps", "about": routing.ABOUT},
    "outages": {"id": "ioda", "about": outages.ABOUT},
    "tides": {"id": "ixp-traffic", "about": tides.ABOUT},
    "births": {"id": "ct-logs", "about": births.ABOUT},
}

ENVELOPE = ("source", "about", "ok", "error", "attemptedAt", "fetchedAt", "refersTo")
META = ("ok", "error", "attemptedAt", "fetchedAt", "refersTo", "failures", "nextAttemptAfter")


def run(out, fetcher, cache=None):
    """One run into out, the page's own folder on the data branch."""
    now = fetcher.now
    meta = read_json(os.path.join(out, "meta.json")) or {"sources": {}}
    for name, config in SOURCES.items():
        path = os.path.join(out, name + ".json")
        previous = read_json(path)
        refers_to = meta["sources"].get(name, {}).get("refersTo")
        try:
            data = fetcher.visit(config["id"], lambda get: fetch_source(name, out, now, previous, get, cache))
        except NotDue:
            continue
        except Exception:  # any failure is reported in the source's own file
            body = {k: v for k, v in (previous or {}).items() if k not in ENVELOPE}
        else:
            refers_to = data["refersTo"]
            body = {k: v for k, v in data.items() if k != "refersTo"}
        state = {**fetcher.state[config["id"]], "refersTo": refers_to}
        meta["sources"][name] = {k: state[k] for k in META}
        envelope = {"source": fetcher.lines[config["id"]]["name"], "about": config["about"]}
        envelope.update({k: state[k] for k in ENVELOPE[2:]})
        write_json(path, {**envelope, **body}, compact=(name in ("countries", "outages")))
    meta["generatedAt"] = iso(now)
    write_json(os.path.join(out, "meta.json"), meta)
    return meta


def fetch_source(name, out, now, previous, fetch, cache):
    if name == "countries":
        return countries.update(cached(fetch, cache) if cache else fetch, os.path.join(out, "state", "registries"), now)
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
    meta = run(os.path.join(arguments[0], PAGE), Fetcher(arguments[0], int(time.time())), cache)
    for name, state in meta["sources"].items():
        print(name, "ok" if state["ok"] else "FAILED " + state["error"], "refers to", state["refersTo"])
