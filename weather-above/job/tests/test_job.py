"""Offline tests of the job: the grid is fetched once per GFS run, and kept when a visit fails.

    python -m unittest discover -s weather-above/job/tests
"""

import base64
import json
import os
import struct
import sys
import tempfile
import unittest
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "jobs"))

import run  # noqa: E402
from fetcher import Fetcher, read_json  # noqa: E402

T = 1_800_000_000
HOURS = [T - 3 * 3600 + k * 3600 for k in range(27)]


class OpenMeteo:
    """A fake Open-Meteo: westerly wind of 30 m/s everywhere, except no data at 250 hPa in the first hour."""

    def __init__(self, init):
        self.init, self.asked, self.down = init, [], False

    def __call__(self, url, **options):
        self.asked.append(url)
        if self.down:
            raise OSError("unreachable")
        if url == run.META:
            return json.dumps({"last_run_initialisation_time": self.init}).encode()
        query = parse_qs(urlsplit(url).query)
        lats = query["latitude"][0].split(",")
        location = {"hourly": {"time": HOURS}, "hourly_units": {}}
        for level in (850, 700, 500, 250, 100):
            location["hourly"][f"wind_speed_{level}hPa"] = [None if level == 250 and t == 0 else 30.0 for t in range(27)]
            location["hourly"][f"wind_direction_{level}hPa"] = [270] * 27
            location["hourly_units"][f"wind_speed_{level}hPa"] = "m/s"
        return json.dumps([location] * len(lats)).encode()


def u(winds, level, t, cell=0):
    data = base64.b64decode(winds["u"][str(level)])
    return struct.unpack_from("<h", data, 2 * (t * 1176 + cell))[0]


class TheJob(unittest.TestCase):
    def setUp(self):
        run.PACE = 0
        self.root = tempfile.mkdtemp()
        self.out = os.path.join(self.root, run.PAGE)
        self.api = OpenMeteo(T - 5 * 3600)

    def visit(self, now):
        run.run(self.out, Fetcher(self.root, now, self.api))
        return read_json(os.path.join(self.out, "winds.json"))

    def test_a_new_run_is_fetched_whole_and_the_same_run_is_not_fetched_again(self):
        file = self.visit(T)
        winds = file["winds"]
        self.assertTrue(file["ok"])
        self.assertEqual(len(self.api.asked), 1 + 6, "the run, then the grid in six requests")
        self.assertEqual(winds["sig"], run.grid()[2])
        self.assertEqual(winds["runInit"], (T - 5 * 3600) * 1000)
        self.assertEqual(u(winds, 500, 0), 300, "from 270 degrees at 30 m/s: u = +30.0 m/s, in tenths")
        self.assertEqual(u(winds, 250, 0), -32768, "no data stays no data, never calm")
        self.assertEqual(u(winds, 250, 1), 300)

        self.api.asked.clear()
        self.assertEqual(self.visit(T + 3600)["winds"], winds)
        self.assertEqual(self.api.asked, [run.META], "the same run: only the run is asked")

        self.api.init += 6 * 3600
        self.assertEqual(self.visit(T + 7200)["winds"]["runInit"], (T + 3600) * 1000)
        self.assertEqual(len(self.api.asked), 1 + 1 + 6)

    def test_a_failed_visit_keeps_the_last_grid_and_says_so(self):
        winds = self.visit(T)["winds"]
        self.api.down = True
        file = self.visit(T + 3600)
        self.assertFalse(file["ok"])
        self.assertIn("unreachable", file["error"])
        self.assertEqual(file["winds"], winds)


if __name__ == "__main__":
    unittest.main()
