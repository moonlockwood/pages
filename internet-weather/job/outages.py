"""outages.json: IODA's signals per country, each against that country's own last 24 hours.

One call per signal (IODA's raw-signals call takes one datasource), each asking
for every country at once over the last 24 hours. The newest real point of each
series is "now"; the baseline is the median and spread of the series' earlier
points in the window. IODA's data lags 20 to 40 minutes, so every signal
carries the time it refers to. The same answer gives each signal's day: the
24 hours up to its newest point as 48 half-hour means, for the page's
sparklines. Nothing more is asked for it.
"""

import json
import urllib.parse

from common import median_and_spread
from fetcher import iso

API = "https://api.ioda.inetintel.cc.gatech.edu/v2/signals/raw/country/"
SIGNALS = {
    "bgp": "routed /24 networks seen in BGP",
    "ping-slash24": "/24 networks answering active probes",
    "merit-nt": "unique sources seen by the Merit network telescope (darknet)",
}
WINDOW = 86400
HALF_HOUR = 1800

# Every two-letter country code used in the RIRs' delegated files (EU, AP and ZZ left out).
COUNTRIES = (
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS "
    "BT BW BY BZ CA CD CF CG CH CI CK CL CM CN CO CR CU CV CW CY CZ DE DJ DK DM DO DZ EC EE EG ER ES "
    "ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HN HR HT HU ID "
    "IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT "
    "LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI "
    "NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG "
    "SH SI SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG US "
    "UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW"
).split()

ABOUT = (
    "IODA (Georgia Tech) signals per country. For each signal: value is the newest real point "
    "and at the time it refers to; baseline and spread are the median and 1.4826 x median absolute "
    "deviation of the same series' earlier points in the last 24 hours; ratio is value / baseline; "
    "day is the 48 half hours up to at, oldest first, each the mean of the real points in it (null where none). "
    + " ".join(f"{name}: {meaning}." for name, meaning in SIGNALS.items())
)


def url(signal, now):
    query = urllib.parse.urlencode({"from": int(now - WINDOW), "until": int(now), "datasource": signal})
    return API + ",".join(COUNTRIES) + "?" + query


def summarise(series):
    """One IODA series to {value, at, baseline, spread, ratio}, or None when it holds no real point."""
    values = series.get("values") or []
    newest = next((i for i in range(len(values) - 1, -1, -1) if isinstance(values[i], (int, float))), None)
    if newest is None:
        return None
    value = values[newest]
    middle, spread = median_and_spread([v for v in values[:newest] if isinstance(v, (int, float))])
    at = series["from"] + newest * series["step"]
    return {
        "value": value,
        "at": at,
        "baseline": middle,
        "spread": None if spread is None else round(spread, 3),
        "ratio": round(value / middle, 4) if middle else None,
        "day": day(series, at),
    }


def day(series, at):
    """The 24 hours up to at as 48 half-hour means, oldest first; a half hour with no real point is None."""
    bins = [[] for _ in range(WINDOW // HALF_HOUR)]
    for i, v in enumerate(series.get("values") or []):
        k = len(bins) - 1 - (at - (series["from"] + i * series["step"])) // HALF_HOUR
        if isinstance(v, (int, float)) and 0 <= k < len(bins):
            bins[k].append(v)
    return [round(sum(b) / len(b)) if b else None for b in bins]


def series_of(body):
    """The series in a raw-signals answer: its data is a list, per entity, of series."""
    for entity in json.loads(body)["data"]:
        for series in entity:
            yield series


def update(now, fetch):
    countries = {}
    newest = {}
    for signal in SIGNALS:
        for series in series_of(fetch(url(signal, now))):
            if series.get("datasource") != signal:
                continue
            summary = summarise(series)
            country = countries.setdefault(series["entityCode"], {"name": series.get("entityName"), "signals": {}})
            country["signals"][signal] = summary
            if summary:
                newest[signal] = max(newest.get(signal, 0), summary["at"])
    for country in countries.values():
        for summary in country["signals"].values():
            if summary:
                summary["at"] = iso(summary["at"])
    return {
        # the signal that lags most sets the file's time
        "refersTo": iso(min(newest.values())) if newest else None,
        "signalsReferTo": {signal: iso(t) for signal, t in newest.items()},
        "countries": dict(sorted(countries.items())),
    }
