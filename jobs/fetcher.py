"""The one polite fetcher every page's job uses, and the helpers they share.

A page's job asks a polled source only through Fetcher.visit(id, work). The
source must have a line in sources.json, of kind 'polled'. A visit is refused
(NotDue, no request sent) until the line's cadence has passed since the last
visit began, and after a failure until its backoff has passed: the cadence
times 2, 4, 8... up to six hours. The fetcher's record of every source (when
it was last asked, whether that worked, failures, when it may next be asked)
is fetcher.json at the root of the data branch, so the refusal holds across
runs. Each visit is recorded before its first request, so a run that dies
mid-visit still counts as having asked. Every request names the project in
its User-Agent and asks for gzip.
"""

import gzip
import json
import os
import urllib.request
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REGISTRY = os.path.join(ROOT, "sources.json")
STATE = "fetcher.json"  # at the root of the data branch
MAX_BACKOFF = 6 * 3600

USER_AGENT = (
    "moonlockwood-pages/1 (+https://github.com/moonlockwood/pages; "
    "public, non-commercial pages of live data)"
)


class NotFound(Exception):
    """The server answered 404: the thing is not there (yet)."""


class NotDue(Exception):
    """The source's cadence or backoff has not passed: nothing was asked."""


def http_get(url, timeout=180, headers=None, with_headers=False):
    """One GET that names the project, asks for gzip, and returns the body's bytes
    (with the response's headers too, when asked)."""
    request = urllib.request.Request(
        url, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "gzip", **(headers or {})}
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read()
            if response.headers.get("Content-Encoding") == "gzip":
                body = gzip.decompress(body)
            return (body, response.headers) if with_headers else body
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise NotFound(url) from None
        raise


def registry(path=REGISTRY):
    with open(path, encoding="utf-8") as f:
        return {line["id"]: line for line in json.load(f)["sources"]}


class Fetcher:
    def __init__(self, out, now, transport=http_get, lines=None):
        """out is the data branch's folder; now is this run's time, seconds since the epoch."""
        self.path = os.path.join(out, STATE)
        self.now = now
        self.transport = transport
        self.lines = lines or registry()
        self.state = read_json(self.path) or {}

    def line(self, id):
        line = self.lines.get(id)
        if line is None:
            raise KeyError(f"{id} has no line in sources.json")
        if line["kind"] != "polled":
            raise ValueError(f"{id} is a {line['kind']}: each browser opens it, the job does not")
        return line

    def due(self, id):
        cadence = self.line(id)["cadence"]
        record = self.state.get(id, {})
        last = from_iso(record.get("attemptedAt"))
        if last is not None and self.now - last < cadence:
            return False
        wait = from_iso(record.get("nextAttemptAfter"))
        return wait is None or self.now >= wait

    def visit(self, id, work):
        """work(get) once for source id, if it is due; get(url, **options) is one polite request.
        Returns what work returns; raises NotDue, or whatever work raised after recording it."""
        cadence = self.line(id)["cadence"]
        if not self.due(id):
            print(f"{id}: not due, nothing asked")
            raise NotDue(id)
        before = self.state.get(id, {})
        self.state[id] = {**before, "attemptedAt": iso(self.now)}
        self.save()
        asked = []

        def get(url, **options):
            asked.append(url)
            return self.transport(url, **options)

        try:
            result = work(get)
        except Exception as error:
            failures = before.get("failures", 0) + 1
            self.state[id] = {
                "ok": False,
                "error": f"{type(error).__name__}: {error}"[:300],
                "attemptedAt": iso(self.now),
                "fetchedAt": before.get("fetchedAt"),
                "failures": failures,
                "nextAttemptAfter": iso(self.now + min(cadence * 2**failures, MAX_BACKOFF)),
            }
            self.save()
            print(f"{id}: {len(asked)} requests, failed: {self.state[id]['error']}")
            raise
        self.state[id] = {
            "ok": True,
            "error": None,
            "attemptedAt": iso(self.now),
            "fetchedAt": iso(self.now),
            "failures": 0,
            "nextAttemptAfter": None,
        }
        self.save()
        print(f"{id}: {len(asked)} requests, ok")
        return result

    def save(self):
        write_json(self.path, self.state)


def iso(t):
    """Seconds since the epoch as an ISO-8601 UTC string, or None."""
    if t is None:
        return None
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def from_iso(text):
    if text is None:
        return None
    return datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()


def read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return None


def write_json(path, value, compact=False):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path + ".tmp", "w", encoding="utf-8", newline="\n") as f:
        if compact:
            json.dump(value, f, separators=(",", ":"))
        else:
            json.dump(value, f, indent=1)
        f.write("\n")
    os.replace(path + ".tmp", path)
