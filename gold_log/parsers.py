"""Turn each source page into Quote rows. Pure functions: no network, easy to test.

Naming: bank_sells = the price a customer pays to BUY gold; bank_buys = what a customer gets on SELL.
"""
from __future__ import annotations

import csv
import html as htmllib
import io
import re
from dataclasses import dataclass

MIN_PRICE, MAX_PRICE = 100.0, 3000.0  # RM per gram; anything outside means the page changed
_NUM = re.compile(r"^(?:RM)?\s*([\d,]+\.\d+)$")


class LayoutChanged(ValueError):
    """The page no longer looks the way the parser expects."""


@dataclass(frozen=True)
class Quote:
    key: str  # stable id per account, e.g. "cimb", "maybank-miga-i"
    label: str  # short display name
    provider: str
    product: str
    source: str  # "official" or "rates.my"
    bank_sells: float
    bank_buys: float
    quoted_at: str  # time as the source states it
    estimated: bool = False
    after_hours: bool = False
    date_only: bool = False

    @property
    def spread_pct(self) -> float:
        return round((self.bank_sells - self.bank_buys) / self.bank_sells * 100, 3)


def html_to_lines(page: str) -> list[str]:
    page = re.sub(r"<(script|style)\b.*?</\1>", "", page, flags=re.S | re.I)
    text = htmllib.unescape(re.sub(r"<[^>]+>", "\n", page))
    return [ln.strip() for ln in text.splitlines() if ln.strip()]


def _num(line: str) -> float | None:
    m = _NUM.match(line.replace(" ", ""))
    return float(m.group(1).replace(",", "")) if m else None


def _checked(sells: float, buys: float) -> tuple[float, float]:
    if not (MIN_PRICE <= buys <= sells <= MAX_PRICE):
        raise LayoutChanged(f"implausible prices sell={sells} buy={buys}")
    return sells, buys


def _numbers_after(lines: list[str], start: int, count: int = 2, window: int = 8) -> list[float]:
    found = [n for n in (_num(x) for x in lines[start + 1 : start + 1 + window]) if n is not None]
    if len(found) < count:
        raise LayoutChanged(f"expected {count} prices after {lines[start]!r}")
    return found[:count]


def _index(lines: list[str], pred, what: str, start: int = 0) -> int:
    for i in range(start, len(lines)):
        if pred(lines[i]):
            return i
    raise LayoutChanged(f"not found: {what}")


def _line_after(lines: list[str], label: str) -> str:
    i = _index(lines, lambda x: x.rstrip(":").lower() == label.lower(), label)
    if i + 1 >= len(lines):
        raise LayoutChanged(f"nothing after {label}")
    return lines[i + 1]


def parse_uob(csv_text: str) -> list[Quote]:
    # The header has 7 names but rows have 6 values (no UNIT value), so read rows by position.
    rows = [r for r in csv.reader(io.StringIO(csv_text)) if r and r[0] == "GOLD SAVINGS ACCOUNT"]
    if not rows:
        raise LayoutChanged("UOB CSV has no GOLD SAVINGS ACCOUNT row")
    nums = [n for n in (_num(x) for x in rows[0][1:]) if n is not None]
    if len(nums) < 2:
        raise LayoutChanged("UOB row has fewer than 2 prices")
    sells, buys = _checked(nums[0], nums[1])
    return [Quote("uob", "UOB", "UOB", "Gold Savings Account (GIA)", "official", sells, buys, rows[0][-1])]


def parse_public_bank(page: str) -> list[Quote]:
    lines = html_to_lines(page)
    head = _index(lines, lambda x: x.startswith("Gold Investment Account as at"), "as-at line")
    gram = _index(lines, lambda x: x.lower() == "1 gram", "1 gram row", head)
    sells, buys = _checked(*_numbers_after(lines, gram))
    quoted = lines[head].removeprefix("Gold Investment Account as at").strip()
    return [Quote("public-bank", "Public Bank", "Public Bank", "Gold Investment Account",
                  "official", sells, buys, quoted)]


def parse_cimb(page: str) -> list[Quote]:
    """CIMB's rates page shows its current eGIA (CIMB Clicks) price: the daytime rate during the day and
    the evening rate after about 5pm. A spread of RM10/g or more is the evening rate (owner rule)."""
    lines = html_to_lines(page)
    stamp = _index(lines, lambda x: x.startswith("Last Updated:"), "Last Updated")
    quoted = lines[stamp].removeprefix("Last Updated:").strip()
    i = _index(lines, lambda x: x == "CIMB Clicks", "CIMB Clicks", stamp)
    sells, buys = _checked(*_numbers_after(lines, i))
    return [Quote("cimb", "CIMB eGIA", "CIMB", "eGIA (CIMB Clicks)", "official", sells, buys, quoted,
                  after_hours=sells - buys >= 10.0)]


def _updated_at(lines: list[str], start: int) -> str:
    """RHB writes "... UPDATED AT 08:30:01 AM ON 07 Dec 2026" under each table."""
    i = _index(lines, lambda x: "UPDATED AT" in x.upper(), "UPDATED AT", start)
    m = re.search(r"UPDATED AT\s+(.+?)\s+ON\s+(.+)$", lines[i], re.I)
    if not m:
        raise LayoutChanged("RHB update line changed")
    return f"{m[1]}, {m[2].strip()}"


def parse_rhb(page: str) -> list[Quote]:
    lines = html_to_lines(page)
    out = []
    for name, key, label, product in (
            ("Paper Gold", "rhb", "RHB", "MCA Precious Metals (Paper Gold)"),
            ("iGold", "rhb-igold", "RHB iGold", "CMMCA-i Gold Investment (iGold)")):
        i = _index(lines, lambda x, n=name: x == n, name)
        sells, buys = _checked(*_numbers_after(lines, i))
        out.append(Quote(key, label, "RHB", product, "official", sells, buys, _updated_at(lines, i)))
    return out


def parse_maybank(page: str) -> list[Quote]:
    lines = html_to_lines(page)

    def effective(start: int) -> str:
        i = _index(lines, lambda x: x.startswith("Effective on"), "Effective on", start)
        return lines[i].removeprefix("Effective on").strip()

    gia = _index(lines, lambda x: x == "Maybank Gold Investment Account", "Maybank GIA")
    sells, buys = _checked(*_numbers_after(lines, gia))
    out = [Quote("maybank", "Maybank GIA", "Maybank", "Gold Investment Account", "official",
                 sells, buys, effective(gia))]
    miga = _index(lines, lambda x: x.startswith("Maybank Islamic Gold Account-i"), "MIGA-i", gia)
    below = _index(lines, lambda x: x.lower().startswith("for below 100 grams"), "below 100 grams", miga)
    sells, buys = _checked(*_numbers_after(lines, below))
    out.append(Quote("maybank-miga-i", "Maybank MIGA-i", "Maybank", "Islamic Gold Account-i (below 100 g)",
                     "official", sells, buys, effective(below)))
    return out


def _two_label_table(lines: list[str], sell_label: str, buy_label: str) -> tuple[float, float]:
    s = _index(lines, lambda x: x.lower() == sell_label.lower(), sell_label)
    b = _index(lines, lambda x: x.lower() == buy_label.lower(), buy_label)
    first, second = _numbers_after(lines, max(s, b))
    return _checked(*((first, second) if s < b else (second, first)))


def parse_bank_islam(page: str) -> list[Quote]:
    lines = html_to_lines(page)
    sells, buys = _two_label_table(lines, "Bank Sell (MYR)", "Bank Buy (MYR)")
    return [Quote("bank-islam", "Bank Islam", "Bank Islam", "Gold Account-i (BIGA-i)", "official",
                  sells, buys, _line_after(lines, "Effective update"))]


def parse_bsn(page: str) -> list[Quote]:
    lines = html_to_lines(page)
    sells, buys = _two_label_table(lines, "Bank Sell (MYR)", "Bank Buy (MYR)")
    return [Quote("bsn", "BSN", "BSN", "MyGold Account-i", "official",
                  sells, buys, _line_after(lines, "Effective update"))]


def parse_muamalat(page: str) -> list[Quote]:
    lines = html_to_lines(page)
    start = _index(lines, lambda x: x == "Daily Gold Price", "daily gold table")
    stamp = _index(lines, lambda x: x.startswith("Updated at "), "gold quote time", start)
    header = _index(lines, lambda x: x == "Product Type", "product header", stamp)
    if lines[header + 1:header + 3] != ["Bank Sell", "Bank Buy"]:
        raise LayoutChanged("Muamalat price columns changed")
    quotes = []
    for label, key, product in (("Account", "muamalat", "Gold-i Account"),
                                ("(Less than RM15,000)", "easigold", "EasiGold (<RM15k)")):
        row = _index(lines, lambda x: x == label, label, header)
        if key == "easigold" and lines[row - 1] != "EasiGold":
            raise LayoutChanged("Muamalat EasiGold tier changed")
        cells = [_num(x) for x in lines[row + 1:row + 3]]
        if len(cells) != 2 or None in cells:
            raise LayoutChanged(f"missing price for {label}")
        sells, buys = _checked(*cells)
        quotes.append(Quote(key, "Muamalat " + product, "Bank Muamalat", product, "official",
                            sells, buys, lines[stamp].removeprefix("Updated at ")))
    return quotes


def parse_hsbc(page: str) -> list[Quote]:
    lines = html_to_lines(page)
    updated = _index(lines, lambda label: label.startswith("Exchange Rates updated as at:"), "HSBC update date")
    match = re.fullmatch(r"Exchange Rates updated as at:\s*(\d{1,2})-(\d{1,2})-(\d{4})", lines[updated])
    if not match:
        raise LayoutChanged("HSBC update date changed")
    table = _index(lines, lambda label: label == "Gold Price (0.10 troy oz)", "HSBC GLD units", updated)
    row = _index(lines, lambda label: label == "GLD", "HSBC GLD row", table)
    if lines[table + 1:row] != ["Currency", "Currency Name", "TT Sell", "TT Buy"]:
        raise LayoutChanged("HSBC GLD columns changed")
    prices = [_num(cell) for cell in lines[row + 2:row + 4]]
    if lines[row + 1:row + 2] != ["Gold"] or len(prices) != 2 or None in prices:
        raise LayoutChanged("HSBC GLD prices missing")
    grams_per_gld = 31.1034768 / 10
    sells, buys = _checked(*(price / grams_per_gld for price in prices))
    return [Quote("hsbc", "HSBC Gold Account", "HSBC", "Gold Account (branch only)", "official",
                  sells, buys, "/".join(match.groups()), date_only=True)]


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def parse_ratesmy(page: str) -> list[Quote]:
    lines = html_to_lines(page)
    quoted = _line_after(lines, "Last updated")
    start = _index(lines, lambda x: x.startswith("Gold Accounts (Digital Gold)"), "gold accounts section")
    end = _index(lines, lambda x: x == "Provider", "comparison table", start)
    out = []
    for i in range(start, end):
        if lines[i] != "You Pay (Buy)":
            continue
        site = max(k for k in range(start, i) if lines[k].startswith("Official site"))
        provider, product = lines[site - 3], lines[site - 2]
        sell_label = _index(lines, lambda x: x == "You Get (Sell)", "You Get (Sell)", i)
        sells, buys = _checked(_numbers_after(lines, i, 1)[0], _numbers_after(lines, sell_label, 1)[0])
        islamic = "MIGA-i" in product
        key = _slug(provider) + ("-miga-i" if islamic else "")
        label = provider + (" MIGA-i" if islamic else "")
        is_cimb = key == "cimb"
        out.append(Quote(key, label, provider, product, "rates.my", sells, buys, quoted,
                         estimated="Estimated" in lines[site:i],
                         after_hours=is_cimb and sells - buys >= 10.0))  # owner rule: CIMB spread >= RM10/g
    if not out:
        raise LayoutChanged("no gold account cards found")
    return out
