import json
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from gold_log import publication

from gold_log.publication import current


class CurrentDayTests(unittest.TestCase):
    def test_after_midnight_overnight_and_next_morning(self):
        am = {"session": "am", "run_at_myt": "2026-12-08 11:35"}
        late = {"session": "overnight", "run_at_myt": "2026-12-09 00:05"}
        next_am = {"session": "am", "run_at_myt": "2026-12-09 11:35"}
        self.assertEqual(current([am], late), [am, late])
        self.assertEqual(current([am, late], next_am), [next_am])

    def test_retry_replaces_slot(self):
        am = {"session": "am", "run_at_myt": "2026-12-09 11:35"}
        retry = {"session": "am", "run_at_myt": "2026-12-09 12:35"}
        self.assertEqual(current([am], retry), [retry])

class RecoveryTests(unittest.TestCase):
    def test_interrupted_archive_is_recovered_once_from_public_snapshot(self):
        reading = {"session": "am", "run_at_myt": "2026-12-09 11:35", "quotes": []}
        release = {"body": json.dumps({"readings": [reading]})}
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = root / "data"
            data.mkdir()
            def encrypt(args, *, input, check):
                self.assertEqual(json.loads(input), reading)
                Path(args[args.index("-out") + 1]).write_bytes(b"ciphertext")
            with mock.patch.object(publication, "ROOT", root), mock.patch.object(publication, "DATA", data), \
                 mock.patch.object(publication, "api", return_value=release), \
                 mock.patch.object(publication.subprocess, "run", side_effect=encrypt) as cipher:
                publication.prepare()
                publication.prepare()
                cipher.assert_called_once()
                self.assertEqual(next(root.rglob("*.cms")).read_bytes(), b"ciphertext")
                self.assertFalse(list(root.rglob("*.tmp")))

    def test_transient_api_error_is_retried(self):
        response = mock.MagicMock()
        response.__enter__.return_value.read.return_value = b'{"id": 1}'
        busy = urllib.error.HTTPError("https://api.github.com", 503, "busy", {}, None)
        with mock.patch.object(publication.urllib.request, "urlopen", side_effect=[busy, response]), \
             mock.patch.object(publication.time, "sleep") as pause:
            self.assertEqual(publication.api("https://api.github.com"), {"id": 1})
            pause.assert_called_once()

    def test_public_download_is_idempotent_after_partial_write(self):
        import csv
        from gold_log import benchmark, report

        reading = {"session": "am", "run_at_myt": "2026-12-09 11:35", "quotes": [{"key": "uob"}],
                   "benchmark": {"run_at_myt": "2026-12-09 11:35", "session": "am", "myr_per_gram": "500"}}
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp) / "history"
            folder.mkdir()
            bank = folder / "bank-prices.csv"
            gold = folder / "gold-benchmark.csv"
            bank.write_text(",".join(report.CSV_HEADER) + "\n")
            gold.write_text(",".join(benchmark.FIELDS) + "\n")
            with mock.patch.object(publication, "ROOT", Path(tmp)):
                publication.append_reading(bank, report.CSV_HEADER, reading, [
                    {"run_at_myt": reading["run_at_myt"], "session": "am", "key": "uob"}])
                publication.publish_history(reading)
                publication.publish_history(reading)
            self.assertEqual(len(list(csv.DictReader(bank.read_text().splitlines()))), 1)
            self.assertEqual(len(list(csv.DictReader(gold.read_text().splitlines()))), 1)

    def test_audit_rejects_partial_saved_reading(self):
        stamp = {"run_at_myt": "2026-12-10 11:35", "session": "am"}
        expected = [dict(stamp, key="uob"), dict(stamp, key="maybank")]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "prices.csv"
            fields = ("run_at_myt", "session", "key")
            path.write_text(",".join(fields) + "\n")
            publication.append_reading(path, fields, stamp, expected[:1])
            with self.assertRaisesRegex(ValueError, "differs"):
                publication.verify_saved(path, fields, stamp, expected)
