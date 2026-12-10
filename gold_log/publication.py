"""Publish one trading day and seal each full reading to the owner's public key."""
import csv
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime
from pathlib import Path

from . import benchmark, choose, report

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
RELEASES = "https://api.github.com/repos/sekpinn/malaysia-gold-account-prices/releases"


def api(url, method="GET", payload=None):
    headers = {"User-Agent": "Gold-Sheet", "Accept": "application/vnd.github+json"}
    if os.environ.get("GH_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["GH_TOKEN"]
    body = json.dumps(payload).encode() if payload is not None else None
    request = urllib.request.Request(url, body, headers, method=method)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return json.load(response)
        except urllib.error.HTTPError as exc:
            if exc.code not in (429, 500, 502, 503, 504) or attempt == 3:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == 3:
                raise
        time.sleep(2 ** attempt)


def day(reading):
    return choose.slot_day(datetime.fromisoformat(reading["run_at_myt"]), reading["session"])


def current(readings, latest):
    slots = {r["session"]: r for r in readings if day(r) == day(latest)}
    slots[latest["session"]] = latest
    return sorted(slots.values(), key=lambda r: r["run_at_myt"])


def prepare():
    release = api(RELEASES + "/tags/current-readings")
    readings = json.loads(release["body"])["readings"]
    for reading in readings:
        record_reading(reading)
    with (DATA / "current-check.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=report.CSV_HEADER)
        writer.writeheader()
        for r in readings:
            for q in r["quotes"]:
                writer.writerow(dict(q, run_at_myt=r["run_at_myt"], session=r["session"]))


def seal():
    path = DATA / "latest.json"
    reading = json.loads(path.read_text(encoding="utf-8"))
    record_reading(reading)


def record_reading(reading):
    seal_reading(reading)
    publish_history(reading)


def append_reading(path, fields, reading, rows):
    # Both files get their own duplicate check so an interrupted write can be retried.
    with path.open(encoding="utf-8", newline="") as file:
        if any(row["run_at_myt"] == reading["run_at_myt"] and row["session"] == reading["session"]
               for row in csv.DictReader(file)):
            return
    temporary = path.with_suffix(".tmp")
    with path.open("rb") as original, temporary.open("wb") as updated:
        shutil.copyfileobj(original, updated)
    with temporary.open("a", encoding="utf-8", newline="") as file:
        csv.DictWriter(file, fieldnames=fields, lineterminator="\n").writerows(rows)
    temporary.replace(path)


def publish_history(reading):
    history = ROOT / "history"
    if not history.exists():
        return
    stamp = {"run_at_myt": reading["run_at_myt"], "session": reading["session"]}
    rows = [dict(quote, **stamp) for quote in reading["quotes"]]
    bank_path = history / "bank-prices.csv"
    gold_path = history / "gold-benchmark.csv"
    append_reading(bank_path, report.CSV_HEADER, reading, rows)
    verify_saved(bank_path, report.CSV_HEADER, stamp, rows)
    if reading.get("benchmark"):
        reference = [reading["benchmark"]]
        append_reading(gold_path, benchmark.FIELDS, reading, reference)
        verify_saved(gold_path, benchmark.FIELDS, stamp, reference)


def verify_saved(path, fields, stamp, expected):
    with path.open(encoding="utf-8", newline="") as file:
        saved = [row for row in csv.DictReader(file)
                 if all(row[key] == value for key, value in stamp.items())]
    def contents(rows):
        return Counter(tuple(row.get(field, "") for field in fields) for row in rows)
    if contents(saved) != contents(expected):
        raise ValueError(f"{path.name} differs from the saved reading for {stamp['run_at_myt']}")


def seal_reading(reading):
    stamp = datetime.fromisoformat(reading["run_at_myt"])
    folder = ROOT / "archive" / stamp.strftime("%Y-%m")
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / (stamp.strftime("%Y%m%d-%H%M") + "-" + reading["session"] + ".cms")
    if out.exists():
        return
    temporary = out.with_suffix(".tmp")
    subprocess.run(["openssl", "cms", "-encrypt", "-binary", "-aes-256-gcm", "-outform", "DER",
                    "-out", str(temporary), str(ROOT / "archive-public.pem")],
                   input=json.dumps(reading, separators=(",", ":")).encode(), check=True)
    temporary.replace(out)
    health = DATA / "health.json"
    seen = json.loads(health.read_text()) if health.exists() else {}
    for q in reading["quotes"]:
        for check, valid in (("official", q["source"] == "official"), ("used", q["status"] == "used")):
            if valid:
                checks = seen.setdefault(q["key"], {})
                checks[check] = max(checks.get(check, ""), stamp.date().isoformat())
    health.write_text(json.dumps(seen, sort_keys=True, indent=1) + "\n")


def publish():
    latest = json.loads((DATA / "latest.json").read_text(encoding="utf-8"))
    release = api(RELEASES + "/tags/current-readings")
    previous = json.loads(release["body"])["readings"]
    if previous and max(r["run_at_myt"] for r in previous) > latest["run_at_myt"]:
        raise ValueError("A newer reading is already published")
    readings = current(previous, latest)
    if previous != readings:
        body = json.dumps({"readings": readings}, separators=(",", ":"))
        updated = api(RELEASES + "/" + str(release["id"]), "PATCH", {"body": body})
        if updated["body"] != body:
            raise RuntimeError("GitHub did not confirm the published snapshot")


if __name__ == "__main__":
    {"prepare": prepare, "seal": seal, "publish": publish}[sys.argv[1]]()
