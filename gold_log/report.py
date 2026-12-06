"""Session naming, CSV rows and the short Telegram summary."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from .parsers import Quote

MYT = timezone(timedelta(hours=8))

CSV_HEADER = [
    "run_at_myt", "session", "key", "provider", "product", "source",
    "bank_sells_rm_g", "bank_buys_rm_g", "spread_pct", "quoted_at", "estimated", "after_hours",
]


def session(run_at: datetime) -> str:
    """am = 06:00-11:59 MYT, afternoon = 12:00-17:59, overnight = the rest."""
    hour = run_at.astimezone(MYT).hour
    if 6 <= hour < 12:
        return "am"
    if 12 <= hour < 18:
        return "afternoon"
    return "overnight"


def csv_rows(quotes: list[Quote], sess: str, stamp: str) -> list[list[str]]:
    return [
        [stamp, sess, q.key, q.provider, q.product, q.source, f"{q.bank_sells:.4f}",
         f"{q.bank_buys:.4f}", f"{q.spread_pct:.3f}", q.quoted_at, str(q.estimated).lower(),
         str(q.after_hours).lower()]
        for q in quotes
    ]


def comparable(quotes: list[Quote]) -> list[Quote]:
    """One quote per account, cheapest first: skip estimates and after-hours prices,
    and prefer a bank's own page over the aggregator."""
    best: dict[str, Quote] = {}
    for q in quotes:
        if q.estimated or q.after_hours:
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
            lines.append(f"{n}. {q.label}: {gap} (spread {q.spread_pct:.1f}%)")
        by_key = {q.key: q for q in ranked}
        if "cimb" in by_key and "uob" in by_key:
            gap = (by_key["cimb"].bank_sells / by_key["uob"].bank_sells - 1) * 100
            lines.append(f"CIMB vs UOB: {gap:+.2f}%")
    else:
        lines.append("No comparable daytime prices this run.")
    if any(q.key == "cimb" and q.after_hours for q in quotes):
        lines.append("CIMB is on after-hours pricing (spread >= RM10/g), so it is left out.")
    if failures:
        lines.append("Could not read: " + ", ".join(failures))
    return "\n".join(lines)
