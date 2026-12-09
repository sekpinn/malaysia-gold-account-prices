"""Is the log still collecting? Lists what has gone quiet, so a broken page is noticed within a week.

Banks do not reprice on weekends and public holidays, so an account is only reported after
QUIET_DAYS with no counted price, or a bank's own page after QUIET_DAYS with nothing read from it.
"""
from __future__ import annotations

from datetime import date, timedelta

ACCOUNTS = {
    "uob": "UOB", "cimb": "CIMB eGIA", "public-bank": "Public Bank", "rhb": "RHB Paper Gold",
    "rhb-igold": "RHB iGold", "maybank": "Maybank GIA", "maybank-miga-i": "Maybank MIGA-i",
    "muamalat": "Muamalat Gold-i", "easigold": "Muamalat EasiGold",
    "hsbc": "HSBC Gold Account",
    "bsn": "BSN", "bank-islam": "Bank Islam",
}
NO_BANK_PAGE = {"maybank", "maybank-miga-i"}  # Maybank's page refuses GitHub's servers; rates.my covers it
QUIET_DAYS = 7


def _last_day(rows: list[dict], key: str, official_only: bool) -> date | None:
    days = [r["run_at_myt"][:10] for r in rows if r["key"] == key and
            (r["source"] == "official" if official_only else r.get("status") == "used")]
    return date.fromisoformat(max(days)) if days else None


def _since(day: date | None) -> str:
    return f"since {day.day} {day:%b %Y}" if day else "ever"


def problems(rows: list[dict], today: date) -> list[str]:
    """One line per account that has gone quiet; empty when all is well."""
    cutoff = today - timedelta(days=QUIET_DAYS)
    out: list[str] = []
    for key, name in ACCOUNTS.items():
        counted = _last_day(rows, key, official_only=False)
        if counted is None or counted < cutoff:
            out.append(f"- **{name}**: no price counted {_since(counted)}. Its page or rates.my may have changed.")
            continue
        if key in NO_BANK_PAGE:
            continue
        page = _last_day(rows, key, official_only=True)
        if page is None or page < cutoff:
            out.append(f"- **{name}**: its bank page has not been read {_since(page)}; "
                       "rates.my is covering it for now, but the page reader needs a look.")
    return out
