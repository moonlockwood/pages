"""countries.json: once a day, each autonomous system's registered country, from the five RIRs'
delegated statistics files. Registered country is where the network is registered with its
regional registry, which is not always where its addresses are used."""

from fetcher import iso, read_json, write_json
import calendar
import os
import time

FILES = {
    "afrinic": "https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-extended-latest",
    "apnic": "https://ftp.apnic.net/stats/apnic/delegated-apnic-extended-latest",
    "arin": "https://ftp.arin.net/pub/stats/arin/delegated-arin-extended-latest",
    "lacnic": "https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-extended-latest",
    "ripencc": "https://ftp.ripe.net/pub/stats/ripencc/delegated-ripencc-extended-latest",
}
NAMES = {"afrinic": "AFRINIC", "apnic": "APNIC", "arin": "ARIN", "lacnic": "LACNIC", "ripencc": "RIPE NCC"}
CADENCE = 86400

ABOUT = (
    "Registered country, not location: each autonomous system's country as registered with its "
    "regional internet registry (AFRINIC, APNIC, ARIN, LACNIC, RIPE NCC), from their delegated "
    "statistics files. asn holds [first, last, country] ranges, sorted and merged where neighbours "
    "share a country; an AS in no range has no registered country here. Each registry's last good "
    "table is kept and the five are merged, so one that fails keeps its earlier part: registries "
    "gives, for each, its name, its file's end date, when its table was read (fetchedAt), and the "
    "error if this visit's read failed. refersTo is the oldest of the end dates in use."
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


def update(fetch, store, now):
    """Asks each of the five, even after one fails. Each registry's table is kept in store as it
    was last read; one that fails this visit keeps its earlier table, so one failing never throws
    away the other four. Fails only when no registry has a table at all."""
    registries = {}
    ranges = []
    failed = []
    for registry, url in FILES.items():
        path = os.path.join(store, registry + ".json")
        try:
            end, own = parse(fetch(url).decode("utf-8", "replace"))
            if not end:
                raise ValueError("the file has no header")
            kept = {"end": end, "fetchedAt": iso(now), "asn": own}
            write_json(path, kept, compact=True)
            error = None
        except Exception as e:
            error = f"{type(e).__name__}: {e}"
            failed.append(f"{registry}: {error}")
            kept = read_json(path)
        registries[registry] = {"name": NAMES[registry], "end": kept and kept["end"], "fetchedAt": kept and kept["fetchedAt"], "error": error}
        if kept:
            ranges += [tuple(r) for r in kept["asn"]]
    ends = [r["end"] for r in registries.values() if r["end"]]
    if not ends:
        raise RuntimeError("; ".join(failed))
    oldest = min(calendar.timegm(time.strptime(e, "%Y%m%d")) for e in ends)
    return {
        "refersTo": iso(oldest),
        "registries": registries,
        "asn": merge(ranges),
    }
