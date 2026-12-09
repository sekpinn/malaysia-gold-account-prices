import unittest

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
