"""One MYR/gram reference per bank reading, using free, keyless feeds."""
import csv
import json
import logging
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path

from . import fetch

GOLD = "https://api.gold-api.com/price/XAU"
FX = "https://api.frankfurter.dev/v2/rate/USD/MYR?providers=ECB"
GRAMS_PER_TROY_OUNCE = Decimal("31.1034768")
FIELDS = ("run_at_myt", "session", "observed_at_utc", "status", "myr_per_gram",
          "gold_usd_oz", "gold_asof_utc", "usd_myr", "fx_date", "gold_source", "fx_source")


def observe(stamp, session, get=fetch.get):
    row = dict.fromkeys(FIELDS, "")
    row.update(run_at_myt=stamp, session=session, status="unavailable", gold_source=GOLD, fx_source=FX)
    try:
        gold = json.loads(get(GOLD, attempts=2, timeout=8))
        fx = json.loads(get(FX, attempts=2, timeout=8))
        if (gold["symbol"], gold["currency"], fx["base"], fx["quote"]) != ("XAU", "USD", "USD", "MYR"):
            raise ValueError("unexpected benchmark units")
        gold_time = datetime.fromisoformat(gold["updatedAt"].replace("Z", "+00:00"))
        if gold_time.tzinfo is None:
            raise ValueError("missing gold time zone")
        fx_day = date.fromisoformat(fx["date"])
        spot, rate = Decimal(str(gold["price"])), Decimal(str(fx["rate"]))
        if not all(x.is_finite() and x > 0 for x in (spot, rate)):
            raise ValueError("invalid benchmark price")
        row.update(status="available", gold_usd_oz=str(spot), usd_myr=str(rate),
                   gold_asof_utc=gold_time.astimezone(timezone.utc).isoformat(), fx_date=fx_day.isoformat(),
                   myr_per_gram=f"{spot * rate / GRAMS_PER_TROY_OUNCE:.6f}")
    except Exception as exc:
        logging.warning("Gold reference unavailable: %s", exc)
    row["observed_at_utc"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    return row


def append(path: Path, row):
    with path.open("a", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=FIELDS)
        if file.tell() == 0:
            writer.writeheader()
        writer.writerow(row)
