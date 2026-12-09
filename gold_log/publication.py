"""Publish one trading day and seal each full reading to the owner's public key."""
import csv
import json
import os
import subprocess
import sys
import urllib.request
from datetime import datetime
from pathlib import Path

from . import choose, report

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
RELEASES = "https://api.github.com/repos/sekpinn/malaysia-gold-account-prices/releases"


def api(url, method="GET", payload=None):
    headers = {"User-Agent": "Gold-Sheet", "Accept": "application/vnd.github+json"}
    if os.environ.get("GH_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["GH_TOKEN"]
    body = json.dumps(payload).encode() if payload is not None else None
    request = urllib.request.Request(url, body, headers, method=method)
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def day(reading):
    return choose.slot_day(datetime.fromisoformat(reading["run_at_myt"]), reading["session"])


def current(readings, latest):
    slots = {r["session"]: r for r in readings if day(r) == day(latest)}
    slots[latest["session"]] = latest
    return sorted(slots.values(), key=lambda r: r["run_at_myt"])


def prepare():
    release = api(RELEASES + "/tags/current-readings")
    readings = json.loads(release["body"])["readings"]
    with (DATA / "prices.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=report.CSV_HEADER)
        writer.writeheader()
        for r in readings:
            for q in r["quotes"]:
                writer.writerow(dict(q, run_at_myt=r["run_at_myt"], session=r["session"]))


def seal():
    path = DATA / "latest.json"
    reading = json.loads(path.read_text(encoding="utf-8"))
    stamp = datetime.fromisoformat(reading["run_at_myt"])
    folder = ROOT / "archive" / stamp.strftime("%Y-%m")
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / (stamp.strftime("%Y%m%d-%H%M") + "-" + reading["session"] + ".cms")
    subprocess.run(["openssl", "cms", "-encrypt", "-binary", "-aes-256-gcm", "-outform", "DER",
                    "-in", str(path), "-out", str(out), str(ROOT / "archive-public.pem")], check=True)
    health = DATA / "health.json"
    seen = json.loads(health.read_text()) if health.exists() else {}
    for q in reading["quotes"]:
        for check, valid in (("official", q["source"] == "official"), ("used", q["status"] == "used")):
            if valid:
                seen.setdefault(q["key"], {})[check] = stamp.date().isoformat()
    health.write_text(json.dumps(seen, sort_keys=True, indent=1) + "\n")


def publish():
    latest = json.loads((DATA / "latest.json").read_text(encoding="utf-8"))
    release = api(RELEASES + "/tags/current-readings")
    previous = json.loads(release["body"])["readings"]
    if previous and max(r["run_at_myt"] for r in previous) > latest["run_at_myt"]:
        raise ValueError("A newer reading is already published")
    body = json.dumps({"readings": current(previous, latest)}, separators=(",", ":"))
    api(RELEASES + "/" + str(release["id"]), "PATCH", {"body": body})


if __name__ == "__main__":
    {"prepare": prepare, "seal": seal, "publish": publish}[sys.argv[1]]()
