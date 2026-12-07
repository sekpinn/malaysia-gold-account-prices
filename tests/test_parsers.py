"""Parser tests. Fixtures are small hand-made snippets that mirror each page's real layout."""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from gold_log import parsers, report  # noqa: E402

UOB_CSV = (
    "ITEM,PRODUCT,UNIT,SELLING,BUYING,DATE,TIME\n"
    "GOLD SAVINGS ACCOUNT,1 GM,494.10,487.60,06/12/2026,06/12/2026 08:00\n"
    "PREMIER GOLD ACCOUNT,1 KILO,493900.0,488100.0,06/12/2026,06/12/2026 08:00\n"
)

PBB_HTML = """<div><h3>Gold Investment Account as at 07 December 2026 12:05 AM</h3>
<table><tr><th>Selling Price</th><th>Buying Price</th></tr>
<tr><td>1 gram</td><td>502.4300</td><td>483.2300</td></tr></table>
<p>Disclaimer:</p></div>"""

CIMB_HTML = """<div>Last Updated: 5:10 pm, 4 Dec 2026, Friday</div><table>
<tr><th>Gold Type</th><th>Bank Selling (RM/gram)</th><th>Bank Buying (RM/gram)</th></tr>
<tr><td>CIMB Clicks</td><td>519.6000</td><td>459.6000</td></tr>
<tr><td>Branch/OTC</td><td>519.8000</td><td>459.4000</td></tr></table>"""

BANK_ISLAM_HTML = """<h3>Gold Price Rates</h3><p>LBMA 999.9 Gold</p>
<table><tr><th>Bank Buy (MYR)</th><th>Bank Sell (MYR)</th></tr>
<tr><td>RM503.71</td><td>RM528.36</td></tr></table>
<p>Effective update:</p><p>4 December 2026; 9:00am</p>"""

BSN_HTML = """<h3>GOLD PRICE RATES</h3><table>
<tr><th>Bank Sell (MYR)</th><th>Bank Buy (MYR)</th></tr>
<tr><td>530.12</td><td>502.12</td></tr></table>
<p>(Price displayed are indicative.)</p><p>Effective update:</p><p>4 December 2026; 9.30AM</p>"""


def _card(provider: str, product: str, buy: str, sell: str, estimated: bool = False) -> str:
    est = '<span>Estimated</span>' if estimated else ""
    return (
        f'<div><a href="/gold-prices/x">{provider}</a></div>'
        f'<div>{product}<!-- --> · <a href="https://example.com">Official site ↗</a></div>'
        f'{est}<span>999.9</span><div>Spread: RM1.00 (1%)</div>'
        f'<div>You Pay (Buy)</div><div>RM<span>{buy}</span></div><div>per gram</div>'
        f'<div>You Get (Sell)</div><div>RM<span>{sell}</span></div><div>per gram</div>'
    )


RATESMY_HTML = (
    "<p>Last updated:</p><p>6 Dec 2026, 5:02 PM MYT</p>"
    "<h2>Gold Accounts (Digital Gold)</h2><p>Spot: RM 510.58/g</p>"
    + _card("UOB", "Gold Investment Account (GIA)", "494.10", "487.60")
    + _card("CIMB", "e-Gold Investment Account (eGIA)", "495.40", "486.00")
    + _card("MBSB Bank", "PrimeGold-i", "538.96", "510.58", estimated=True)
    + "<table><tr><th>Provider</th><th>Product</th></tr>"
    + "<tr><td>UOB</td><td>Gold Investment Account (GIA)</td><td>494.10</td></tr></table>"
)


class ParserTests(unittest.TestCase):
    def test_uob_csv_gold_savings_row(self) -> None:
        q = parsers.parse_uob(UOB_CSV)
        self.assertEqual(len(q), 1)
        self.assertEqual((q[0].provider, q[0].bank_sells, q[0].bank_buys), ("UOB", 494.10, 487.60))
        self.assertEqual(q[0].quoted_at, "06/12/2026 08:00")

    def test_public_bank(self) -> None:
        q = parsers.parse_public_bank(PBB_HTML)
        self.assertEqual((q[0].bank_sells, q[0].bank_buys), (502.43, 483.23))
        self.assertEqual(q[0].quoted_at, "07 December 2026 12:05 AM")

    def test_cimb_official_both_rows(self) -> None:
        q = parsers.parse_cimb(CIMB_HTML)
        self.assertEqual([x.product for x in q], ["eGIA (CIMB Clicks)", "GIA (Branch/OTC)"])
        self.assertEqual((q[0].bank_sells, q[0].bank_buys), (519.60, 459.60))
        self.assertEqual(q[0].quoted_at, "5:10 pm, 4 Dec 2026, Friday")

    def test_bank_islam_column_order_buy_then_sell(self) -> None:
        q = parsers.parse_bank_islam(BANK_ISLAM_HTML)
        self.assertEqual((q[0].bank_sells, q[0].bank_buys), (528.36, 503.71))
        self.assertEqual(q[0].quoted_at, "4 December 2026; 9:00am")

    def test_bsn_column_order_sell_then_buy(self) -> None:
        q = parsers.parse_bsn(BSN_HTML)
        self.assertEqual((q[0].bank_sells, q[0].bank_buys), (530.12, 502.12))
        self.assertEqual(q[0].quoted_at, "4 December 2026; 9.30AM")

    def test_ratesmy_cards_and_estimated_flag(self) -> None:
        q = parsers.parse_ratesmy(RATESMY_HTML)
        self.assertEqual([x.provider for x in q], ["UOB", "CIMB", "MBSB Bank"])
        self.assertEqual((q[1].bank_sells, q[1].bank_buys), (495.40, 486.00))
        self.assertEqual([x.estimated for x in q], [False, False, True])
        self.assertEqual(q[0].quoted_at, "6 Dec 2026, 5:02 PM MYT")

    def test_parsers_reject_layout_change(self) -> None:
        for fn in (parsers.parse_public_bank, parsers.parse_cimb, parsers.parse_bank_islam,
                   parsers.parse_bsn, parsers.parse_ratesmy):
            with self.assertRaises(parsers.LayoutChanged):
                fn("<html><body>maintenance</body></html>")
        with self.assertRaises(parsers.LayoutChanged):
            parsers.parse_uob("ITEM,PRODUCT\n")

    def test_implausible_price_rejected(self) -> None:
        bad = BSN_HTML.replace("530.12", "5.30")
        with self.assertRaises(parsers.LayoutChanged):
            parsers.parse_bsn(bad)


class FetchTests(unittest.TestCase):
    def test_bundled_intermediates_load_and_keep_verification_on(self) -> None:
        import ssl

        from gold_log import fetch

        ctx = fetch.extra_intermediates_context()
        self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(ctx.check_hostname)


class ReportTests(unittest.TestCase):
    def test_session_by_schedule_slot(self) -> None:
        utc = timezone.utc
        myt = lambda h, m: datetime(2026, 12, 7, (h - 8) % 24, m, tzinfo=utc)  # noqa: E731
        self.assertEqual(report.session(myt(11, 35)), "am")
        self.assertEqual(report.session(myt(12, 40)), "am")  # a late 11:35 run is still the 11:35 run
        self.assertEqual(report.session(myt(16, 0)), "afternoon")
        self.assertEqual(report.session(myt(17, 30)), "afternoon")
        self.assertEqual(report.session(myt(22, 0)), "overnight")
        self.assertEqual(report.session(myt(2, 30)), "overnight")
        self.assertEqual(report.session(myt(9, 0)), "am")  # a manual morning run

    def test_slot_already_logged(self) -> None:
        utc = timezone.utc
        at = lambda d, h, m: datetime(2026, 12, d, h, m, tzinfo=utc)  # noqa: E731  (UTC)
        rows = [{"run_at_myt": "2026-12-07 11:36", "session": "am"}]
        # backup run 40 min after 11:35 MYT, same slot already logged: skip
        self.assertTrue(report.slot_logged(rows, "am", at(7, 4, 15)))
        # next day's backup: yesterday's row does not count
        self.assertFalse(report.slot_logged(rows, "am", at(8, 4, 15)))
        # another slot the same day
        self.assertFalse(report.slot_logged(rows, "afternoon", at(7, 8, 40)))
        self.assertFalse(report.slot_logged([], "am", at(7, 4, 15)))

    def test_summary_ranks_in_percent_and_skips_estimated(self) -> None:
        q = parsers.parse_ratesmy(RATESMY_HTML)
        text = report.summary(q, "am", "2026-12-07 10:07")
        self.assertIn("1. UOB", text)
        self.assertIn("2. CIMB", text)
        self.assertIn("+0.26%", text)
        self.assertNotIn("MBSB", text)


class FeedTests(unittest.TestCase):
    def _rows(self) -> list[dict]:
        q = parsers.parse_ratesmy(RATESMY_HTML)
        rows = report.csv_rows(q, "am", "2026-12-08 11:35") + report.csv_rows(q, "overnight", "2026-12-07 22:00")
        return [dict(zip(report.CSV_HEADER, r)) for r in rows]

    def test_feed_has_one_item_per_run_newest_first(self) -> None:
        import xml.etree.ElementTree as ET

        root = ET.fromstring(report.feed_xml(self._rows(), "https://example.org/"))
        items = root.findall("./channel/item")
        self.assertEqual(len(items), 2)
        self.assertIn("11:35am run", items[0].findtext("title"))
        self.assertIn("UOB cheapest", items[0].findtext("title"))
        self.assertIn("CIMB vs UOB: +0.26%", items[0].findtext("description"))

    def test_badge_summary(self) -> None:
        q = parsers.parse_ratesmy(RATESMY_HTML)
        s = report.badge_summary(q)
        self.assertEqual(s["cheapest"], "UOB RM494.10")
        self.assertEqual(s["cimb_vs_uob"], "+0.26%")


if __name__ == "__main__":
    unittest.main()
