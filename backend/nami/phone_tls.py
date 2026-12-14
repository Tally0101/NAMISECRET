"""HTTPS for the phone page through Tailscale (needed for notifications: browsers only allow push on HTTPS).

Steps for the player (shown in 📱 on the PC, docs/PHONE.md):
  1. Install Tailscale on the PC and the phone, signed in to the same account.
  2. Tailscale admin console -> DNS: turn on MagicDNS, then "Enable HTTPS". That publishes the
     PC's name (like desktop-1.tail1234.ts.net) in the public Certificate Transparency log, so the
     PC's name shouldn't contain anything private.
  3. Press "Use HTTPS" in NAMI. It runs `tailscale cert --cert-file ... --key-file ... <name>`
     (checked against cmd/tailscale/cli/cert.go on 2026-12-14), keeps the files in data/phone/tls/,
     and restarts the phone server with them.
Certificates are Let's Encrypt, 90 days. Files made by `tailscale cert` aren't renewed by Tailscale,
so NAMI re-runs it when fewer than RENEW_DAYS are left (checked at start and once a day).
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
import time
from collections.abc import Callable
from pathlib import Path

RENEW_DAYS = 30
WINDOWS_TAILSCALE = Path(r"C:\Program Files\Tailscale\tailscale.exe")


class TlsError(RuntimeError):
    pass


def find_tailscale() -> str | None:
    found = shutil.which("tailscale")
    if found:
        return found
    if sys.platform == "win32" and WINDOWS_TAILSCALE.is_file():
        return str(WINDOWS_TAILSCALE)
    return None


Runner = Callable[[list[str]], subprocess.CompletedProcess]


def _run(args: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, text=True, timeout=90, check=False,
                          creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


class PhoneTls:
    def __init__(self, root: Path, *, run: Runner = _run, find: Callable[[], str | None] = find_tailscale,
                 clock: Callable[[], float] = time.time):
        self.dir = Path(root) / "tls"
        self.run = run
        self.find = find
        self.clock = clock

    @property
    def cert(self) -> Path:
        return self.dir / "phone.crt"

    @property
    def key(self) -> Path:
        return self.dir / "phone.key"

    def _meta(self) -> dict:
        try:
            return json.loads((self.dir / "tls.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    @property
    def enabled(self) -> bool:
        return bool(self._meta().get("on")) and self.cert.is_file() and self.key.is_file()

    @property
    def name(self) -> str | None:
        return self._meta().get("name")

    def files(self) -> tuple[str, str] | None:
        return (str(self.cert), str(self.key)) if self.enabled else None

    def expires_at(self) -> float | None:
        try:
            from cryptography import x509

            c = x509.load_pem_x509_certificate(self.cert.read_bytes())
        except (OSError, ValueError):
            return None
        return c.not_valid_after_utc.timestamp()

    def needs_renewal(self) -> bool:
        exp = self.expires_at()
        return exp is None or exp - self.clock() < RENEW_DAYS * 86400

    def domain(self) -> str:
        exe = self.find()
        if not exe:
            raise TlsError("Tailscale isn't installed on this PC. Get it from tailscale.com/download, sign in, "
                           "then try again.")
        r = self.run([exe, "status", "--json"])
        if r.returncode != 0:
            raise TlsError("Tailscale isn't running or isn't signed in on this PC.")
        try:
            st = json.loads(r.stdout)
        except ValueError as e:
            raise TlsError("Couldn't read Tailscale's status.") from e
        domains = [d for d in (st.get("CertDomains") or []) if isinstance(d, str) and d.endswith(".ts.net")]
        if not domains:
            raise TlsError("HTTPS isn't enabled for your tailnet yet: in the Tailscale admin console open DNS, "
                           "turn on MagicDNS and press 'Enable HTTPS', then try again.")
        return domains[0].rstrip(".")

    def make(self) -> str:
        """Get (or renew) the certificate. Returns the HTTPS name."""
        name = self.domain()
        exe = self.find()
        assert exe
        self.dir.mkdir(parents=True, exist_ok=True)
        r = self.run([exe, "cert", "--cert-file", str(self.cert), "--key-file", str(self.key), name])
        if r.returncode != 0 or not self.cert.is_file():
            msg = (r.stderr or r.stdout or "").strip().splitlines()[-1:] or ["unknown error"]
            hint = " On Windows, Tailscale may need NAMI to run as the same user that signed in to Tailscale."
            raise TlsError(f"tailscale cert failed: {msg[0][:200]}.{hint}")
        (self.dir / "tls.json").write_text(json.dumps({"on": True, "name": name, "made_at": self.clock()}),
                                           encoding="utf-8")
        return name

    def turn_off(self) -> None:
        meta = self._meta()
        meta["on"] = False
        if self.dir.is_dir():
            (self.dir / "tls.json").write_text(json.dumps(meta), encoding="utf-8")

    def renew_if_due(self) -> bool:
        """True when a new certificate was fetched (the server must restart to use it)."""
        if not self.enabled or not self.needs_renewal():
            return False
        try:
            self.make()
        except TlsError:
            return False
        return True
