"""Which price counts for each account at a run: freshness, bank page first, rates.my as check or fallback."""
import sys
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from gold_log import choose  # noqa: E402
from gold_log.parsers import Quote  # noqa: E402


def q(key: str, source: str, sells: float, quoted: str, **kw) -> Quote:
    return Quote(key, key, key, "p", source, sells, sells - 6, quoted, **kw)


RUN = datetime(2026, 12, 7, 11, 36)  # Monday 11:36 MYT, the 11:35 slot


class QuotedTimeTests(unittest.TestCase):
    def test_every_source_format(self) -> None:
        cases = {
            "07/12/2026 09:26": datetime(2026, 12, 7, 9, 26),
            "07 December 2026 12:00 PM": datetime(2026, 12, 7, 12, 0),
            "10:10 am, 7 Dec 2026, Monday": datetime(2026, 12, 7, 10, 10),
            "7 December 2026; 9.30AM": datetime(2026, 12, 7, 9, 30),
            "6 Dec 2026, 5:02 PM MYT": datetime(2026, 12, 6, 17, 2),
            "12:00:06 AM, 07 DEC 2026": datetime(2026, 12, 7, 0, 0),
            "07 Dec 2026 09:34 AM": datetime(2026, 12, 7, 9, 34),
            "07 Dec 2026 09:52:46": datetime(2026, 12, 7, 9, 52),
            "07/12/2026 17:45": datetime(2026, 12, 7, 17, 45),
        }
        for text, want in cases.items():
            self.assertEqual(choose.quoted_time(text), want, text)
        self.assertIsNone(choose.quoted_time("no date"))


class FreshnessTests(unittest.TestCase):
    def test_same_day_is_fresh_yesterday_is_not(self) -> None:
        self.assertTrue(choose.is_fresh(datetime(2026, 12, 7, 9, 30), RUN, "am"))
        self.assertFalse(choose.is_fresh(datetime(2026, 12, 4, 9, 30), RUN, "am"))
        self.assertFalse(choose.is_fresh(datetime(2026, 12, 6, 17, 2), RUN, "am"))
        self.assertFalse(choose.is_fresh(None, RUN, "am"))

    def test_late_overnight_run_belongs_to_the_evening_before(self) -> None:
        late = datetime(2026, 12, 8, 0, 40)  # the 22:00 run started after midnight
        self.assertTrue(choose.is_fresh(datetime(2026, 12, 7, 17, 10), late, "overnight"))
        self.assertFalse(choose.is_fresh(datetime(2026, 12, 6, 17, 10), late, "overnight"))


class ChooseTests(unittest.TestCase):
    def status(self, rows: list[choose.Judged], key: str, source: str) -> str:
        return next(r.status for r in rows if r.quote.key == key and r.quote.source == source)

    def test_bank_page_wins_and_rates_my_checks_it(self) -> None:
        rows = choose.judge([
            q("uob", "official", 508.50, "07/12/2026 09:26"),
            q("uob", "rates.my", 508.50, "7 Dec 2026, 11:32 AM MYT"),
            q("rhb", "official", 520.64, "12:00:06 AM, 07 DEC 2026"),
            q("rhb", "rates.my", 522.21, "7 Dec 2026, 11:32 AM MYT"),
        ], RUN, "am")
        self.assertEqual(self.status(rows, "uob", "official"), "used")
        self.assertEqual(self.status(rows, "uob", "rates.my"), "agrees")
        self.assertEqual(self.status(rows, "rhb", "official"), "used")
        self.assertEqual(self.status(rows, "rhb", "rates.my"), "differs")

    def test_rates_my_is_the_fallback_when_the_bank_page_is_missing(self) -> None:
        rows = choose.judge([q("maybank", "rates.my", 524.71, "7 Dec 2026, 11:32 AM MYT")], RUN, "am")
        self.assertEqual(self.status(rows, "maybank", "rates.my"), "used")

    def test_old_prices_are_never_used(self) -> None:
        rows = choose.judge([
            q("bsn", "official", 528.41, "4 December 2026; 9.30AM"),
            q("bsn", "rates.my", 528.41, "7 Dec 2026, 11:32 AM MYT"),  # same old price, re-shown
            q("bank-islam", "official", 529.83, "4 December 2026; 9:00am"),
            q("bank-islam", "rates.my", 531.10, "7 Dec 2026, 11:32 AM MYT"),  # newer, from elsewhere
            q("maybank", "rates.my", 524.71, "6 Dec 2026, 5:02 PM MYT"),  # rates.my itself is stale
        ], RUN, "am")
        self.assertEqual(self.status(rows, "bsn", "official"), "stale")
        self.assertEqual(self.status(rows, "bsn", "rates.my"), "stale")
        self.assertEqual(self.status(rows, "bank-islam", "official"), "stale")
        self.assertEqual(self.status(rows, "bank-islam", "rates.my"), "used")
        self.assertEqual(self.status(rows, "maybank", "rates.my"), "stale")

    def test_noon_written_as_12_am_is_read_as_noon(self) -> None:
        # RHB's page showed "12:00:06 AM" at 12:28 pm on 7 Dec 2026; an hour later it showed "01:00:02 PM".
        noon_run = datetime(2026, 12, 7, 12, 28)
        rows = choose.judge([q("rhb", "official", 520.64, "12:00:06 AM, 07 DEC 2026")], noon_run, "am")
        self.assertEqual(rows[0].when, datetime(2026, 12, 7, 12, 0))
        night = choose.judge([q("rhb", "official", 520.64, "12:00:06 AM, 07 DEC 2026")], datetime(2026, 12, 7, 22, 4), "overnight")
        self.assertEqual(night[0].when, datetime(2026, 12, 7, 0, 0))

    def test_estimates_are_never_used(self) -> None:
        rows = choose.judge([q("mbsb-bank", "rates.my", 533.63, "7 Dec 2026, 11:32 AM MYT", estimated=True)],
                            RUN, "am")
        self.assertEqual(self.status(rows, "mbsb-bank", "rates.my"), "estimated")

    def test_used_lists_one_price_per_account_cheapest_first(self) -> None:
        rows = choose.judge([
            q("cimb", "official", 510.40, "10:10 am, 7 Dec 2026, Monday"),
            q("uob", "official", 508.50, "07/12/2026 09:26"),
            q("cimb", "rates.my", 510.40, "7 Dec 2026, 11:32 AM MYT"),
        ], RUN, "am")
        self.assertEqual([x.key for x in choose.used(rows)], ["uob", "cimb"])


if __name__ == "__main__":
    unittest.main()
