"""countries.json: once a day, each autonomous system's registered country, from the five RIRs'
delegated statistics files. Registered country is where the network is registered with its
regional registry, which is not always where its addresses are used."""

from fetcher import iso
import calendar
import time

FILES = {
    "afrinic": "https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-extended-latest",
    "apnic": "https://ftp.apnic.net/stats/apnic/delegated-apnic-extended-latest",
    "arin": "https://ftp.arin.net/pub/stats/arin/delegated-arin-extended-latest",
    "lacnic": "https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-extended-latest",
    "ripencc": "https://ftp.ripe.net/pub/stats/ripencc/delegated-ripencc-extended-latest",
}
CADENCE = 86400

ABOUT = (
    "Registered country, not location: each autonomous system's country as registered with its "
    "regional internet registry (AFRINIC, APNIC, ARIN, LACNIC, RIPE NCC), from their delegated "
    "statistics files. asn holds [first, last, country] ranges, sorted and merged where neighbours "
    "share a country; an AS in no range has no registered country here. refersTo is the oldest "
    "of the five files' end dates."
)


def parse(text):
    """(end date as 'YYYYMMDD', [(first, last, country)]) for the allocated and assigned ASNs in one file."""
    end = None
    ranges = []
    for line in text.splitlines():
        if not line or line.startswith("#"):
            continue
        fields = line.split("|")
        if end is None and fields[0][:1].isdigit():
            end = fields[5]  # version|registry|serial|records|startdate|enddate|UTCoffset
            continue
        if len(fields) < 7 or fields[2] != "asn" or fields[1] == "*" or fields[3] == "*":
            continue
        country, first, count, status = fields[1], int(fields[3]), int(fields[4]), fields[6]
        if status in ("allocated", "assigned") and len(country) == 2 and country != "ZZ":
            ranges.append((first, first + count - 1, country))
    return end, ranges


def merge(ranges):
    merged = []
    for first, last, country in sorted(ranges):
        if merged and merged[-1][2] == country and merged[-1][1] + 1 >= first:
            merged[-1][1] = max(merged[-1][1], last)
        else:
            merged.append([first, last, country])
    return merged


def update(fetch):
    """Asks each of the five, even after one fails, and names every one that failed."""
    ends = {}
    ranges = []
    failed = []
    for registry, url in FILES.items():
        try:
            end, own = parse(fetch(url).decode("utf-8", "replace"))
        except Exception as error:
            failed.append(f"{registry}: {type(error).__name__}: {error}")
            continue
        ends[registry] = end
        ranges += own
    if failed:
        raise RuntimeError("; ".join(failed))
    asn = merge(ranges)
    oldest = min(calendar.timegm(time.strptime(e, "%Y%m%d")) for e in ends.values())
    return {
        "refersTo": iso(oldest),
        "registries": ends,
        "asn": asn,
    }
