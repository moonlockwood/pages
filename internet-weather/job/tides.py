"""tides.json: traffic through the internet exchanges that publish it, each against its own daily curve.

Every run reads each exchange's last day at its 5-minute resolution and keeps the newest point.
Once a day it reads the exchange's last week and makes its daily curve: for each half hour of
the UTC day, the median and spread over the earlier days of that half hour's mean.

Read: Netnod (Stockholm), INEX (Dublin), LONAP (London). DE-CIX (Frankfurt) answers this job's
named request with 403, so it is left out; AMS-IX publishes only drawn graphs.
"""

import json
import statistics

from common import median_and_spread
from fetcher import from_iso, iso

NETNOD = "https://ixstats.netnod.se/api/traffic_stats?time_period="
EXCHANGES = {
    "netnod": {"name": "Netnod", "city": "Stockholm", "lon": 18.07, "lat": 59.33,
               "now": NETNOD + "daily", "week": NETNOD + "weekly"},
    "inex": {"name": "INEX", "city": "Dublin", "lon": -6.26, "lat": 53.35,
             "now": "https://www.inex.ie/ixp/grapher/ixp?id=1&type=log&period=day",
             "week": "https://www.inex.ie/ixp/grapher/ixp?id=1&type=log&period=week"},
    "lonap": {"name": "LONAP", "city": "London", "lon": -0.13, "lat": 51.51,
              "now": "https://portal.lonap.net/grapher/ixp?id=1&type=log&period=day",
              "week": "https://portal.lonap.net/grapher/ixp?id=1&type=log&period=week"},
}
SLOT = 1800
CURVE_EVERY = 86400
MIN_DAYS = 3

ABOUT = (
    "Traffic through internet exchanges that publish it: bits a second into the exchange's peering "
    "fabric (Netnod's bits_in; IXP Manager's average in for INEX and LONAP), the newest 5-minute "
    "point and its time. curve is the exchange's own daily curve: 48 half hours of the UTC day, each "
    "the median and spread over the last week's earlier days, given once three days agree; expected "
    "and ratio place the newest point on it. DE-CIX refuses this job's named request (403) and is left "
    "out; AMS-IX publishes only drawn graphs."
)


def points(body):
    """[(time, bits a second)] from either publisher's format."""
    data = json.loads(body)
    if isinstance(data, dict):  # Netnod
        return [(p["time"], p["value"]) for p in data["bits_in"] if p.get("value") is not None]
    return [(row[0], row[1]) for row in data if row[1] is not None]  # IXP Manager: [t, in, out, max in, max out]


def daily_curve(series, now):
    """48 half-hour slots of {expected, spread, days} from the days before today."""
    today = now // 86400 * 86400
    means = {}
    for t, v in series:
        if t < today:
            means.setdefault((t // 86400, t % 86400 // SLOT), []).append(v)
    slots = [[] for _ in range(86400 // SLOT)]
    for (_, slot), values in means.items():
        slots[slot].append(statistics.fmean(values))
    curve = []
    for values in slots:
        expected, spread = median_and_spread(values)
        if len(values) < MIN_DAYS:
            expected = spread = None
        curve.append({"expected": expected and round(expected), "spread": spread and round(spread), "days": len(values)})
    return curve


def update(previous, now, fetch):
    before = (previous or {}).get("exchanges") or {}
    exchanges, errors = {}, []
    for key, x in EXCHANGES.items():
        old = before.get(key) or {}
        try:
            t, value = max(points(fetch(x["now"])))
            curve, made = old.get("curve"), from_iso(old.get("curveMadeAt"))
            if not curve or made is None or now - made >= CURVE_EVERY:
                curve, made = daily_curve(points(fetch(x["week"])), now), now
        except Exception as error:  # one exchange failing keeps its last data, which says so
            errors.append(f"{x['name']}: {type(error).__name__}: {error}"[:200])
            if old:
                exchanges[key] = {**old, "error": errors[-1]}
            continue
        slot = curve[int(t % 86400 // SLOT)]
        expected = slot["expected"]
        exchanges[key] = {
            **{k: x[k] for k in ("name", "city", "lon", "lat")},
            "bitsPerSecond": round(value),
            "at": iso(t),
            "expected": expected,
            "spread": slot["spread"],
            "ratio": round(value / expected, 3) if expected else None,
            "error": None,
            "curveMadeAt": iso(made),
            "curve": curve,
        }
    if not exchanges:
        raise RuntimeError("; ".join(errors))
    return {
        "refersTo": min(e["at"] for e in exchanges.values()),
        "exchanges": exchanges,
    }
