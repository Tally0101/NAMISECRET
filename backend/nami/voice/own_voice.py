"""Nami's own voice: one licensed voice used by every engine (docs/VOICE.md).

The voice belongs to an adult voice actor who signed an AI-voice contract. From their
recordings tally makes:
  * an OpenAI custom voice (id "voice_...") for live calls (Realtime: audio.output.voice = {"id": ...}),
  * an ElevenLabs clone of the same actor for text replies,
and picks a free offline voice (Kokoro or Piper) as the closest match for when there's no key.

The ids live in nami_core/voice_config.json under "own_voice". They are not secrets (they only
work with the owner's API keys), so they can be committed. The contract itself is NOT in git;
only a reference to it is ("contract_ref", e.g. "VA-2027-01, signed 2027-01-12, see the business
folder"), and the voice is only used once the licence block says the contract covers it. That
stops anyone from dropping in a cloned voice nobody agreed to.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path

OPENAI_VOICE_ID = re.compile(r"^voice_[A-Za-z0-9]{3,64}$")
ELEVENLABS_VOICE_ID = re.compile(r"^[A-Za-z0-9]{8,40}$")
OFFLINE_VOICE = re.compile(r"^(kokoro|piper):[A-Za-z0-9_.-]{2,80}$")
DEFAULT_OFFLINE = "kokoro:af_heart"


@dataclass(frozen=True)
class Licence:
    contract_ref: str = ""          # where the signed contract is kept (not the contract itself)
    actor_is_adult: bool = False
    ai_synthesis: bool = False      # the actor agreed to AI voice synthesis of their voice
    commercial_use: bool = False    # ...in the app and its marketing (needed for the paid build)
    character_name: bool = False    # ...as the character "Nami"
    exclusive: bool = False         # informational: the voice is only used for Nami
    term_ends: str = ""             # "" = no end date in the contract


@dataclass(frozen=True)
class OwnVoice:
    name: str = ""
    openai_voice_id: str = ""
    elevenlabs_voice_id: str = ""
    offline_voice: str = DEFAULT_OFFLINE
    offline_speed: float = 1.0      # nudge the offline voice's pace towards the actor's
    licence: Licence = field(default_factory=Licence)

    # -- licence ---------------------------------------------------------------
    def licence_problems(self, *, commercial: bool = False) -> list[str]:
        """Why the recorded voice may not be used yet (empty = fine). `commercial` adds the paid-build rules."""
        lic = self.licence
        out = []
        if not lic.contract_ref.strip():
            out.append("no signed voice contract is recorded (licence.contract_ref)")
        if not lic.actor_is_adult:
            out.append("the contract must confirm the voice actor is an adult (licence.actor_is_adult)")
        if not lic.ai_synthesis:
            out.append("the contract must allow AI voice synthesis (licence.ai_synthesis)")
        if commercial and not lic.commercial_use:
            out.append("the contract must allow commercial use in the app and marketing (licence.commercial_use)")
        if commercial and not lic.character_name:
            out.append("the contract must allow using the voice as the character Nami (licence.character_name)")
        return out

    @property
    def licensed(self) -> bool:
        return not self.licence_problems()

    @property
    def has_recorded_voice(self) -> bool:
        return bool(self.openai_voice_id or self.elevenlabs_voice_id)

    def live_voice(self) -> str | None:
        """The OpenAI custom voice id for calls, only when set up and licensed."""
        return self.openai_voice_id if self.openai_voice_id and self.licensed else None

    def reply_voice(self) -> str | None:
        """The ElevenLabs clone id for text replies, only when set up and licensed."""
        return self.elevenlabs_voice_id if self.elevenlabs_voice_id and self.licensed else None

    def status(self) -> dict:
        problems = self.licence_problems() if self.has_recorded_voice else []
        return {"name": self.name or "Nami", "set_up": self.has_recorded_voice, "licensed": self.licensed,
                "live": bool(self.live_voice()), "replies": bool(self.reply_voice()),
                "offline_voice": self.offline_voice, "problems": problems}


def release_problems(v: OwnVoice) -> list[str]:
    """Checks for a build that will be sold: a recorded voice needs the commercial contract terms."""
    if not v.has_recorded_voice:
        return []
    return v.licence_problems(commercial=True)


def _bool(d: dict, k: str) -> bool:
    return d.get(k) is True


def parse_own_voice(raw: object) -> OwnVoice:
    """Read the "own_voice" block. Anything malformed is dropped (never raises): she falls back to stock voices."""
    if not isinstance(raw, dict):
        return OwnVoice()
    lic_raw = raw.get("licence") if isinstance(raw.get("licence"), dict) else {}
    lic = Licence(contract_ref=str(lic_raw.get("contract_ref") or "")[:200],
                  actor_is_adult=_bool(lic_raw, "actor_is_adult"), ai_synthesis=_bool(lic_raw, "ai_synthesis"),
                  commercial_use=_bool(lic_raw, "commercial_use"), character_name=_bool(lic_raw, "character_name"),
                  exclusive=_bool(lic_raw, "exclusive"), term_ends=str(lic_raw.get("term_ends") or "")[:20])
    oid = str(raw.get("openai_voice_id") or "").strip()
    eid = str(raw.get("elevenlabs_voice_id") or "").strip()
    off = str(raw.get("offline_voice") or DEFAULT_OFFLINE).strip()
    try:
        speed = float(raw.get("offline_speed", 1.0))
    except (TypeError, ValueError):
        speed = 1.0
    return OwnVoice(name=str(raw.get("name") or "")[:60],
                    openai_voice_id=oid if OPENAI_VOICE_ID.match(oid) else "",
                    elevenlabs_voice_id=eid if ELEVENLABS_VOICE_ID.match(eid) else "",
                    offline_voice=off if OFFLINE_VOICE.match(off) else DEFAULT_OFFLINE,
                    offline_speed=min(1.5, max(0.6, speed)), licence=lic)


def read_own_voice(core_dir: Path) -> OwnVoice:
    try:
        data = json.loads((Path(core_dir) / "voice_config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return OwnVoice()
    return parse_own_voice(data.get("own_voice") if isinstance(data, dict) else None)


def realtime_voice_field(voice: str) -> str | dict:
    """Realtime takes a preset as a plain string ("marin") and a custom voice as {"id": "voice_..."}."""
    return {"id": voice} if OPENAI_VOICE_ID.match(voice or "") else voice
