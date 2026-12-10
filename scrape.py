"""Read every source once, append to data/prices.csv, write data/latest.json, optionally message Telegram.

Exit code 1 if no usable price could be collected.
"""
from __future__ import annotations

import csv
import json
import logging
import os
import subprocess
import sys
import urllib.error
from datetime import date, datetime, timezone
from pathlib import Path

from concurrent.futures import ThreadPoolExecutor

from gold_log import benchmark, choose, fetch, parsers, report, telegram

# (name, url, parser, attempts, timeout seconds). Bank pages first; rates.my is the cross-check/fallback.
SOURCES = [
    ("UOB", "https://www.uob.com.my/wsm/stayinformed.do?path=gia", parsers.parse_uob, 3, 45),
    ("Public Bank", "https://www.pbebank.com/en/rates-charges/gold-investment-account/",
     parsers.parse_public_bank, 3, 45),
    ("CIMB", "https://www.cimb.com.my/en/personal/help-support/rates-charges/"
     "interest-rates-charges/interest-rates/gold-investment-account.html", parsers.parse_cimb, 3, 45),
    ("Maybank", "https://www.maybank2u.com.my/maybank2u/malaysia/en/personal/rates/gold_and_silver.page",
     parsers.parse_maybank, 2, 25),
    ("RHB", "https://www.rhbgroup.com/treasury-rates/precious-metal-exchange/index.html",
     parsers.parse_rhb, 3, 45),
    ("HSBC", "https://www.hsbc.com.my/investments/products/foreign-exchange/currency-rate/",
     parsers.parse_hsbc, 2, 25),
    ("Bank Islam", "https://www.bankislam.com/personal-banking/bank-islam-gold-account-biga-i/",
     parsers.parse_bank_islam, 2, 30),
    ("Bank Muamalat", "https://www.muamalat.com.my/gold-investment/muamalat-gold-i-account/",
     parsers.parse_muamalat, 2, 30),
    ("BSN", "https://www.bsn.com.my/page/BSNMyGoldAccount-i", parsers.parse_bsn, 3, 45),
    ("rates.my", "https://rates.my/gold-prices", parsers.parse_ratesmy, 3, 45),
]

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
SITE = "https://sekpinn.github.io/malaysia-gold-account-prices/"
log = logging.getLogger("scrape")


def source_error(exc: Exception) -> str:
    cause = exc.__cause__ or exc
    if isinstance(cause, urllib.error.URLError) and not isinstance(cause, urllib.error.HTTPError):
        cause = cause.reason
    if isinstance(cause, TimeoutError):
        return "Request timed out"
    if isinstance(cause, urllib.error.HTTPError):
        return f"HTTP {cause.code}"
    if isinstance(cause, parsers.LayoutChanged):
        return "Quote layout unrecognised"
    return "Source unavailable"


def collect() -> tuple[list[parsers.Quote], dict[str, str]]:
    quotes: list[parsers.Quote] = []
    failures: dict[str, str] = {}
    def read(source):
        name, url, parse, attempts, timeout = source
        try:
            return name, parse(fetch.get(url, attempts, timeout)), None
        except Exception as exc:
            error = source_error(exc)
            if name == "Maybank" and error == "Request timed out":
                try:
                    result = parse(fetch.browser_page(url))
                except (OSError, TimeoutError, subprocess.SubprocessError, parsers.LayoutChanged):
                    log.info("Maybank browser fallback could not read the public quote")
                else:
                    log.info("Maybank public quote loaded in the browser")
                    return name, result, None
            return name, [], error

    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        for name, result, error in pool.map(read, SOURCES):
            if error:
                log.warning("%s: %s", name, error)
                failures[name] = error
            else:
                quotes.extend(result)
                log.info("%s: %d quote(s)", name, len(result))
    return quotes, failures


def save(judged: list[choose.Judged], sess: str, stamp: str, reference: dict, failures: dict[str, str]) -> None:
    DATA.mkdir(exist_ok=True)
    prices = DATA / "prices.csv"
    new_file = not prices.exists()
    with prices.open("a", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        if new_file:
            writer.writerow(report.CSV_HEADER)
        writer.writerows(report.csv_rows(judged, sess, stamp))
    benchmark.append(DATA / "benchmark.csv", reference)
    latest = {"benchmark": reference, "run_at_myt": stamp, "session": sess, "summary": report.badge_summary(choose.used(judged)),
              "quotes": [dict(zip(report.CSV_HEADER[2:], row[2:]))
                         for row in report.csv_rows(judged, sess, stamp)]}
    latest["source_failures"] = failures
    if os.environ.get("GOLD_SCHEDULED_AT"):
        latest["scheduled_at_myt"] = os.environ["GOLD_SCHEDULED_AT"]
        latest["attempt"] = int(os.environ["GOLD_ATTEMPT"])
    (DATA / "latest.json").write_text(json.dumps(latest, indent=1), encoding="utf-8")
    with prices.open(encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    (ROOT / "feed.xml").write_text(report.feed_xml(rows, SITE), encoding="utf-8")
    with (DATA / "page.csv").open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=report.CSV_HEADER, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(report.page_rows(rows, date.fromisoformat(stamp[:10])))


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    if "--check-sources" in sys.argv:
        quotes, failures = collect()
        for quote in quotes:
            log.info("%s · %s · %s · buy RM%.4f/g · sell RM%.4f/g%s", quote.key, quote.source,
                     quote.quoted_at, quote.bank_sells, quote.bank_buys,
                     " · estimated" if quote.estimated else "")
        log.info("%d quotes from %d sources. %d source failures.", len(quotes),
                 len(SOURCES) - len(failures), len(failures))
        return 0 if quotes else 1
    now = datetime.now(timezone.utc)
    sess = os.environ.get("GOLD_SCHEDULED_SESSION") or report.session(now)
    stamp = now.astimezone(report.MYT).strftime("%Y-%m-%d %H:%M")
    if "--once-per-slot" in sys.argv and (DATA / "prices.csv").exists():
        with (DATA / "prices.csv").open(encoding="utf-8", newline="") as fh:
            if report.slot_logged(list(csv.DictReader(fh)), sess, now):
                log.info("The %s slot is already logged; this backup run has nothing to do.", sess)
                return 0
    with ThreadPoolExecutor(max_workers=1) as pool:
        pending = pool.submit(benchmark.observe, stamp, sess)
        quotes, failures = collect()
        reference = pending.result()
    if not quotes:
        log.error("No source could be read")
        telegram.send(f"Gold price log ({sess}): every source failed - check the GitHub Actions run.")
        return 1
    judged = choose.judge(quotes, now.astimezone(report.MYT).replace(tzinfo=None), sess)
    for j in judged:
        log.info("%-16s %-8s %9.2f  %-28s %s", j.quote.key, j.quote.source, j.quote.bank_sells,
                 j.quote.quoted_at[:28], j.status)
    if not choose.used(judged):
        log.error("No usable prices for this reading")
        return 1
    save(judged, sess, stamp, reference, failures)
    text = report.summary(choose.used(judged), report.SESSION_LABEL[sess] + " run", stamp, [f"{name}: {reason}" for name, reason in failures.items()]) + "\n" + SITE
    log.info("\n%s", text)
    try:
        telegram.send(text)
    except (TimeoutError, OSError):
        log.warning("Telegram notification unavailable")
    return 0


if __name__ == "__main__":
    sys.exit(main())
