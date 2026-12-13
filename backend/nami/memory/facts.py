"""Shared long-term memory: what Nami knows, with provenance.

One SQLite table, separate from the raw conversation log. Every record says
where it came from (core file, ChatGPT import, conversation, typed by the
user), what kind of thing it is (fact, inference, joke/fiction) and whether
the user approved it. Only approved records ever reach a prompt, so Nami can't
"remember" something nobody confirmed.

Retrieval is local and deterministic: keyword overlap with light stemming,
a category boost and a small recency/usage bonus. No embeddings service, so
nothing personal leaves the machine for indexing. (An embeddings backend can
replace `score()` later without changing callers.)
"""

from __future__ import annotations

import json
import math
import re
import sqlite3
import threading
import time
import uuid
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal

CATEGORIES = (
    "preference", "goal", "project", "conversation_history", "shared_fiction", "inside_joke",
    "character_preference", "character_history", "gaming", "important_event",
    "current_circumstances", "pattern", "general",
)
KINDS = ("fact", "inference", "joke_or_fiction")
STATUSES = ("approved", "pending", "rejected")
ORIGINS = ("core", "import", "conversation", "user", "game")  # game: results the app reported
Status = Literal["approved", "pending", "rejected"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS memories (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    category TEXT NOT NULL,
    kind TEXT NOT NULL,
    origin TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL,
    evidence TEXT NOT NULL DEFAULT '[]',
    created_at REAL NOT NULL,
    updated_at REAL NOT NULL,
    last_used_at REAL,
    use_count INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS memories_status ON memories(status);
"""

_STOP = set(["a", "an", "the", "and", "or", "but", "if", "of", "to", "in", "on", "at", "for", "with", "by", "from", "as", "is", "are", "was", "were", "be", "been", "being", "it", "its", "this", "that", "these", "those", "i", "you", "he", "she", "we", "they", "me", "him", "her", "us", "them", "my", "your", "his", "our", "their", "im", "youre", "hes", "shes", "do", "does", "did", "doing", "have", "has", "had", "not", "no", "so", "very", "just", "about", "into", "over", "than", "then", "there", "here", "what", "which", "who", "whom", "when", "where", "why", "how", "all", "any", "some", "can", "could", "would", "should", "will", "shall", "may", "might", "must", "also", "too", "ok", "okay", "lol", "lmao", "yeah", "yes"])


def tokens(text: str) -> set[str]:
    """Lowercase word stems, without stop words."""
    out = set()
    for w in re.findall(r"[a-z0-9]+", text.lower().replace("'", "")):
        if w in _STOP or len(w) < 2:
            continue
        for suf in ("ing", "ed", "es", "s"):
            if len(w) > len(suf) + 2 and w.endswith(suf):
                w = w[: -len(suf)]
                break
        out.add(w)
    return out


def similar(a: str, b: str) -> float:
    ta, tb = tokens(a), tokens(b)
    if not ta or not tb:
        return 1.0 if a.strip().lower() == b.strip().lower() else 0.0
    return len(ta & tb) / len(ta | tb)


@dataclass
class Memory:
    id: str
    text: str
    category: str
    kind: str
    origin: str
    source: str
    status: str
    evidence: list
    created_at: float
    updated_at: float
    last_used_at: float | None
    use_count: int
    pinned: bool = False

    def to_dict(self) -> dict:
        return asdict(self)


class MemoryError_(ValueError):
    pass


class MemoryStore:
    DUPLICATE_THRESHOLD = 0.8
    # Pinned memories go into every prompt, so keep the list short.
    PIN_LIMIT = 10

    def __init__(self, db_path: Path, clock=time.time):
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(db_path), check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._db.executescript(SCHEMA)
        cols = {r[1] for r in self._db.execute("PRAGMA table_info(memories)")}
        if "pinned" not in cols:  # databases made before pinning existed
            self._db.execute("ALTER TABLE memories ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0")
            self._db.commit()
        self._lock = threading.Lock()
        self._clock = clock

    # -- helpers --------------------------------------------------------------
    @staticmethod
    def _row(r: sqlite3.Row) -> Memory:
        d = dict(r)
        d["evidence"] = json.loads(d["evidence"] or "[]")
        d["pinned"] = bool(d.get("pinned"))
        return Memory(**d)

    @staticmethod
    def _validate(text: str, category: str, kind: str) -> None:
        if not isinstance(text, str) or not text.strip() or len(text) > 1000:
            raise MemoryError_("memory text must be 1-1000 characters")
        if category not in CATEGORIES:
            raise MemoryError_(f"unknown category '{category}'")
        if kind not in KINDS:
            raise MemoryError_(f"unknown kind '{kind}'")

    def get(self, mem_id: str) -> Memory | None:
        with self._lock:
            r = self._db.execute("SELECT * FROM memories WHERE id = ?", (mem_id,)).fetchone()
        return self._row(r) if r else None

    def list(self, status: str | None = None, origin: str | None = None) -> list[Memory]:
        q, args = "SELECT * FROM memories WHERE 1=1", []
        if status:
            q += " AND status = ?"
            args.append(status)
        if origin:
            q += " AND origin = ?"
            args.append(origin)
        with self._lock:
            rows = self._db.execute(q + " ORDER BY created_at", args).fetchall()
        return [self._row(r) for r in rows]

    def find_duplicate(self, text: str) -> Memory | None:
        best, best_s = None, 0.0
        for m in self.list():
            if m.status == "rejected":
                continue
            s = similar(text, m.text)
            if s > best_s:
                best, best_s = m, s
        return best if best_s >= self.DUPLICATE_THRESHOLD else None

    # -- writes -----------------------------------------------------------------
    def add(self, text: str, *, category: str = "general", kind: str = "fact", origin: str = "conversation",
            source: str = "", status: Status = "pending", evidence: list | None = None,
            mem_id: str | None = None) -> tuple[Memory, bool]:
        """Add a memory unless a near-duplicate exists. Returns (memory, created)."""
        text = " ".join(text.split())
        self._validate(text, category, kind)
        if origin not in ORIGINS or status not in STATUSES:
            raise MemoryError_("bad origin or status")
        dup = self.find_duplicate(text)
        if dup:
            return dup, False
        now = self._clock()
        mem_id = mem_id or f"{origin[:3]}_{uuid.uuid4().hex[:10]}"
        with self._lock:
            self._db.execute(
                "INSERT INTO memories (id,text,category,kind,origin,source,status,evidence,created_at,updated_at)"
                " VALUES (?,?,?,?,?,?,?,?,?,?)",
                (mem_id, text, category, kind, origin, source, status, json.dumps(evidence or []), now, now))
            self._db.commit()
        return self.get(mem_id), True  # type: ignore[return-value]

    def update(self, mem_id: str, **fields) -> Memory:
        m = self.get(mem_id)
        if not m:
            raise KeyError(mem_id)
        allowed = {k: v for k, v in fields.items()
                   if k in ("text", "category", "kind", "status", "pinned") and v is not None}
        if "text" in allowed:
            allowed["text"] = " ".join(str(allowed["text"]).split())
        merged = {"text": m.text, "category": m.category, "kind": m.kind, **allowed}
        self._validate(merged["text"], merged["category"], merged["kind"])
        if allowed.get("status", "approved") not in STATUSES:
            raise MemoryError_("bad status")
        if "pinned" in allowed:
            pin = bool(allowed["pinned"])
            allowed["pinned"] = int(pin)
            if pin and not m.pinned and len(self.pinned(include_pending=True)) >= self.PIN_LIMIT:
                raise MemoryError_(f"you can pin up to {self.PIN_LIMIT} memories; unpin one first")
        if not allowed:
            return m
        sets = ", ".join(f"{k} = ?" for k in allowed)
        with self._lock:
            self._db.execute(f"UPDATE memories SET {sets}, updated_at = ? WHERE id = ?",
                             (*allowed.values(), self._clock(), mem_id))
            self._db.commit()
        return self.get(mem_id)  # type: ignore[return-value]

    def delete(self, mem_id: str) -> bool:
        with self._lock:
            n = self._db.execute("DELETE FROM memories WHERE id = ?", (mem_id,)).rowcount
            self._db.commit()
        return n > 0

    def pinned(self, include_pending: bool = False) -> list[Memory]:
        """Pinned memories, oldest pin first. Only approved ones unless asked."""
        return [m for m in self.list() if m.pinned and (include_pending or m.status == "approved")]

    def forget_all(self, keep_pinned: bool = False) -> int:
        """Delete every memory except the core file's (which lives in nami_core/). Returns how many."""
        q = "DELETE FROM memories WHERE origin != 'core'"
        if keep_pinned:
            q += " AND pinned = 0"
        with self._lock:
            n = self._db.execute(q).rowcount
            self._db.commit()
        return n

    def sync_core(self, core_memories) -> int:
        """Mirror nami_core/shared_memories.json (already user-approved) into the table."""
        changed = 0
        keep = set()
        for cm in core_memories:
            if not cm.confirmed:
                continue
            mem_id = f"core_{cm.id}"
            keep.add(mem_id)
            existing = self.get(mem_id)
            if existing is None:
                self.add(cm.text, category=cm.category if cm.category in CATEGORIES else "general",
                         kind=cm.kind, origin="core", source=cm.source, status="approved", mem_id=mem_id)
                changed += 1
            elif (existing.text, existing.category, existing.kind) != (cm.text, cm.category, cm.kind):
                self.update(mem_id, text=cm.text, kind=cm.kind,
                            category=cm.category if cm.category in CATEGORIES else "general")
                changed += 1
        for m in self.list(origin="core"):
            if m.id not in keep:  # removed from the file: remove here too
                self.delete(m.id)
                changed += 1
        return changed

    # -- retrieval ----------------------------------------------------------------
    def score(self, query_tokens: set[str], m: Memory, now: float) -> float:
        mt = tokens(m.text)
        if not mt or not query_tokens:
            return 0.0
        overlap = len(query_tokens & mt)
        if not overlap:
            return 0.0
        s = overlap / math.sqrt(len(mt))
        age_days = (now - (m.last_used_at or m.created_at)) / 86400
        s += 0.15 * math.exp(-age_days / 30) + 0.02 * min(m.use_count, 10)
        return s

    def retrieve(self, query: str, k: int = 6, exclude_origins: tuple[str, ...] = ("core",)) -> list[Memory]:
        """Pinned memories, then the top-k approved memories relevant to `query`. Marks them used."""
        q = tokens(query)
        now = self._clock()
        approved = [m for m in self.list(status="approved") if m.origin not in exclude_origins]
        pins = [m for m in approved if m.pinned]
        scored = [(self.score(q, m, now), m) for m in approved if not m.pinned]
        top = pins + [m for s, m in sorted(scored, key=lambda x: -x[0]) if s > 0][:k]
        if top:
            with self._lock:
                self._db.executemany(
                    "UPDATE memories SET last_used_at = ?, use_count = use_count + 1 WHERE id = ?",
                    [(now, m.id) for m in top])
                self._db.commit()
        return top


def format_for_prompt(memories: list[Memory]) -> list[str]:
    """One line per memory, labelled so the model can tell facts from jokes."""
    label = {"fact": "fact", "inference": "inferred, may be wrong", "joke_or_fiction": "joke/roleplay, not a real event"}
    return [f"{m.text} ({label.get(m.kind, m.kind)}; {m.category.replace('_', ' ')})" for m in memories]
