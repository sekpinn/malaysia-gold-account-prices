"""Print what has gone quiet in the log (Markdown lines), or nothing when all is well."""
from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from gold_log import health, report

ROOT = Path(__file__).resolve().parent

if __name__ == "__main__":
    seen = json.loads((ROOT / "data" / "health.json").read_text())
    rows = [{"key": key, "run_at_myt": day, "source": check, "status": check}
            for key, checks in seen.items() for check, day in checks.items()]
    found = health.problems(rows, datetime.now(report.MYT).date())
    if found:
        print("The gold price log has gone quiet for these accounts:\n")
        print("\n".join(found))
        print("\nThis issue closes itself once prices come through again. Run log: see the Actions tab.")
