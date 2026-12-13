"""Load Nami's core files (`nami_core/`) and compose her canonical character.

The folder splits the master system prompt into editable parts:

    identity.md            who Nami is (front matter: name, version)      shared
    personality.md         parameters, relationship dynamic, interests    shared
    behavior.md            style, voice, avatar, gaming, memory, tools    shared
    dialogue_examples.json style examples                                 shared
    preferences.json       Nami's own preferences and parameters          shared
    character_state.json   simulated-state baseline (expression engine)   shared
    voice_config.json      realtime voice defaults                        shared
    user_profile.json      the user's details                    PERSONAL, git-ignored
    shared_memories.json   approved shared memories              PERSONAL, git-ignored
    conversation_history.json  imported/exported history         PERSONAL, git-ignored

Shared files never contain the user's details: `{user_name}` is filled in from
user_profile.json at load time. Personal files are optional; without them
Nami still works and simply knows nothing about the user.

Files are re-read on every load, so edits take effect on the next session.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from .loader import Personality, PersonalityError, parse_personality

PERSONAL_FILES = ("user_profile.json", "shared_memories.json", "conversation_history.json")


class Example(BaseModel):
    nami: str = Field(min_length=1)
    user: str | None = None
    event: str | None = None
    context: str | None = None


class Project(BaseModel):
    name: str = Field(min_length=1)
    description: str = ""


class UserProfile(BaseModel):
    name: str = Field(min_length=1)
    full_name: str = ""
    summary: str = ""
    interests: list[str] = []
    working_style: list[str] = []
    current_circumstances: list[str] = []
    guidance: str = ""
    projects: list[Project] = []
    personal_dialogue_examples: list[Example] = []
    source: str = ""


class SharedMemory(BaseModel):
    id: str = Field(min_length=1)
    text: str = Field(min_length=1, max_length=1000)
    category: str = "general"
    kind: Literal["fact", "inference", "joke_or_fiction"] = "fact"
    source: str = "user-provided"
    confirmed: bool = True


class Preferences(BaseModel):
    personality_parameters: dict[str, int]
    interests: list[str] = []
    nicknames_for_user: list[str] = []
    developed_preferences: list[str] = []

    def model_post_init(self, _ctx: Any) -> None:
        for k, v in self.personality_parameters.items():
            if not 0 <= v <= 100:
                raise ValueError(f"personality parameter {k} must be 0-100, got {v}")


class VoiceConfig(BaseModel):
    realtime_model: str | None = None
    voice: str | None = None
    turn_detection: Literal["semantic_vad", "server_vad"] | None = None
    delivery: str = ""


@dataclass(frozen=True)
class NamiCore:
    personality: Personality
    preferences: Preferences
    voice: VoiceConfig
    examples: list[Example]
    user: UserProfile | None = None
    memories: list[SharedMemory] = field(default_factory=list)

    @property
    def has_personal(self) -> bool:
        return self.user is not None or bool(self.memories)


def _read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise PersonalityError(f"{path.name}: invalid JSON ({e})") from e


def _model(cls: type[BaseModel], data: Any, name: str) -> Any:
    if isinstance(data, dict):
        data = {k: v for k, v in data.items() if not k.startswith("$")}
    try:
        return cls.model_validate(data)
    except (ValidationError, ValueError) as e:
        raise PersonalityError(f"{name}: {e}") from e


def _sections_only(markdown: str) -> str:
    """Drop a file's title/preamble: keep from its first `## ` section."""
    text = markdown.replace("\r\n", "\n")
    i = text.find("\n## ") if not text.startswith("## ") else -1
    return text[i + 1 :].strip() if i >= 0 else text.strip()


def read_voice_config(core_dir: Path) -> VoiceConfig:
    path = Path(core_dir) / "voice_config.json"
    if not path.is_file():
        return VoiceConfig()
    return _model(VoiceConfig, _read_json(path), path.name)


def _render_example(e: Example) -> str:
    if e.user:
        lead = f'{e.context + ": " if e.context else ""}User: "{e.user}"'
    else:
        lead = f"({e.event or e.context or 'moment'})"
    return f'- {lead} → Nami: "{e.nami}"'


def _render_profile(u: UserProfile) -> str:
    out = [f"## Your user\nYour user is {u.full_name or u.name}. Use the name {u.name}."]
    if u.summary:
        out.append(u.summary)
    if u.interests:
        out.append("Interests: " + "; ".join(u.interests) + ".")
    if u.working_style:
        out.append("\n".join(f"- {w[0].upper()}{w[1:]}." for w in u.working_style))
    if u.current_circumstances:
        out.append("Current circumstances: " + "; ".join(u.current_circumstances) + ".")
    if u.guidance:
        out.append(u.guidance)
    out.append("These details reflect previously established information and may change. Accept corrections naturally.")
    if u.projects:
        out.append("## Established projects\n" + "\n".join(f"- {p.name}: {p.description}" for p in u.projects))
    return "\n\n".join(out)


def _render_memories(mems: list[SharedMemory]) -> str:
    lines = "\n".join(f"- {m.text}" for m in mems if m.confirmed)
    return (
        "## Established shared memories\n"
        "These are real summaries of earlier conversations, provided by the user. "
        "Recall them organically when relevant; don't constantly reference them or "
        "treat them as events that happened physically. Never invent memories that "
        "aren't here or in what you're told you remember.\n" + lines
    )


def load_core(core_dir: Path) -> NamiCore:
    core_dir = Path(core_dir)
    identity_path = core_dir / "identity.md"
    if not identity_path.is_file():
        raise PersonalityError(f"Missing {identity_path}")
    identity = parse_personality(identity_path.read_text(encoding="utf-8"))

    prefs = _model(Preferences, _read_json(core_dir / "preferences.json"), "preferences.json")
    ex_data = _read_json(core_dir / "dialogue_examples.json")
    examples = [_model(Example, e, "dialogue_examples.json") for e in ex_data.get("examples", [])]
    voice = read_voice_config(core_dir)

    user = None
    if (core_dir / "user_profile.json").is_file():
        user = _model(UserProfile, _read_json(core_dir / "user_profile.json"), "user_profile.json")
    memories: list[SharedMemory] = []
    if (core_dir / "shared_memories.json").is_file():
        raw = _read_json(core_dir / "shared_memories.json")
        memories = [_model(SharedMemory, m, "shared_memories.json") for m in raw.get("memories", [])]

    params = "\n".join(
        f"- {k.replace('_', ' ').capitalize()}: {v}/100" for k, v in prefs.personality_parameters.items()
    )
    parts = [
        _sections_only(identity.body),
        _sections_only((core_dir / "personality.md").read_text(encoding="utf-8")),
        _sections_only((core_dir / "behavior.md").read_text(encoding="utf-8")),
    ]
    all_examples = examples + (user.personal_dialogue_examples if user else [])
    if all_examples:
        parts.append(
            "## Conversational examples\nThese establish your style. Don't repeat them "
            "mechanically; generate fresh responses.\n" + "\n".join(_render_example(e) for e in all_examples)
        )
    if voice.delivery:
        parts.append(f"## Voice delivery\n{voice.delivery}.")
    if user:
        parts.append(_render_profile(user))
    if memories:
        parts.append(_render_memories(memories))

    body = "\n\n".join(p.strip() for p in parts if p.strip())
    body = (
        body.replace("{user_name}", user.name if user else "the user")
        .replace("{personality_parameters}", params)
        .replace("{nami_interests}", "; ".join(prefs.interests) or "games")
    )
    left = sorted(set(re.findall(r"\{[a-z_]+\}", body)))
    if left:
        raise PersonalityError(f"Unfilled placeholders in nami_core: {', '.join(left)}")

    front = "\n".join(f"{k}: {v}" for k, v in identity.meta.items())
    personality = parse_personality(f"---\n{front}\n---\n{body}\n")
    return NamiCore(personality=personality, preferences=prefs, voice=voice,
                    examples=examples, user=user, memories=memories)


class CoreCache:
    """Reload nami_core/ when any of its files change (checked on each use)."""

    def __init__(self, core_dir: Path):
        self.core_dir = Path(core_dir)
        self._stamp: tuple | None = None
        self._core: NamiCore | None = None

    def _signature(self) -> tuple:
        files = sorted(p for p in self.core_dir.glob("*") if p.is_file())
        return tuple((p.name, p.stat().st_mtime_ns, p.stat().st_size) for p in files)

    def get(self) -> NamiCore:
        sig = self._signature()
        if self._core is None or sig != self._stamp:
            try:
                self._core = load_core(self.core_dir)
            except PersonalityError:
                if self._core is None:
                    raise
                # Keep the last good character if an edit is mid-save or broken.
            self._stamp = sig
        return self._core
