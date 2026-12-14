"""Offline tests of the job's parsing and baseline maths, and of a failed source.

    python -m unittest discover -s internet-weather/job/tests
"""

import calendar
import gzip
import io
import json
import os
import struct
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "jobs"))

import births  # noqa: E402
import countries  # noqa: E402
import outages  # noqa: E402
import routing  # noqa: E402
import run  # noqa: E402
import tides  # noqa: E402
from common import median_and_spread  # noqa: E402
from fetcher import Fetcher, NotFound  # noqa: E402

T = calendar.timegm((2026, 12, 14, 0, 0, 0))  # a Monday, 00:00 UTC


# ---------------------------------------------------------------- MRT records


def attribute(code, value, extended=False):
    if extended:
        return struct.pack(">BBH", 0x50, code, len(value)) + value
    return struct.pack(">BBB", 0x40, code, len(value)) + value


def bgp(kind, payload):
    return b"\xff" * 16 + struct.pack(">HB", 19 + len(payload), kind) + payload


def update(withdrawn=b"", attributes=b"", nlri=b""):
    return bgp(2, struct.pack(">H", len(withdrawn)) + withdrawn + struct.pack(">H", len(attributes)) + attributes + nlri)


def record(message, kind=16, subtype=4, afi=1):
    addresses = b"\0" * (8 if afi == 1 else 32)
    asns = struct.pack(">II" if subtype in routing.AS4_SUBTYPES else ">HH", 64500, 12654)
    body = asns + struct.pack(">HH", 0, afi) + addresses + message
    if kind == 17:
        body = b"\0\0\0\0" + body
    return struct.pack(">IHHI", T, kind, subtype, len(body)) + body


V4_PREFIX = b"\x18\xc0\x00\x02"  # 192.0.2.0/24
V6_REACH = attribute(14, b"\x00\x02\x01" + b"\x10" + b"\0" * 16 + b"\x00" + b"\x20\x20\x01\x0d\xb8")
V6_REACH_EMPTY = attribute(14, b"\x00\x02\x01" + b"\x10" + b"\0" * 16 + b"\x00")
V6_UNREACH = attribute(15, b"\x00\x02\x01" + b"\x20\x20\x01\x0d\xb8", extended=True)
V6_END_OF_RIB = attribute(15, b"\x00\x02\x01")


class CountUpdates(unittest.TestCase):
    def count(self, *records):
        return routing.count_updates(io.BytesIO(b"".join(records)))

    def test_each_kind_of_update(self):
        counts = self.count(
            record(update(nlri=V4_PREFIX)),  # IPv4 announcement
            record(update(withdrawn=V4_PREFIX)),  # IPv4 withdrawal
            record(update(attributes=V6_REACH), afi=2, subtype=1),  # IPv6 announcement, 2-byte ASNs
            record(update(attributes=V6_UNREACH), afi=2, kind=17),  # IPv6 withdrawal, extended time
            record(update(withdrawn=V4_PREFIX, nlri=V4_PREFIX)),  # both at once
            record(update(attributes=V6_REACH_EMPTY + V6_END_OF_RIB), afi=2),  # neither
        )
        self.assertEqual(counts, {"updates": 6, "announcements": 3, "withdrawals": 3})

    def test_other_records_are_not_updates(self):
        keepalive = record(bgp(4, b""))
        state_change = record(b"\0\1\0\6", subtype=5)
        table_dump = struct.pack(">IHHI", T, 13, 2, 4) + b"\0" * 4
        self.assertEqual(self.count(keepalive, state_change, table_dump), dict.fromkeys(routing.MEASURES, 0))


# ---------------------------------------------------------------- the dumps to fetch


class DueDumps(unittest.TestCase):
    def test_first_run_takes_only_the_newest_published(self):
        # at 00:11 the 00:05 window is 6 minutes old: due
        self.assertEqual(routing.due_dumps(None, T + 660), [T + 300])
        self.assertEqual(routing.due_dumps(None, T + 659), [T])

    def test_takes_what_was_published_since_the_last(self):
        self.assertEqual(routing.due_dumps(T, T + 960), [T + 300, T + 600])
        self.assertEqual(routing.due_dumps(T + 600, T + 960), [])

    def test_catching_up_is_capped_to_the_newest(self):
        due = routing.due_dumps(T, T + 7200)
        self.assertEqual(len(due), routing.MAX_PER_RUN)
        self.assertEqual(due[-1], (T + 7200 - routing.PUBLISH_DELAY) // 300 * 300)

    def test_dump_url(self):
        self.assertEqual(
            routing.dump_url("rrc00", T + 1500),
            "https://data.ris.ripe.net/rrc00/2026.12/updates.20261214.0025.gz",
        )


# ---------------------------------------------------------------- the baseline


class Baseline(unittest.TestCase):
    def test_median_and_spread(self):
        self.assertEqual(median_and_spread([]), (None, None))
        self.assertEqual(median_and_spread([None, 5]), (5, None))
        middle, spread = median_and_spread([1, 2, 3, 100])
        self.assertEqual(middle, 2.5)
        self.assertAlmostEqual(spread, 1.4826 * 1.0)  # deviations 1.5 .5 .5 97.5

    def test_hour_of_week_starts_on_monday(self):
        self.assertEqual(routing.hour_of_week(T), 0)
        self.assertEqual(routing.hour_of_week(T - 3600), 167)  # Sunday 23:00
        self.assertEqual(routing.hour_of_week(T + 3 * 86400 + 5 * 3600 + 1799), 77)

    def test_slots_matching_the_pages_baseline_model(self):
        # the page's createBaseline puts t in slot floor(((t + offsetMs) mod periodMs) / hour)
        t_ms = (T + 3 * 86400 + 5 * 3600) * 1000
        slot = ((t_ms + routing.MONDAY_OFFSET_MS) % (7 * 86400 * 1000)) // 3600000
        self.assertEqual(slot, routing.hour_of_week(T + 3 * 86400 + 5 * 3600))

    def hour(self, files, per_second):
        n = files * 300 * per_second
        return {"files": files, "updates": n, "announcements": n, "withdrawals": 0}

    def test_each_slot_is_the_median_of_its_hour_over_four_weeks(self):
        now = T + 4 * 7 * 86400 + 600  # Monday 00:10, four weeks on
        week = 7 * 86400
        hours = {
            routing.hour_key(T + 5 * week): self.hour(12, 999),  # in the future: ignored
            routing.hour_key(now): self.hour(12, 999),  # the current hour: not baseline
            routing.hour_key(T + 3 * week): self.hour(12, 400),
            routing.hour_key(T + 2 * week): self.hour(6, 500),
            routing.hour_key(T + 1 * week): self.hour(12, 600),
            routing.hour_key(T): self.hour(12, 300),  # this hour four weeks ago
            routing.hour_key(T - week): self.hour(12, 300),  # five weeks ago: too old
            routing.hour_key(T + 3 * week + 3600): self.hour(0, 450),  # a gap
            routing.hour_key(T + 3 * week + 7200): self.hour(12, 450),  # one week only
        }
        table = routing.baseline(hours, now)["announcements"]
        self.assertEqual(table[0], {"expected": 450, "spread": round(1.4826 * 100, 3), "weeks": 4})
        self.assertEqual(table[1], {"expected": None, "spread": None, "weeks": 0})
        self.assertEqual(table[2], {"expected": None, "spread": None, "weeks": 1})
        self.assertEqual(len(table), 168)

    def test_counted_dumps_fill_their_hour(self):
        body = gzip.compress(record(update(nlri=V4_PREFIX)) * 3)
        data, hours = routing.update(None, None, T + 660, lambda url: body)
        latest = data["collectors"]["rrc00"]["latest"]
        self.assertEqual((latest["file"], latest["announcements"], latest["perSecond"]["announcements"]),
                         ("updates.20261214.0005.gz", 3, 0.01))
        self.assertEqual(data["refersTo"], "2026-12-14T00:10:00Z")
        self.assertEqual(hours["rrc00 2026-12-14T00"], {"files": 1, "updates": 3, "announcements": 3, "withdrawals": 0})
        data, hours = routing.update(data, hours, T + 1260, lambda url: body)
        self.assertEqual(hours["rrc00 2026-12-14T00"]["files"], 3)

    def test_a_dump_not_yet_published_is_waited_for(self):
        def fetch(url):
            raise NotFound(url)

        data, hours = routing.update(None, None, T + 660, fetch)
        self.assertIsNone(data["collectors"]["rrc00"]["latest"])
        self.assertNotIn("rrc00 2026-12-14T00", hours)


class Backfill(unittest.TestCase):
    def test_one_dump_per_past_hour_oldest_first_six_a_run(self):
        body = gzip.compress(record(update(nlri=V4_PREFIX)) * 3)
        asked = []

        def fetch(url):
            asked.append(url.rsplit("/", 1)[1])
            return body

        data, hours = routing.update(None, None, T + 660, fetch)
        self.assertEqual(asked, ["updates.20261214.0005.gz"] + [f"updates.20261116.{h:02}30.gz" for h in range(6)])
        self.assertEqual(hours["rrc00 2026-11-16T00"]["files"], 1)
        self.assertEqual(data["collectors"]["rrc00"]["history"], {"hours": 672, "counted": 6, "gaps": 0})
        asked.clear()
        routing.update(data, hours, T + 1260, fetch)
        self.assertEqual(asked[-6:], [f"updates.20261116.{h:02}30.gz" for h in range(6, 12)])

    def test_the_672_hours_fill_in_112_runs_then_rest(self):
        body = gzip.compress(record(update(nlri=V4_PREFIX)) * 3)
        data, hours, now = None, None, T + 660
        for _ in range(112):
            data, hours = routing.update(data, hours, now, lambda url: body)
        self.assertEqual(data["collectors"]["rrc00"]["history"]["counted"], 672)
        self.assertEqual(routing.backfill_due(routing._own(hours, "rrc00"), now), [])
        # every slot now holds four weeks: one half-past dump of 3 announcements, 0.01 a second
        self.assertEqual(data["collectors"]["rrc00"]["baseline"]["announcements"][5], {"expected": 0.01, "spread": 0.0, "weeks": 4})

    def test_a_past_dump_ris_lacks_is_a_gap_not_asked_again(self):
        def fetch(url):
            raise NotFound(url)

        data, hours = routing.update(None, None, T + 660, fetch)
        self.assertEqual(hours["rrc00 2026-11-16T00"]["files"], 0)
        self.assertEqual(data["collectors"]["rrc00"]["history"], {"hours": 672, "counted": 0, "gaps": 6})
        self.assertEqual(routing.backfill_due(routing._own(hours, "rrc00"), T + 660)[0], T - 672 * 3600 + 6 * 3600)


# ---------------------------------------------------------------- IODA


class Outages(unittest.TestCase):
    def test_newest_real_point_against_the_earlier_ones(self):
        series = {"from": T, "step": 300, "values": [100, 110, None, 90, 50, None, None]}
        self.assertEqual(
            outages.summarise(series),
            {"value": 50, "at": T + 1200, "baseline": 100, "spread": round(1.4826 * 10, 3), "ratio": 0.5,
             "day": [None] * 47 + [88]},  # the last half hour up to the newest point: 100, 110, 90, 50
        )

    def test_the_day_is_48_half_hours_ending_at_the_newest_point(self):
        values = [float(i) for i in range(288)]  # 24 hours at 5 minutes
        values[0:6] = [None] * 6  # the first half hour unheard
        got = outages.summarise({"from": T, "step": 300, "values": values})["day"]
        self.assertEqual(len(got), 48)
        self.assertIsNone(got[0])
        self.assertEqual(got[1], round(sum(range(6, 12)) / 6))
        self.assertEqual(got[-1], round(sum(range(282, 288)) / 6))
        self.assertIsNone(outages.summarise({"from": T, "step": 300, "values": [None, None]}))

    def test_one_call_per_signal_for_every_country(self):
        def fetch(url):
            signal = url.split("datasource=")[1]
            return json.dumps({"data": [
                [{"entityCode": "IR", "entityName": "Iran", "datasource": signal, "from": T, "step": 300, "values": [4, 4, 2]},
                 {"entityCode": "IR", "datasource": "gtr", "from": T, "step": 1800, "values": [1]}],
                [{"entityCode": "NL", "entityName": "Netherlands", "datasource": signal, "from": T, "step": 300,
                  "values": [9, 9, None] if signal == "bgp" else [9, 9, 9]}],
            ]}).encode()

        data = outages.update(T + 3600, fetch)
        self.assertEqual(set(data["countries"]["IR"]["signals"]), set(outages.SIGNALS))
        self.assertEqual(data["countries"]["IR"]["signals"]["bgp"]["ratio"], 0.5)
        self.assertEqual(data["countries"]["NL"]["signals"]["bgp"]["at"], "2026-12-14T00:05:00Z")
        self.assertEqual(data["refersTo"], "2026-12-14T00:10:00Z")  # the latest point among all countries
        self.assertIn("IR,", outages.url("bgp", T))


# ---------------------------------------------------------------- the RIRs

RIR_FILE = """\
# a comment
2|apnic|20261213|5|19830613|20261212|+1000
apnic|*|asn|*|4|summary
apnic|JP|asn|2497|1|19970101|allocated|A91
apnic|JP|asn|2498|2|19970101|assigned|A92
apnic|AU|asn|2500|1|19970101|allocated|A93
apnic||asn|2501|10|00000000|available
apnic|AU|ipv4|1.0.0.0|256|20110811|assigned|A94
apnic|AU|asn|2511|1|19970101|reserved|A95
"""


class Countries(unittest.TestCase):
    def test_parse_keeps_allocated_and_assigned_asns(self):
        end, ranges = countries.parse(RIR_FILE)
        self.assertEqual(end, "20261212")
        self.assertEqual(ranges, [(2497, 2497, "JP"), (2498, 2499, "JP"), (2500, 2500, "AU")])

    def test_merge_joins_neighbours_of_one_country(self):
        merged = countries.merge([(2500, 2500, "AU"), (2497, 2497, "JP"), (2498, 2499, "JP"), (2600, 2600, "AU")])
        self.assertEqual(merged, [[2497, 2499, "JP"], [2500, 2500, "AU"], [2600, 2600, "AU"]])

    def test_a_failure_names_its_registry_and_the_others_are_still_asked(self):
        asked = []

        def fetch(url):
            asked.append(url)
            if "ripe" in url:
                raise OSError("[SSL: UNEXPECTED_EOF_WHILE_READING]")
            return RIR_FILE.encode()

        data = countries.update(fetch, tempfile.mkdtemp(), T)
        self.assertEqual(asked, list(countries.FILES.values()))
        self.assertEqual(data["registries"]["ripencc"]["error"], "OSError: [SSL: UNEXPECTED_EOF_WHILE_READING]")
        self.assertIsNone(data["registries"]["ripencc"]["fetchedAt"])
        self.assertEqual(data["asn"], [[2497, 2499, "JP"], [2500, 2500, "AU"]])

    def test_with_no_registry_at_all_it_fails_naming_each(self):
        def fetch(url):
            raise OSError("unreachable")

        with self.assertRaisesRegex(RuntimeError, r"^afrinic: OSError: unreachable; .*ripencc: OSError: unreachable$"):
            countries.update(fetch, tempfile.mkdtemp(), T)


# ---------------------------------------------------------------- a source that fails


class FailedSource(unittest.TestCase):
    def setUp(self):
        self.out = tempfile.mkdtemp()

    def run_job(self, now, fetch):
        return run.run(self.out, Fetcher(self.out, now, fetch))

    def read(self, name):
        with open(os.path.join(self.out, name + ".json")) as f:
            return json.load(f)

    def test_a_failed_source_says_so_and_keeps_its_old_time(self):
        ioda = {"data": [[{"entityCode": "IR", "entityName": "Iran", "datasource": s, "from": T, "step": 300,
                           "values": [4, 4]} for s in outages.SIGNALS]]}

        def good(url):
            if "ioda" in url:
                return json.dumps(ioda).encode()
            if "ris" in url:
                return gzip.compress(record(update(nlri=V4_PREFIX)))
            return RIR_FILE.encode()

        def broken(url):
            if "ioda" in url:
                raise TimeoutError("timed out")
            return good(url)

        self.run_job(T + 3600, good)
        before = self.read("outages")
        self.assertTrue(before["ok"])
        self.assertEqual(before["refersTo"], "2026-12-14T00:05:00Z")

        meta = self.run_job(T + 3600 + 1800, broken)
        after = self.read("outages")
        self.assertFalse(after["ok"])
        self.assertEqual(after["error"], "TimeoutError: timed out")
        self.assertEqual(after["attemptedAt"], "2026-12-14T01:30:00Z")
        self.assertEqual((after["fetchedAt"], after["refersTo"]), (before["fetchedAt"], before["refersTo"]))
        self.assertEqual(after["countries"], before["countries"])
        self.assertTrue(self.read("routing")["ok"])
        self.assertEqual(meta["sources"]["outages"]["nextAttemptAfter"], "2026-12-14T02:26:00Z")  # backs off: 2 x 1680 s

        self.run_job(T + 3600 + 1800 + 600, good)  # not yet: still failed, not asked again
        self.assertFalse(self.read("outages")["ok"])
        self.run_job(T + 3600 + 1800 + 3600, good)  # after the backoff
        self.assertTrue(self.read("outages")["ok"])
        self.assertEqual(json.load(open(os.path.join(self.out, "meta.json")))["sources"]["outages"]["failures"], 0)

    def test_one_broken_registry_keeps_the_other_four_and_its_own_last_table(self):
        own = {"afrinic": (1000, "ZA"), "apnic": (2000, "JP"), "arin": (3000, "US"), "lacnic": (4000, "BR"), "ripencc": (5000, "NL")}
        asked = []

        def registries(broken, bump=0):
            def fetch(url):
                if url not in countries.FILES.values():
                    raise OSError("not this test's source")
                name = next(r for r, u in countries.FILES.items() if u == url)
                asked.append(name)
                if name == broken:
                    raise OSError("[SSL: UNEXPECTED_EOF_WHILE_READING]")
                asn, country = own[name]
                return f"2|{name}|1|1|19830613|2026121{3 + bump}|+0000\n{name}|{country}|asn|{asn + bump}|1|19970101|allocated|x\n".encode()
            return fetch

        # the first visit: RIPE NCC fails; the other four make the table
        self.run_job(T, registries("ripencc"))
        first = self.read("countries")
        self.assertIn("asn", first, "one registry failing threw the whole table away")
        self.assertEqual(first["asn"], [[1000, 1000, "ZA"], [2000, 2000, "JP"], [3000, 3000, "US"], [4000, 4000, "BR"]])
        self.assertEqual(first["registries"]["ripencc"]["error"], "OSError: [SSL: UNEXPECTED_EOF_WHILE_READING]")
        self.assertEqual(first["registries"]["arin"]["fetchedAt"], "2026-12-14T00:00:00Z")

        # within the line's cadence nothing is asked again
        asked.clear()
        self.run_job(T + 3600, registries(None))
        self.assertEqual(asked, [])

        # the next day: RIPE NCC answers, ARIN fails, and ARIN's part is its table from the day before
        self.run_job(T + 86400 + 600, registries("arin", bump=1))
        self.assertEqual(sorted(asked), sorted(countries.FILES))
        second = self.read("countries")
        self.assertEqual(second["asn"], [[1001, 1001, "ZA"], [2001, 2001, "JP"], [3000, 3000, "US"], [4001, 4001, "BR"], [5001, 5001, "NL"]])
        self.assertEqual(second["registries"]["arin"]["fetchedAt"], "2026-12-14T00:00:00Z")
        self.assertEqual(second["registries"]["arin"]["end"], "20261213")
        self.assertEqual(second["registries"]["ripencc"]["fetchedAt"], "2026-12-15T00:10:00Z")
        self.assertEqual(second["refersTo"], "2026-12-13T00:00:00Z")  # ARIN's older file

    def test_a_source_that_never_worked_has_no_data(self):
        def broken(url):
            raise OSError("unreachable")

        self.run_job(T, broken)
        file = self.read("countries")
        self.assertEqual((file["ok"], file["fetchedAt"], file["refersTo"]), (False, None, None))
        self.assertNotIn("asn", file)


if __name__ == "__main__":
    unittest.main()


# ---------------------------------------------------------------- tides and births


class Tides(unittest.TestCase):
    def test_the_daily_curve_is_each_half_hours_median_over_earlier_days(self):
        day = 86400
        series = [(T - d * day + 600, v) for d, v in ((1, 100), (2, 200), (3, 300))] + [(T + 600, 999)]  # today is left out
        curve = tides.daily_curve(series, T + 3600)
        self.assertEqual(curve[0], {"expected": 200, "spread": round(1.4826 * 100), "days": 3})
        self.assertEqual(curve[1], {"expected": None, "spread": None, "days": 0})


class Births(unittest.TestCase):
    def test_a_logs_rate_is_its_growth_between_readings_and_the_total_sums_them(self):
        listing = {"operators": [{"name": "Op", "logs": [{"description": "A", "url": "https://a/", "state": {"usable": {}}}],
                                  "tiled_logs": [{"description": "B", "monitoring_url": "https://b/", "state": {"qualified": {}}},
                                                 {"description": "Old", "monitoring_url": "https://c/", "state": {"readonly": {}}}]}]}
        sizes = {"A": 1000, "B": 50}

        def fetch(url, timeout=None):
            if url == births.LOG_LIST:
                return json.dumps(listing).encode()
            if url.endswith("get-sth"):
                return json.dumps({"tree_size": sizes["A"], "timestamp": now * 1000}).encode()
            return f"origin\n{sizes['B']}\nhash\n".encode()

        now = T
        first = births.update(None, now, fetch)
        self.assertEqual((first["total"], first["logsListed"]), (None, 2))
        sizes.update(A=1600, B=350)
        now = T + 600
        second = births.update(first, now, fetch)
        self.assertEqual(second["total"], 1.5)  # (600 + 300) entries over 600 seconds
