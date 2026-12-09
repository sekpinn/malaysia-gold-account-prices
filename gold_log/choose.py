"""Decide which price counts for each account at a run.

The log exists to compare three readings a day (11:35, 16:00, 22:00 MYT), so a price only counts if it
was in force on that day:

1. Every source is read. A bank's own page states when its price was set; rates.my states only when it
   last checked, so the bank's page is the source of truth and rates.my is a cross-check.
2. A bank page price counts if it was set on the run's day (a late 22:00 run after midnight still
   belongs to the evening before). Older prices are kept in the CSV as "stale" and never compared.
3. rates.my is used only when the bank's page could not be read, or is stale while rates.my shows a
   different (so newer) price. It must be checked within the last 3 hours and not marked estimated.
4. When both have a fresh price, the bank's page is used and rates.my is recorded as "agrees" or
   "differs" (more than 0.1% apart).
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from .parsers import Quote

MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
AGREE_PCT = 0.1
RATESMY_MAX_AGE = timedelta(hours=3)
STATUSES = ("used", "agrees", "differs", "stale", "estimated")


@dataclass(frozen=True)
class Judged:
    quote: Quote
    when: datetime | None  # price time as MYT wall-clock time, if the text could be read
    status: str


def quoted_time(text: str) -> datetime | None:
    """Read the many ways sources write a time ("07/12/2026 09:26", "10:10 am, 7 Dec 2026", ...)."""
    s = str(text)
    slash = re.search(r"(\d{1,2})/(\d{1,2})/(\d{4})", s)
    words = re.search(r"(\d{1,2})\s+([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{4})", s)
    if slash:
        day, month, year = int(slash[1]), int(slash[2]), int(slash[3])
    elif words and words[2].lower() in MONTHS:
        day, month, year = int(words[1]), MONTHS[words[2].lower()], int(words[3])
    else:
        return None
    rest = s.replace(slash[0] if slash else words[0], " ")
    tm = re.search(r"(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([AaPp])\.?[Mm]?\b", rest) or \
        re.search(r"(\d{1,2})[:.](\d{2})(?::\d{2})?", rest)
    hour = minute = 0
    if tm:
        hour, minute = int(tm[1]), int(tm[2])
        ampm = tm[3].lower() if tm.lastindex and tm.lastindex >= 3 and tm[3] else ""
        if ampm == "p" and hour < 12:
            hour += 12
        if ampm == "a" and hour == 12:
            hour = 0
    try:
        return datetime(year, month, day, hour, minute)
    except ValueError:
        return None


def slot_day(run_local: datetime, sess: str) -> date:
    """The day a run reports on: an overnight run that starts after midnight belongs to the day before."""
    if sess == "overnight" and run_local.hour < 6:
        return (run_local - timedelta(days=1)).date()
    return run_local.date()


def is_fresh(when: datetime | None, run_local: datetime, sess: str) -> bool:
    if when is None or when > run_local + timedelta(minutes=15):
        return False
    return when.date() == slot_day(run_local, sess) or run_local - when <= timedelta(hours=6)


def _noon_fix(when: datetime | None, text: str, run_local: datetime) -> datetime | None:
    """Some pages write noon as "12:00 AM". Seen between noon and 2pm on the same day, it means noon."""
    if (when and when.hour == 0 and re.search(r"\b12[:.]\d{2}(?::\d{2})?\s*A", text, re.I)
            and when.date() == run_local.date() and 12 <= run_local.hour < 14):
        return when.replace(hour=12)
    return when


def _differs(a: Quote, b: Quote) -> bool:
    return max(abs(a.bank_sells / b.bank_sells - 1), abs(a.bank_buys / b.bank_buys - 1)) * 100 > AGREE_PCT


def judge(quotes: list[Quote], run_local: datetime, sess: str) -> list[Judged]:
    """Give every quote a status; exactly one quote per account (at most) is "used"."""
    when = {id(q): _noon_fix(quoted_time(q.quoted_at), q.quoted_at, run_local) for q in quotes}
    official = {q.key: q for q in quotes if q.source == "official"}
    out: list[Judged] = []
    for q in quotes:
        t = when[id(q)]
        if q.source == "official":
            fresh = (t is not None and t.date() == slot_day(run_local, sess)
                     if q.date_only else is_fresh(t, run_local, sess))
            status = "used" if fresh else "stale"
        elif q.estimated:
            status = "estimated"
        else:
            bank = official.get(q.key)
            recent = t is not None and is_fresh(t, run_local, sess) and run_local - t <= RATESMY_MAX_AGE
            if not recent:
                status = "stale"
            elif bank is None:
                status = "used"
            elif is_fresh(when[id(bank)], run_local, sess):
                status = "differs" if _differs(q, bank) else "agrees"
            else:  # the bank's page is old: rates.my only counts if it shows a different, newer price
                status = "used" if _differs(q, bank) else "stale"
        out.append(Judged(q, t, status))
    return out


def used(rows: list[Judged]) -> list[Quote]:
    """The quote that counts for each account, cheapest first."""
    return sorted((r.quote for r in rows if r.status == "used"), key=lambda q: q.bank_sells)
