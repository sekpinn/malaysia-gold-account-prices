"""Network: download a page.

Some bank servers send an incomplete certificate chain (cimb.com.my omits its issuing CA).
For those, retry with the missing public intermediates in certs/ added to the normal trust
store. Verification stays on: the chain must still reach a trusted root.
"""
from __future__ import annotations

import shutil
import ssl
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")
TIMEOUT = 45
CERTS = Path(__file__).resolve().parents[1] / "certs"


def extra_intermediates_context() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    pems = sorted(CERTS.glob("*.pem"))
    if not pems:
        raise RuntimeError(f"no intermediate certificates in {CERTS}")
    for pem in pems:
        ctx.load_verify_locations(cafile=str(pem))
    return ctx


def _open(url: str, ctx: ssl.SSLContext | None, timeout: int = TIMEOUT) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,text/csv,*/*",
                                               "Accept-Language": "en-MY,en;q=0.9"})
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        return resp.read().decode("utf-8", "replace")


def get(url: str, attempts: int = 3, timeout: int = TIMEOUT) -> str:
    ctx: ssl.SSLContext | None = None
    last: Exception | None = None
    for n in range(attempts):
        try:
            return _open(url, ctx, timeout)
        except urllib.error.URLError as exc:
            if isinstance(exc.reason, ssl.SSLCertVerificationError) and ctx is None:
                ctx = extra_intermediates_context()
                continue  # retry at once with the bundled intermediates
            last = exc
        except (TimeoutError, ConnectionError) as exc:
            last = exc
        if n + 1 < attempts:
            time.sleep(3 * (n + 1))
    raise RuntimeError(f"{type(last).__name__}: {last}") from last

def browser_page(url: str, timeout: int = 25) -> str:
    """Read an ordinary public page with the runner's browser after an HTTP timeout."""
    browser = shutil.which("google-chrome") or shutil.which("chromium")
    if browser is None:
        raise FileNotFoundError("Chrome or Chromium unavailable")
    result = subprocess.run([browser, "--headless", "--dump-dom", "--disable-gpu",
                             f"--timeout={(timeout - 3) * 1000}", url],
                            capture_output=True, timeout=timeout, check=True)
    return result.stdout.decode("utf-8", "replace")
