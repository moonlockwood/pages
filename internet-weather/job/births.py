"""births.json: how fast every reachable certificate transparency log is growing.

Each run reads the current log list (Google's, v3) and, for every log in it that is usable or
qualified, its size: an RFC 6962 log's signed tree head, or a tiled log's checkpoint. A log's rate
is its growth since the job's last reading over the time between them (the tree head's own time
for RFC 6962 logs, the reading's time for tiled ones). The total is the sum over the logs read both
times. Readings ask with the page's origin, and say whether the log lets a browser read it, so the
page knows which logs it may sample itself.

An entry is not a certificate: most certificates are logged as a precertificate and again as a
certificate, in two or more logs. The total is entries a second, and says so.
"""

import json
from concurrent.futures import ThreadPoolExecutor

from common import median_and_spread
from fetcher import from_iso, iso

LOG_LIST = "https://www.gstatic.com/ct/log_list/v3/log_list.json"
ORIGIN = "https://moonlockwood.github.io"
STATES = ("usable", "qualified")
DAYS = 7
MIN_DAYS = 3

ABOUT = (
    "Entries a second added to every usable or qualified certificate transparency log in Google's log "
    "list, from each log's growth between this job's readings. An entry is not a certificate: most "
    "certificates are logged twice (precertificate and certificate) in two or more logs. logs holds "
    "each log's size, the time it refers to, its rate, and cors: whether a browser on the page's origin "
    "may read it. baseline: 24 hours of the UTC day, each the median and spread of that hour's mean "
    "total over the last week, given once three days were counted."
)


def logs_in(listing):
    for operator in listing["operators"]:
        for log in operator.get("logs", []):
            if any(s in log.get("state", {}) for s in STATES):
                yield {"name": log["description"], "operator": operator["name"], "tiled": False, "url": log["url"]}
        for log in operator.get("tiled_logs", []):
            if any(s in log.get("state", {}) for s in STATES):
                yield {"name": log["description"], "operator": operator["name"], "tiled": True, "url": log["monitoring_url"]}


def reading(fetch, log, now):
    """(size, time it refers to, cors) for one log."""
    if log["tiled"]:
        body, headers = fetch(log["url"] + "checkpoint", headers={"Origin": ORIGIN}, with_headers=True, timeout=20)
        size, at = int(body.decode().splitlines()[1]), now
    else:
        body, headers = fetch(log["url"] + "ct/v1/get-sth", headers={"Origin": ORIGIN}, with_headers=True, timeout=20)
        sth = json.loads(body)
        size, at = sth["tree_size"], sth["timestamp"] / 1000
    allowed = headers.get("Access-Control-Allow-Origin")
    return size, at, allowed in ("*", ORIGIN)


def update(previous, now, fetch):
    before = (previous or {}).get("logs") or {}
    found = list(logs_in(json.loads(fetch(LOG_LIST))))

    def read(log):
        try:
            return log, reading(fetch, log, now), None
        except Exception as error:
            return log, None, f"{type(error).__name__}: {error}"[:160]

    with ThreadPoolExecutor(8) as pool:
        results = list(pool.map(read, found))
    logs, total, counted = {}, 0.0, 0
    for log, got, error in results:
        old = before.get(log["name"]) or {}
        if got is None:
            logs[log["name"]] = {**old, "error": error, "rate": None}
            continue
        size, at, cors = got
        rate = None
        if old.get("size") == size and old.get("at") == iso(int(at)) and old.get("rate") is not None:
            rate = old["rate"]  # its tree head has not moved since: its last measured rate stands
            total += rate
            counted += 1
        elif old.get("size") is not None and at > from_iso(old["at"]) and size >= old["size"]:
            rate = round((size - old["size"]) / (at - from_iso(old["at"])), 2)
            total += rate
            counted += 1
        logs[log["name"]] = {
            "operator": log["operator"], "url": log["url"], "tiled": log["tiled"],
            "size": size, "at": iso(int(at)), "rate": rate, "cors": cors, "error": None,
        }
    hours = dict((previous or {}).get("hours") or {})
    if counted:
        key = iso(now // 3600 * 3600)[:13]
        mean, n = hours.get(key, [0, 0])
        hours[key] = [round((mean * n + total) / (n + 1), 2), n + 1]
    hours = {k: v for k, v in hours.items() if k >= iso(now - DAYS * 86400)[:13]}
    return {
        "refersTo": iso(now),
        "total": round(total, 1) if counted else None,
        "logsCounted": counted,
        "logsListed": len(found),
        "baseline": baseline(hours, now),
        "hours": hours,
        "logs": logs,
    }


def baseline(hours, now):
    this_hour = iso(now // 3600 * 3600)[:13]
    slots = [[] for _ in range(24)]
    for key, (mean, _) in hours.items():
        if key < this_hour:
            slots[int(key[11:13])].append(mean)
    out = []
    for values in slots:
        expected, spread = median_and_spread(values)
        if len(values) < MIN_DAYS:
            expected = spread = None
        out.append({"expected": expected, "spread": spread and round(spread, 1), "days": len(values)})
    return out
