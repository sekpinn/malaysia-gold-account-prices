"""Parser tests. Fixtures are small hand-made snippets that mirror each page's real layout."""
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from gold_log import choose, parsers, report  # noqa: E402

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


# Trimmed from the real pages (7 Dec 2026).
RHB_HTML = """<h2>Precious Metals Exchange Rates</h2><table><tr><th>Precious Metals</th><th>Unit in Gram</th>
<th>Bank Sell (RM)</th><th>Bank Buy (RM)</th></tr>
<tr><td>GLD</td><td>Paper Gold</td><td>1</td><td>520.6427</td><td>491.1136</td></tr>
<tr><td>SLV</td><td>Paper Silver</td><td>1</td><td>6.4947</td><td>5.8417</td></tr></table>
<p>RATES ARE QUOTED AGAINST MALAYSIAN RINGGIT UPDATED AT 12:00:06 AM ON 07 DEC 2026</p>
<h3>CMMCA-i Gold Investment</h3><table><tr><td>GLI</td><td>iGold</td><td>1</td><td>534.7100</td><td>507.5700</td></tr></table>
<p>RATES ARE QUOTED AGAINST MALAYSIAN RINGGIT UPDATED AT 08:30:01 AM ON 07 Dec 2026</p>"""

MAYBANK_HTML = """<p>Rates for Kijang Emas, Maybank Gold Investment Account and Maybank Silver Investment Account</p>
<div class="col-sm-6"><p class="text-medium black">Maybank Gold Investment Account</p><table><tbody>
<tr><th>Date</th><th>Selling (RM/g)</th><th>Buying (RM/g)</th></tr><tr><td>07 Dec 2026</td><td>524.71</td><td>504.08</td></tr>
</tbody></table><p class="text-small">Effective on 07 Dec 2026 09:34 AM</p>
<p>Kijang Emas Daily Prices</p><table><tr><td>ONE</td><td>16,962.00</td><td>16,283.00</td></tr></table>
<p class="text-small">Effective on 07 Dec 2026 09:34 AM</p></div>
<div class="col-sm-6"><p>Maybank Silver Investment Account</p><table><tr><td>07 Dec 2026</td><td>6.60</td><td>6.07</td></tr></table>
<p class="text-small">Effective on 07 Dec 2026 09:34 AM</p>
<p class="text-medium black p-top-50">Maybank Islamic Gold Account-i (MIGA-i)          </p><table><tbody>
<tr><th>Date</th><th>Selling (RM/g)</th><th>Buying (RM/g)</th></tr>
<tr><td>For 100 grams and above</td><td>493.84</td><td>502.71</td></tr>
<tr><td>For below 100 grams </td><td>533.34</td><td>502.21</td></tr></tbody></table>
<p class="text-small">Effective on 07 Dec 2026 09:52:46</p></div>"""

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

    def test_cimb_page_after_5pm_is_the_evening_rate(self) -> None:
        q = parsers.parse_cimb(CIMB_HTML)
        self.assertEqual([(x.key, x.product) for x in q], [("cimb", "eGIA (CIMB Clicks)")])
        self.assertEqual((q[0].bank_sells, q[0].bank_buys), (519.60, 459.60))
        self.assertTrue(q[0].after_hours)
        self.assertEqual(q[0].quoted_at, "5:10 pm, 4 Dec 2026, Friday")

    def test_cimb_page_in_the_day_is_the_daytime_rate(self) -> None:
        day = CIMB_HTML.replace("5:10 pm", "10:10 am").replace("519.6000", "510.4000").replace("459.6000", "501.0000")
        q = parsers.parse_cimb(day)
        self.assertEqual((q[0].key, q[0].after_hours, q[0].bank_sells), ("cimb", False, 510.40))

    def test_rhb_paper_gold_and_igold_with_their_own_times(self) -> None:
        q = parsers.parse_rhb(RHB_HTML)
        self.assertEqual([x.key for x in q], ["rhb", "rhb-igold"])
        self.assertEqual((q[0].bank_sells, q[0].bank_buys), (520.6427, 491.1136))
        self.assertEqual(q[0].quoted_at, "12:00:06 AM, 07 DEC 2026")
        self.assertEqual((q[1].bank_sells, q[1].bank_buys), (534.71, 507.57))
        self.assertEqual(q[1].quoted_at, "08:30:01 AM, 07 Dec 2026")

    def test_maybank_gia_and_miga_i_below_100g(self) -> None:
        q = parsers.parse_maybank(MAYBANK_HTML)
        self.assertEqual([x.key for x in q], ["maybank", "maybank-miga-i"])
        self.assertEqual((q[0].bank_sells, q[0].bank_buys, q[0].quoted_at), (524.71, 504.08, "07 Dec 2026 09:34 AM"))
        self.assertEqual((q[1].bank_sells, q[1].bank_buys, q[1].quoted_at), (533.34, 502.21, "07 Dec 2026 09:52:46"))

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
                   parsers.parse_bsn, parsers.parse_ratesmy, parsers.parse_rhb, parsers.parse_maybank):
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
        judged = choose.judge(q, datetime(2026, 12, 6, 17, 30), "afternoon")
        rows = report.csv_rows(judged, "am", "2026-12-08 11:35") + report.csv_rows(judged, "overnight", "2026-12-07 22:00")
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

class HsbcTests(unittest.TestCase):
    PAGE = """<p>Exchange Rates updated as at: 9-12-2026</p>
    <table><caption>Gold Price (0.10 troy oz)</caption>
    <tr><th>Currency</th><th>Currency Name</th><th>TT Sell</th><th>TT Buy</th></tr>
    <tr><th>GLD</th><td>Gold</td><td>1591.067</td><td>1528.6722</td></tr></table>"""

    def test_hsbc_reads_gld_per_gram_and_keeps_date_only(self):
        quote, = parsers.parse_hsbc(self.PAGE)
        self.assertAlmostEqual(quote.bank_sells, 511.54, places=2)
        self.assertAlmostEqual(quote.bank_buys, 491.48, places=2)
        late = choose.judge([quote], datetime(2026, 12, 10, 0, 15), "overnight")
        row, = report.csv_rows(late, "overnight", "2026-12-10 00:15")
        self.assertEqual(row[-2:], ["2026-12-09", "used"])
        stale, = choose.judge([quote], datetime(2026, 12, 10, 11, 35), "am")
        self.assertEqual(stale.status, "stale")

    def test_hsbc_checks_quoted_units(self):
        with self.assertRaises(parsers.LayoutChanged):
            parsers.parse_hsbc(self.PAGE.replace("0.10 troy oz", "1 troy oz"))
