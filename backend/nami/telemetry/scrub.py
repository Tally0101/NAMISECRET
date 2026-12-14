"""Remove personal data from text that leaves the PC (crash reports, copied diagnostics).

Replaces Windows/macOS/Linux user folders, e-mail addresses, API-key-shaped strings and
Discord-style long ids. Used by crash.py (Sentry before_send) and the "Copy diagnostics" button.
"""

from __future__ import annotations

import re
from typing import Any

_RULES: list[tuple[re.Pattern[str], str]] = [
    # C:\Users\<name>\..., C:/Users/<name>/..., also escaped backslashes in JSON
    (re.compile(r"(?i)([a-z]:(?:\\\\|\\|/)(?:users|documents and settings)(?:\\\\|\\|/))[^\\/:*?\"<>|\r\n]+"), r"\1~"),
    (re.compile(r"(/(?:home|Users)/)[^/\s\"']+"), r"\1~"),
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "<email>"),
    # sk-..., sk-ant-..., nvapi-..., ek_..., xi-..., Bearer tokens, NAMI licence keys, Discord bot tokens
    (re.compile(r"\b(?:sk|rk|pk)-[A-Za-z0-9_\-]{12,}"), "<key>"),
    (re.compile(r"\bnvapi-[A-Za-z0-9_\-]{12,}"), "<key>"),
    (re.compile(r"\bek_[A-Za-z0-9_\-]{8,}"), "<key>"),
    (re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._\-]{12,}"), "Bearer <key>"),
    (re.compile(r"(?i)\bNAMI(?:-[A-Z0-9]{4}){4}\b"), "<licence>"),
    (re.compile(r"\b[A-Za-z0-9_\-]{24,28}\.[A-Za-z0-9_\-]{6}\.[A-Za-z0-9_\-]{27,}"), "<key>"),
    (re.compile(r"\b[0-9a-f]{32,}\b"), "<hex>"),
    (re.compile(r"\b\d{17,20}\b"), "<id>"),
]


def scrub_text(text: str) -> str:
    for pat, rep in _RULES:
        text = pat.sub(rep, text)
    return text


def scrub(value: Any) -> Any:
    """Scrub strings anywhere inside dicts/lists (keys kept)."""
    if isinstance(value, str):
        return scrub_text(value)
    if isinstance(value, dict):
        return {k: scrub(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [scrub(v) for v in value]
    return value
