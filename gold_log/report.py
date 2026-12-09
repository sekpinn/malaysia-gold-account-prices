"""Session naming, CSV rows and the short Telegram summary."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from .choose import Judged
from .parsers import Quote

MYT = timezone(timedelta(hours=8))

CSV_HEADER = [
    "run_at_myt", "session", "key", "provider", "product", "source",
    "bank_sells_rm_g", "bank_buys_rm_g", "spread_pct", "quoted_at", "estimated", "after_hours",
    "price_time_myt", "status",
]


def session(run_at: datetime) -> str:
    """Name a run by its schedule slot (11:35, 16:00, 22:00 MYT), so a late start keeps its name:
    am = 06:00-15:29 MYT, afternoon = 15:30-21:29, overnight = 21:30-05:59."""
    local = run_at.astimezone(MYT)
    minutes = local.hour * 60 + local.minute
    if 6 * 60 <= minutes < 15 * 60 + 30:
        return "am"
    if 15 * 60 + 30 <= minutes < 21 * 60 + 30:
        return "afternoon"
    return "overnight"


def slot_logged(rows: list[dict], sess: str, now: datetime) -> bool:
    """True if `sess` already has a row from the last 12 hours. Backup runs use this to do nothing
    when the main run for their slot worked (12 h is shorter than the gap to the same slot next day)."""
    local = now.astimezone(MYT).replace(tzinfo=None)
    for row in reversed(rows):
        at = datetime.strptime(row["run_at_myt"], "%Y-%m-%d %H:%M")
        if (local - at).total_seconds() > 12 * 3600:
            return False
        if row["session"] == sess:
            return True
    return False


def csv_rows(judged: list[Judged], sess: str, stamp: str) -> list[list[str]]:
    def source_time(j: Judged) -> str:
        if j.when is None:
            return ""
        return j.when.date().isoformat() if j.quote.date_only else j.when.strftime("%Y-%m-%d %H:%M")

    return [
        [stamp, sess, j.quote.key, j.quote.provider, j.quote.product, j.quote.source,
         f"{j.quote.bank_sells:.4f}", f"{j.quote.bank_buys:.4f}", f"{j.quote.spread_pct:.3f}",
         j.quote.quoted_at, str(j.quote.estimated).lower(), str(j.quote.after_hours).lower(),
         source_time(j), j.status]
        for j in judged
    ]


def comparable(quotes: list[Quote]) -> list[Quote]:
    """One quote per account, cheapest first: skip estimates and prefer a bank's own page.
    After-hours prices stay in: at 10pm the evening rate is what a customer actually pays."""
    best: dict[str, Quote] = {}
    for q in quotes:
        if q.estimated:
            continue
        held = best.get(q.key)
        if held is None or (held.source != "official" and q.source == "official"):
            best[q.key] = q
    return sorted(best.values(), key=lambda q: q.bank_sells)


def summary(quotes: list[Quote], sess: str, stamp: str, failures: list[str] | None = None) -> str:
    ranked = comparable(quotes)
    lines = [f"Gold buy price ({sess}, {stamp} MYT)", "% above the cheapest account:"]
    if ranked:
        floor = ranked[0].bank_sells
        for n, q in enumerate(ranked, 1):
            gap = "cheapest" if n == 1 else f"+{(q.bank_sells / floor - 1) * 100:.2f}%"
            evening = ", evening rate" if q.after_hours else ""
            lines.append(f"{n}. {q.label}: {gap} (spread {q.spread_pct:.1f}%{evening})")
        payouts = sorted(ranked, key=lambda q: q.bank_buys, reverse=True)
        best = payouts[0].bank_buys
        lines.append("Sell gold · highest payout first (RM/g)")
        for q in payouts:
            gap = (best - q.bank_buys) / best * 100
            lines.append(f"{q.label}: RM{q.bank_buys:.2f} ({gap:.2f}% below best)")
        by_key = {q.key: q for q in ranked}
        if "cimb" in by_key and "uob" in by_key:
            gap = (by_key["cimb"].bank_sells / by_key["uob"].bank_sells - 1) * 100
            lines.append(f"CIMB vs UOB: {gap:+.2f}% to buy")
            sell_gap = (by_key["cimb"].bank_buys / by_key["uob"].bank_buys - 1) * 100
            lines.append(f"CIMB vs UOB: {sell_gap:+.2f}% on sale")
    else:
        lines.append("No prices from today at this run.")
    if failures:
        lines.append("Could not read: " + ", ".join(failures))
    return "\n".join(lines)


SESSION_LABEL = {"am": "11:35am", "afternoon": "4pm", "overnight": "10pm"}


def badge_summary(quotes: list[Quote]) -> dict[str, str]:
    """Short strings for README badges (shields.io reads them from latest.json)."""
    ranked = comparable(quotes)
    out = {"cheapest": f"{ranked[0].label} RM{ranked[0].bank_sells:.2f}" if ranked else "n/a"}
    highest = max(ranked, key=lambda q: q.bank_buys, default=None)
    out["highest_buyback"] = f"{highest.label} RM{highest.bank_buys:.2f}" if highest else "n/a"
    by_key = {q.key: q for q in ranked}
    if "cimb" in by_key and "uob" in by_key:
        out["cimb_vs_uob"] = f"{(by_key['cimb'].bank_sells / by_key['uob'].bank_sells - 1) * 100:+.2f}%"
    else:
        out["cimb_vs_uob"] = "n/a"
    return out


def _quotes_from_rows(rows: list[dict]) -> list[Quote]:
    rows = [r for r in rows if r.get("status", "used") == "used"]
    return [Quote(r["key"], (r["product"] if r["provider"] == "Bank Muamalat" else r["provider"]) + (" MIGA-i" if r["key"].endswith("miga-i") else ""),
                  r["provider"], r["product"], r["source"], float(r["bank_sells_rm_g"]),
                  float(r["bank_buys_rm_g"]), r["quoted_at"], r["estimated"] == "true",
                  r["after_hours"] == "true") for r in rows]


def feed_xml(rows: list[dict], site: str, limit: int = 60) -> str:
    """RSS 2.0: one item per run, newest first."""
    from email.utils import format_datetime
    from xml.sax.saxutils import escape

    runs: dict[str, list[dict]] = {}
    for r in rows:
        runs.setdefault(r["run_at_myt"], []).append(r)
    items = []
    for stamp in sorted(runs, reverse=True)[:limit]:
        group = runs[stamp]
        quotes = _quotes_from_rows(group)
        ranked = comparable(quotes)
        sess = group[0]["session"]
        when = datetime.strptime(stamp, "%Y-%m-%d %H:%M").replace(tzinfo=MYT)
        head = f"{ranked[0].label} cheapest at RM{ranked[0].bank_sells:.2f}" if ranked else "no prices from today"
        title = f"{SESSION_LABEL.get(sess, sess)} run, {when:%d %b %Y}: {head}"
        items.append(
            f"<item><title>{escape(title)}</title><link>{escape(site)}</link>"
            f"<guid isPermaLink=\"false\">gold-{escape(stamp)}</guid>"
            f"<pubDate>{format_datetime(when)}</pubDate>"
            f"<description>{escape(summary(quotes, SESSION_LABEL.get(sess, sess), stamp))}</description></item>")
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>'
            "<title>Malaysia gold account prices</title>"
            f"<link>{escape(site)}</link>"
            "<description>Which Malaysian bank gold account is cheapest, at 11:35am, 4pm and 10pm daily.</description>"
            + "".join(items) + "</channel></rss>\n")


def page_rows(rows: list[dict], today: date) -> list[dict]:
    """The web page's data: every counted price, plus every row of the last two days.

    The full log grows about 3 MB a year; this keeps what the page loads to about half of that.
    """
    recent = (today - timedelta(days=1)).isoformat()
    return [r for r in rows if r.get("status") == "used" or r["run_at_myt"][:10] >= recent]
