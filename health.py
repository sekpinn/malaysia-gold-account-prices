"""Print what has gone quiet in the log (Markdown lines), or nothing when all is well."""
from __future__ import annotations

import csv
from datetime import datetime
from pathlib import Path

from gold_log import health, report

ROOT = Path(__file__).resolve().parent

if __name__ == "__main__":
    with (ROOT / "data" / "prices.csv").open(encoding="utf-8", newline="") as fh:
        rows = list(csv.DictReader(fh))
    found = health.problems(rows, datetime.now(report.MYT).date())
    if found:
        print("The gold price log has gone quiet for these accounts:\n")
        print("\n".join(found))
        print("\nThis issue closes itself once prices come through again. Run log: see the Actions tab.")
