"""The log must say when it stops collecting, and the page file must stay small as the years pass."""
import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from gold_log import health, report  # noqa: E402


def row(day: str, key: str, source: str = "official", status: str = "used") -> dict:
    return {"run_at_myt": f"{day} 11:36", "session": "am", "key": key, "source": source, "status": status}


def healthy(day: str) -> list[dict]:
    rows = [row(day, k, "official") for k in health.ACCOUNTS if k not in health.NO_BANK_PAGE]
    return rows + [row(day, k, "rates.my") for k in health.NO_BANK_PAGE]


class HealthTests(unittest.TestCase):
    def test_all_fine(self) -> None:
        self.assertEqual(health.problems(healthy("2026-12-07"), date(2026, 12, 8)), [])

    def test_a_long_weekend_is_not_a_problem(self) -> None:
        self.assertEqual(health.problems(healthy("2026-12-04"), date(2026, 12, 10)), [])

    def test_an_account_with_no_price_for_a_week_is_reported(self) -> None:
        rows = [r for r in healthy("2026-12-14") if r["key"] != "bsn"] + healthy("2026-12-01")
        found = health.problems(rows, date(2026, 12, 14))
        self.assertEqual(len(found), 1)
        self.assertIn("BSN", found[0])
        self.assertIn("1 Dec 2026", found[0])

    def test_a_bank_page_covered_by_rates_my_is_still_reported(self) -> None:
        rows = [r if r["key"] != "uob" else row("2026-12-14", "uob", "rates.my") for r in healthy("2026-12-14")]
        rows += healthy("2026-12-01")
        found = health.problems(rows, date(2026, 12, 14))
        self.assertEqual(len(found), 1)
        self.assertIn("UOB", found[0])
        self.assertIn("rates.my", found[0])

    def test_nothing_at_all_is_reported(self) -> None:
        self.assertEqual(len(health.problems([], date(2026, 12, 14))), len(health.ACCOUNTS))


class PageFileTests(unittest.TestCase):
    def test_keeps_counted_prices_and_every_row_of_the_last_two_days(self) -> None:
        rows = [row("2026-11-01", "uob"), row("2026-11-01", "uob", "rates.my", "agrees"),
                row("2026-12-06", "uob", "rates.my", "agrees"), row("2026-12-07", "bsn", status="stale")]
        kept = report.page_rows(rows, date(2026, 12, 7))
        self.assertEqual(kept, [rows[0], rows[2], rows[3]])


if __name__ == "__main__":
    unittest.main()
