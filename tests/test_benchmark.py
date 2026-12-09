import csv
import json
import tempfile
import unittest
from pathlib import Path

from gold_log import benchmark


class BenchmarkTests(unittest.TestCase):
    def test_conversion_and_run_identity(self):
        def get(url, **kwargs):
            if url == benchmark.GOLD:
                return json.dumps(dict(symbol="XAU", currency="USD", price=3110.34768,
                                       updatedAt="2026-12-09T07:59:42Z"))
            return json.dumps(dict(base="USD", quote="MYR", rate=4.2, date="2026-12-08"))
        row = benchmark.observe("2026-12-09 16:03", "afternoon", get)
        self.assertEqual(row["myr_per_gram"], "420.000000")
        self.assertEqual(row["fx_date"], "2026-12-08")
        self.assertEqual(row["run_at_myt"], "2026-12-09 16:03")
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "benchmark.csv"
            benchmark.append(path, row)
            with path.open() as file:
                self.assertEqual(list(csv.DictReader(file)), [row])

    def test_failed_read_leaves_price_blank(self):
        def unavailable(*args, **kwargs):
            raise OSError("offline")
        with self.assertLogs(level="WARNING"):
            row = benchmark.observe("2026-12-09 22:04", "overnight", unavailable)
        self.assertEqual(row["status"], "unavailable")
        self.assertEqual(row["myr_per_gram"], "")
