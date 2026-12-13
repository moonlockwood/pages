"""routing.json: BGP update counts from RIPE RIS's 5-minute update dumps, and a
baseline per collector and hour of the week.

RIS writes one MRT dump per collector every 5 minutes, named for the start of
its window (updates.YYYYMMDD.HHMM.gz) and published about 5 minutes after that
start. Each run counts the dumps published since the last one it counted, at
most MAX_PER_RUN of them, and adds them to an hourly history kept in
state/routing-hours.json. The baseline for each hour of the week is the median
and spread of that hour over the last four weeks.

So that the baseline need not wait four weeks, each run also backfills: for
the hours of the last four weeks not yet in the history, oldest first, it
counts one dump per hour (the one starting at half past), at most
BACKFILL_PER_RUN of them. The 672 hours are filled in about 19 hours of runs;
after that only an hour the job missed is ever backfilled. A past dump RIS
does not have is recorded as a gap (files 0) and not asked for again.
"""

import calendar
import gzip
import io
import struct
import time

from common import median_and_spread
from fetcher import NotFound, iso

COLLECTORS = ["rrc00"]  # the collectors the page listens to on RIS Live
DUMP_SECONDS = 300
PUBLISH_DELAY = 360  # a dump is looked for 6 minutes after its window starts
GIVE_UP_AFTER = 1800  # a dump still missing 30 minutes after its window is a gap
MAX_PER_RUN = 6  # catches up 30 minutes when the scheduler runs late
WEEKS = 4
BACKFILL_PER_RUN = 6  # past hours counted per run, one dump each
BACKFILL_MINUTE = 30  # the dump that stands for a past hour starts at half past
MIN_FILES_PER_HOUR = 1  # an hour counts towards the baseline once one of its dumps was counted
MIN_WEEKS = 2  # a slot's expected value is given once two weeks agree on it
MONDAY_OFFSET_MS = 3 * 86400 * 1000  # the epoch was a Thursday; slot 0 is Monday 00:00 UTC
MEASURES = ("updates", "announcements", "withdrawals")

ABOUT = (
    "BGP UPDATE messages in RIPE RIS's 5-minute update dumps, per collector. "
    "updates: every UPDATE message; announcements: those announcing at least one prefix "
    "(what RIS Live sends when asked for announcements); withdrawals: those withdrawing at least one. "
    "perSecond is the count over the dump's 300 seconds. The baseline has one slot per hour "
    "of the week, slot 0 being Monday 00:00-01:00 UTC: the median and spread "
    "(1.4826 x median absolute deviation) of that hour's per-second rate over the last four weeks, "
    "given once at least two weeks were counted; 'weeks' says how many. An hour's rate is from every "
    "dump the job counted live in it, or, for hours before the job ran, from the one dump starting at "
    "half past, backfilled oldest first. history says how many of the last four weeks' 672 hours are "
    "counted, and how many are gaps RIS has no dump for."
)

BGP4MP, BGP4MP_ET = 16, 17
MESSAGE_SUBTYPES = {1, 4, 6, 7, 8, 9, 10, 11}  # BGP messages, with or without 4-byte ASNs, ADD-PATH
AS4_SUBTYPES = {4, 7, 9, 11}
MP_REACH_NLRI, MP_UNREACH_NLRI = 14, 15


def count_updates(stream):
    """Count the BGP UPDATE messages in an uncompressed MRT stream (RFC 6396)."""
    counts = dict.fromkeys(MEASURES, 0)
    while True:
        header = stream.read(12)
        if len(header) < 12:
            break
        _, kind, subtype, length = struct.unpack(">IHHI", header)
        body = stream.read(length)
        if kind not in (BGP4MP, BGP4MP_ET) or subtype not in MESSAGE_SUBTYPES:
            continue
        if kind == BGP4MP_ET:
            body = body[4:]  # microseconds
        at = 8 if subtype in AS4_SUBTYPES else 4  # peer AS, local AS
        afi = struct.unpack_from(">H", body, at + 2)[0]  # after the interface index
        at += 4 + (8 if afi == 1 else 32)  # peer and local addresses
        announces, withdraws = _update_kinds(body[at:])
        if announces is None:
            continue
        counts["updates"] += 1
        counts["announcements"] += announces
        counts["withdrawals"] += withdraws
    return counts


def _update_kinds(message):
    """(announces, withdraws) for a BGP UPDATE message, or (None, None) for any other message."""
    if len(message) < 23 or message[18] != 2:
        return None, None
    withdrawn_length = struct.unpack_from(">H", message, 19)[0]
    at = 21 + withdrawn_length
    attributes_length = struct.unpack_from(">H", message, at)[0]
    at += 2
    end = at + attributes_length
    announces = len(message) > end  # IPv4 NLRI after the attributes
    withdraws = withdrawn_length > 0
    while at < end:
        flags, code = message[at], message[at + 1]
        if flags & 0x10:
            size = struct.unpack_from(">H", message, at + 2)[0]
            at += 4
        else:
            size = message[at + 2]
            at += 3
        if code == MP_REACH_NLRI:
            next_hop_length = message[at + 3]
            announces = announces or size > 5 + next_hop_length
        elif code == MP_UNREACH_NLRI:
            withdraws = withdraws or size > 3
        at += size
    return int(announces), int(withdraws)


def dump_url(collector, start):
    t = time.gmtime(start)
    return (
        f"https://data.ris.ripe.net/{collector}/{time.strftime('%Y.%m', t)}/"
        f"updates.{time.strftime('%Y%m%d.%H%M', t)}.gz"
    )


def due_dumps(last_start, now):
    """The window starts to look for: after the last counted one, up to the newest
    that should be published, at most MAX_PER_RUN, newest kept when behind.
    The first run takes only the newest."""
    newest = (now - PUBLISH_DELAY) // DUMP_SECONDS * DUMP_SECONDS
    if last_start is None:
        return [int(newest)]
    first = max(newest - (MAX_PER_RUN - 1) * DUMP_SECONDS, last_start + DUMP_SECONDS)
    return list(range(int(first), int(newest) + 1, DUMP_SECONDS))


def hour_key(t):
    return iso(t // 3600 * 3600)[:13]  # "2026-12-13T10"


def hour_of_week(t):
    return int((t + MONDAY_OFFSET_MS / 1000) // 3600 % 168)


def backfill_due(own_hours, now):
    """The past hours of the last four weeks not yet in the history, oldest first, at most BACKFILL_PER_RUN."""
    this_hour = now // 3600 * 3600
    first = this_hour - WEEKS * 7 * 86400
    missing = (h for h in range(int(first), int(this_hour), 3600) if hour_key(h) not in own_hours)
    return [h for h, _ in zip(missing, range(BACKFILL_PER_RUN))]


def baseline(hours, now):
    """Per measure, 168 slots of {expected, spread, weeks} from the completed hours of the last four weeks."""
    this_hour = now // 3600 * 3600
    samples = {m: [[] for _ in range(168)] for m in MEASURES}
    for key, hour in hours.items():
        start = _hour_start(key)
        if not (this_hour - WEEKS * 7 * 86400 <= start < this_hour) or hour["files"] < MIN_FILES_PER_HOUR:
            continue
        seconds = hour["files"] * DUMP_SECONDS
        for m in MEASURES:
            samples[m][hour_of_week(start)].append(hour[m] / seconds)
    table = {}
    for m in MEASURES:
        table[m] = []
        for values in samples[m]:
            expected, spread = median_and_spread(values)
            if len(values) < MIN_WEEKS:
                expected = spread = None
            table[m].append({"expected": _round(expected), "spread": _round(spread), "weeks": len(values)})
    return table


def _add(hours, collector, start, body):
    """Count one dump into its hour of the history; returns its counts."""
    counts = count_updates(io.BytesIO(gzip.decompress(body)))
    hour = hours.setdefault(f"{collector} {hour_key(start)}", dict(files=0, **dict.fromkeys(MEASURES, 0)))
    hour["files"] += 1
    for m in MEASURES:
        hour[m] += counts[m]
    return counts


def _own(hours, collector):
    return {k.split(" ", 1)[1]: v for k, v in hours.items() if k.startswith(collector + " ")}


def _hour_start(key):
    return calendar.timegm(time.strptime(key, "%Y-%m-%dT%H"))


def _round(x):
    return None if x is None else round(x, 3)


def update(previous, hours, now, fetch):
    """Count the newly published dumps. Returns (data for routing.json, the new hourly history).
    A missing dump not yet due to be published is waited for; one missing for 30 minutes is a gap."""
    hours = dict(hours or {})
    collectors = {}
    for collector in COLLECTORS:
        before = ((previous or {}).get("collectors") or {}).get(collector) or {}
        latest = before.get("latest")
        last_start = latest["start"] if latest else None
        for start in due_dumps(last_start, now):
            try:
                body = fetch(dump_url(collector, start))
            except NotFound:
                if now - start > GIVE_UP_AFTER:
                    continue
                break
            counts = _add(hours, collector, start, body)
            latest = {
                "file": dump_url(collector, start).rsplit("/", 1)[1],
                "start": start,
                "window": [iso(start), iso(start + DUMP_SECONDS)],
                **counts,
                "perSecond": {m: round(counts[m] / DUMP_SECONDS, 3) for m in MEASURES},
            }
        own = _own(hours, collector)
        for hour in backfill_due(own, now):
            try:
                body = fetch(dump_url(collector, hour + BACKFILL_MINUTE * 60))
            except NotFound:
                hours[f"{collector} {hour_key(hour)}"] = dict(files=0, **dict.fromkeys(MEASURES, 0))  # a gap
                continue
            _add(hours, collector, hour + BACKFILL_MINUTE * 60, body)
        own = _own(hours, collector)
        this_hour = now // 3600 * 3600
        window = [h for k, h in own.items() if this_hour - WEEKS * 7 * 86400 <= _hour_start(k) < this_hour]
        collectors[collector] = {
            "latest": latest,
            "refersTo": iso(latest["start"] + DUMP_SECONDS) if latest else None,
            "history": {
                "hours": WEEKS * 7 * 24,
                "counted": sum(1 for h in window if h["files"] >= MIN_FILES_PER_HOUR),
                "gaps": sum(1 for h in window if h["files"] == 0),
            },
            "baseline": baseline(own, now),
        }
    oldest = now - (WEEKS * 7 + 1) * 86400
    hours = {k: v for k, v in hours.items() if _hour_start(k.split(" ", 1)[1]) >= oldest}
    ends = [c["latest"]["start"] + DUMP_SECONDS for c in collectors.values() if c["latest"]]
    data = {
        "refersTo": iso(min(ends)) if ends else None,
        "baselineSlots": {"slots": 168, "periodMs": 7 * 86400 * 1000, "offsetMs": MONDAY_OFFSET_MS},
        "collectors": collectors,
    }
    return data, hours
