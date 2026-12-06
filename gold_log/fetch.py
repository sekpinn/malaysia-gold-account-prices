"""Network: download a page, with a curl fallback for servers that send an incomplete certificate chain."""
from __future__ import annotations

import shutil
import ssl
import subprocess
import time
import urllib.error
import urllib.request

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")
TIMEOUT = 45


def _urllib_get(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,text/csv,*/*"})
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        return resp.read().decode("utf-8", "replace")


def _curl_get(url: str) -> str:
    curl = shutil.which("curl")
    if not curl:
        raise RuntimeError("curl not available for fallback")
    done = subprocess.run([curl, "-sSL", "--max-time", str(TIMEOUT), "-A", UA, url],
                          capture_output=True, check=True, timeout=TIMEOUT + 10)
    return done.stdout.decode("utf-8", "replace")


def get(url: str, attempts: int = 3) -> str:
    last: Exception | None = None
    for n in range(attempts):
        try:
            return _urllib_get(url)
        except urllib.error.URLError as exc:
            if isinstance(exc.reason, ssl.SSLCertVerificationError):
                return _curl_get(url)
            last = exc
        except (TimeoutError, ConnectionError) as exc:
            last = exc
        time.sleep(3 * (n + 1))
    raise RuntimeError(f"{type(last).__name__}: {last}") from last
