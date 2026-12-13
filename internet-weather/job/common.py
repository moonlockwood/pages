"""What every source of the job shares: the polite request, time, the file's envelope, statistics."""

import gzip
import json
import os
import statistics
import urllib.request
from datetime import datetime, timezone

USER_AGENT = (
    "internet-weather-job/1 (+https://github.com/moonlockwood/pages; "
    "a public, non-commercial ambient map of the internet)"
)


class NotFound(Exception):
    """The server answered 404: the thing is not there (yet)."""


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


def iso(t):
    """Seconds since the epoch as an ISO-8601 UTC string, or None."""
    if t is None:
        return None
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def from_iso(text):
    if text is None:
        return None
    return datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp()


def median_and_spread(values):
    """The median, and the spread as 1.4826 times the median absolute deviation
    (comparable to a standard deviation, untroubled by one wild value).
    Spread is None with fewer than two values; both are None with none."""
    values = [v for v in values if v is not None]
    if not values:
        return None, None
    middle = statistics.median(values)
    if len(values) < 2:
        return middle, None
    return middle, 1.4826 * statistics.median(abs(v - middle) for v in values)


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
