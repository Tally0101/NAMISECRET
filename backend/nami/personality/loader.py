"""Load Nami's character definition from an editable Markdown file.

Format: optional `---` front matter of simple `key: value` lines, followed by
Markdown. `## Heading` sections are indexed so other modules can reference
specific parts (e.g. "Voice and style").
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from pathlib import Path


class PersonalityError(ValueError):
    pass


@dataclass(frozen=True)
class Personality:
    name: str
    version: str
    meta: dict[str, str]
    body: str
    sections: dict[str, str] = field(default_factory=dict)

    @property
    def fingerprint(self) -> str:
        """Short hash of the body, logged with each turn for traceability."""
        return hashlib.sha256(self.body.encode("utf-8")).hexdigest()[:12]


def parse_personality(text: str) -> Personality:
    meta: dict[str, str] = {}
    body = text.replace("\r\n", "\n")
    if body.startswith("---\n"):
        end = body.find("\n---", 4)
        if end == -1:
            raise PersonalityError("Unterminated front matter in personality file")
        for line in body[4:end].splitlines():
            if not line.strip() or line.strip().startswith("#"):
                continue
            if ":" not in line:
                raise PersonalityError(f"Bad front matter line: {line!r}")
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
        body = body[end + 4 :].lstrip("\n")

    sections: dict[str, str] = {}
    current: str | None = None
    buf: list[str] = []
    for line in body.splitlines():
        if line.startswith("## "):
            if current is not None:
                sections[current] = "\n".join(buf).strip()
            current = line[3:].strip()
            buf = []
        elif current is not None:
            buf.append(line)
    if current is not None:
        sections[current] = "\n".join(buf).strip()

    name = meta.get("name", "").strip()
    if not name:
        raise PersonalityError("Personality front matter must define `name`")
    if "Identity" not in sections:
        raise PersonalityError("Personality must contain an `## Identity` section")
    return Personality(
        name=name,
        version=meta.get("version", "0.0.0"),
        meta=meta,
        body=body.strip(),
        sections=sections,
    )


def load_personality(path: Path) -> Personality:
    return parse_personality(Path(path).read_text(encoding="utf-8"))
