"""Never hammer anything: the rules every page and every page's job keep.

    python -m unittest discover -s jobs/tests

1. A page never asks a polled source itself: no polled source's endpoint is in a page's code.
2. The job never asks a source sooner than its line in sources.json allows: the fetcher refuses
   within the cadence and the backoff, across runs, and a page's job reaches the network only
   through the fetcher.
3. Every source in use has a line, and every line has a credit that its pages show.
"""

import glob
import html
import importlib.util
import json
import os
import re
import sys
import tempfile
import unittest
from urllib.parse import urlsplit

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.dirname(HERE))

from fetcher import Fetcher, NotDue, registry  # noqa: E402

with open(os.path.join(ROOT, "sources.json"), encoding="utf-8") as f:
    REGISTRY = json.load(f)
LINES = REGISTRY["sources"]
POLLED = [line for line in LINES if line["kind"] == "polled"]
PAGES = sorted({page for line in LINES for page in line["pages"]})
URL = re.compile(r"(?:https?|wss?)://[^\s'\"`<>()\\]+")
T = 1_800_000_000


def files(page, inside_job):
    """A page's own code (not its job, not its tests), or its job's code (not its tests)."""
    for path in glob.glob(os.path.join(ROOT, page, "**", "*"), recursive=True):
        parts = os.path.relpath(path, os.path.join(ROOT, page)).split(os.sep)
        if "tests" in parts or "samples" in parts or not os.path.isfile(path):
            continue
        if inside_job and parts[0] == "job" and path.endswith(".py"):
            yield path
        if not inside_job and parts[0] != "job" and path.endswith((".js", ".mjs", ".html", ".css")):
            yield path


def urls(paths):
    for path in paths:
        with open(path, encoding="utf-8") as f:
            for url in URL.findall(f.read()):
                yield os.path.relpath(path, ROOT), url


def jobs():
    """Every page's job: <page>/job/run.py."""
    for path in sorted(glob.glob(os.path.join(ROOT, "*", "job", "run.py"))):
        page = os.path.basename(os.path.dirname(os.path.dirname(path)))
        spec = importlib.util.spec_from_file_location(f"{page}-job", path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        yield page, module


class APageNeverAsksAPolledSource(unittest.TestCase):
    def test_no_polled_endpoint_in_any_pages_code(self):
        endpoints = [e for line in POLLED for e in line["endpoint"]]
        for page in PAGES:
            for path, url in urls(files(page, inside_job=False)):
                for endpoint in endpoints:
                    self.assertFalse(url.startswith(endpoint), f"{path} asks the polled source {endpoint} itself: {url}")


class TheJobNeverAsksSoonerThanItsLine(unittest.TestCase):
    def setUp(self):
        self.out = tempfile.mkdtemp()
        self.asked = []

    def transport(self, url, **options):
        self.asked.append(url)
        return b"{}"

    def fetcher(self, now, transport=None):
        """A new fetcher each time: what it knows of earlier runs is only what they saved."""
        return Fetcher(self.out, now, transport or self.transport)

    def test_each_polled_source_is_refused_until_its_cadence_has_passed(self):
        for line in POLLED:
            self.fetcher(T).visit(line["id"], lambda get: get(line["endpoint"][0]))
            self.asked.clear()
            with self.assertRaises(NotDue):
                self.fetcher(T + line["cadence"] - 1).visit(line["id"], lambda get: get(line["endpoint"][0]))
            self.assertEqual(self.asked, [], line["id"])
            self.fetcher(T + line["cadence"]).visit(line["id"], lambda get: get(line["endpoint"][0]))
            self.assertEqual(len(self.asked), 1, line["id"])

    def test_after_a_failure_it_backs_off_doubling(self):
        line = min(POLLED, key=lambda line: line["cadence"])  # doubling up to six hours shows on a short cadence

        def broken(get):
            get(line["endpoint"][0])
            raise OSError("unreachable")

        c = line["cadence"]
        for start, wait in ((T, 2 * c), (T + 2 * c, 4 * c)):
            with self.assertRaises(OSError):
                self.fetcher(start).visit(line["id"], broken)
            with self.assertRaises(NotDue):
                self.fetcher(start + wait - 1).visit(line["id"], broken)
        self.assertEqual(len(self.asked), 2)
        state = self.fetcher(T).state[line["id"]]
        self.assertEqual((state["ok"], state["failures"]), (False, 2))

    def test_a_visit_is_recorded_before_its_first_request(self):
        line = POLLED[0]

        def dies(get):
            raise SystemExit("the run was killed mid-visit")

        with self.assertRaises(SystemExit):
            self.fetcher(T).visit(line["id"], dies)
        self.assertFalse(self.fetcher(T + 1).due(line["id"]))

    def test_streams_and_unknown_sources_are_never_asked_by_the_job(self):
        stream = next(line for line in LINES if line["kind"] == "stream")
        with self.assertRaises(ValueError):
            self.fetcher(T).visit(stream["id"], lambda get: get(stream["endpoint"][0]))
        with self.assertRaises(KeyError):
            self.fetcher(T).visit("nowhere", lambda get: get("https://example.org/"))
        self.assertEqual(self.asked, [])

    def test_every_pages_job_run_again_at_once_asks_nothing(self):
        for page, job in jobs():
            job.run(os.path.join(self.out, page), self.fetcher(T))
            self.assertTrue(self.asked, page)
            self.asked.clear()
            job.run(os.path.join(self.out, page), self.fetcher(T + 1))
            self.assertEqual(self.asked, [], page)

    def test_a_dsn_now_figure_that_is_no_number_is_absent_and_the_file_is_json(self):
        """DSN Now gave dataRate="NaN" on 16 Dec 2026 (09:02 UTC on): a figure that is not a finite number is absent
        (None, shown as not given), never zero and never NaN, so the file the job writes is always JSON."""
        xml = (b'<dsn><station name="gdscc" friendlyName="Goldstone" timeUTC="0"/><dish name="DSS25" azimuthAngle="NaN" elevationAngle="51" activity="Spacecraft Telemetry">'
               b'<downSignal active="false" signalType="none" dataRate="NaN" band="" power="Infinity" spacecraft="JNO" spacecraftID="-61"/>'
               b'<upSignal active="true" signalType="data" dataRate="0" band="X" power="-inf" spacecraft="JNO" spacecraftID="-61"/>'
               b'<target name="JNO" id="61" uplegRange="" downlegRange="nan" rtlt="-1"/></dish><timestamp>0</timestamp></dsn>')
        job = dict(jobs())["solar-system"]
        d = job.dsn(lambda url: xml, T, self.out)["dishes"][0]
        self.assertEqual((d["az"], d["el"]), (None, 51.0))
        self.assertEqual([(s["rate"], s["power"]) for s in d["signals"]], [(None, None), (0.0, None)])
        self.assertEqual([(t["upRange"], t["downRange"], t["rtlt"]) for t in d["targets"]], [(None, None, -1.0)])
        store = os.path.join(self.out, "solar-system")
        job.run(store, self.fetcher(T, lambda url, **o: xml if "dsn.xml" in url else b"{}"))

        def refuse(word):
            raise ValueError(f"not JSON: {word}")
        with open(os.path.join(store, "dsn.json"), encoding="utf-8") as f:
            stored = json.loads(f.read(), parse_constant=refuse)
        self.assertEqual((stored["ok"], stored["dishes"][0]["signals"][0]["rate"]), (True, None))

    def test_a_pages_job_reaches_the_network_only_through_the_fetcher(self):
        network = re.compile(r"\b(urllib\.request|urlopen|http\.client|import socket|import requests|from requests)\b")
        for page in PAGES:
            for path in files(page, inside_job=True):
                with open(path, encoding="utf-8") as f:
                    found = network.search(f.read())
                self.assertIsNone(found, f"{os.path.relpath(path, ROOT)} reaches the network itself: {found and found[0]}")


class EverySourceHasALineAndACredit(unittest.TestCase):
    def test_every_line_is_whole(self):
        ids = [line["id"] for line in LINES]
        self.assertEqual(len(ids), len(set(ids)), "an id is used twice")
        for line in LINES:
            for key in ("id", "name", "endpoint", "kind", "cadence", "etiquette", "terms", "credit", "pages"):
                self.assertTrue(line.get(key), f"{line.get('id')}: no {key}")
            self.assertIn(line["kind"], ("stream", "polled"), line["id"])
            self.assertGreater(line["cadence"], 0, line["id"])
            self.assertTrue(line["etiquette"].get("userAgent") and line["etiquette"].get("limits"), line["id"])
            self.assertTrue(line["credit"].get("text"), f"{line['id']}: no credit")
        for asset in REGISTRY["assets"]:
            self.assertTrue(asset["credit"].get("text"), f"{asset['url']}: no credit")

    def test_each_lines_credit_is_on_each_of_its_pages(self):
        for line in LINES:
            for page in line["pages"]:
                with open(os.path.join(ROOT, page, "index.html"), encoding="utf-8") as f:
                    shown = " ".join(html.unescape(re.sub(r"<[^>]+>", "", f.read())).split())
                self.assertIn(line["credit"]["text"], shown, f"{line['id']}: its credit is not on {page}")

    def test_every_source_a_pages_job_asks_has_a_polled_line_naming_the_page(self):
        lines = registry()
        for page, job in jobs():
            for name, config in job.SOURCES.items():
                line = lines.get(config["id"])
                self.assertIsNotNone(line, f"{page}'s {name} asks {config['id']}, which has no line")
                self.assertEqual(line["kind"], "polled", config["id"])
                self.assertIn(page, line["pages"], f"{config['id']} does not name {page}")

    def test_every_address_in_a_pages_job_is_under_a_polled_line(self):
        endpoints = [e for line in POLLED for e in line["endpoint"]]
        own = {urlsplit(a["url"]).netloc for a in REGISTRY["assets"]}
        for page in PAGES:
            for path, url in urls(files(page, inside_job=True)):
                known = any(url.startswith(e) for e in endpoints) or urlsplit(url).netloc in own
                self.assertTrue(known, f"{path}: {url} is under no line")

    def test_every_address_in_a_page_is_a_stream_a_credit_or_an_asset(self):
        streams = [e for line in LINES if line["kind"] == "stream" for e in line["endpoint"]]
        hosts = {urlsplit(a["url"]).netloc for a in REGISTRY["assets"]}
        hosts |= {urlsplit(link).netloc for item in LINES + REGISTRY["assets"] for link in item["credit"]["links"]}
        for page in PAGES:
            for path, url in urls(files(page, inside_job=False)):
                known = any(url.startswith(s) for s in streams) or urlsplit(url).netloc in hosts
                self.assertTrue(known, f"{path}: {url} has no line in sources.json")


if __name__ == "__main__":
    unittest.main()
