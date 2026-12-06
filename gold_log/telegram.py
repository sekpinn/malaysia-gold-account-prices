"""Optional Telegram message. Does nothing unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set."""
from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.request

log = logging.getLogger(__name__)


def send(text: str) -> bool:
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not token or not chat:
        log.info("Telegram not configured; skipping message")
        return False
    body = json.dumps({"chat_id": chat, "text": text[:4000], "disable_web_page_preview": True})
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage",
                                 data=body.encode(), headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status == 200
    except urllib.error.HTTPError as exc:  # never log the URL: it contains the token
        log.warning("Telegram send failed: HTTP %s", exc.code)
    except urllib.error.URLError as exc:
        log.warning("Telegram send failed: %s", type(exc.reason).__name__)
    return False
