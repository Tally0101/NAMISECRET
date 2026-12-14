"""Which language Nami speaks (idea 9): English, Spanish, Brazilian Portuguese or Japanese.

One setting, saved in data/language.json, drives every layer that knows about language:
  * her replies     a fixed "always reply in ..." block at the end of every prompt
                    (personality/prompt.py), so the same nami_core works for every language;
  * free voice      the local speech-to-text switches from the English-only Whisper model
                    ("base.en") to the multilingual one ("base") and is told the language;
  * live voice      the OpenAI Realtime transcription gets the ISO-639-1 language code;
  * reply voice     a suggested Piper voice per language (Spanish only: there is no female
                    Brazilian Portuguese or Japanese Piper voice, so those use the Windows voice).
The app's own buttons and labels are translated in the frontend (frontend/src/i18n/).

What the player speaks is not where they live: crisis lines or anything country-based must
never be picked from this setting.
"""

from __future__ import annotations

import json
import threading
from dataclasses import asdict, dataclass
from pathlib import Path


@dataclass(frozen=True)
class Language:
    code: str            # ISO-639-1, also what Whisper and the Realtime API take
    name: str            # in English (for the prompt)
    native: str          # in the language itself (for the picker)
    reply_rule: str      # added to every prompt
    piper_voice: str | None      # suggested free reply voice, or None = Windows voice
    piper_speaker: int | None    # speaker id inside a multi-speaker Piper voice
    browser_lang: str            # BCP-47 prefix for the Windows/browser voice


LANGUAGES: dict[str, Language] = {
    "en": Language("en", "English", "English",
                   "Speak English unless the user switches language.",
                   "en_US-hfc_female-medium", None, "en"),
    "es": Language("es", "Spanish", "Español",
                   "Always reply in Spanish (natural, casual Spanish, tú not usted), even if these "
                   "instructions are in English. If the user writes in another language, answer in "
                   "Spanish anyway unless they ask you to switch.",
                   "es_ES-sharvard-medium", 1, "es"),
    "pt": Language("pt", "Brazilian Portuguese", "Português (Brasil)",
                   "Always reply in Brazilian Portuguese (natural, casual, você), even if these "
                   "instructions are in English. If the user writes in another language, answer in "
                   "Portuguese anyway unless they ask you to switch.",
                   None, None, "pt-BR"),
    "ja": Language("ja", "Japanese", "日本語",
                   "Always reply in Japanese (friendly casual speech, タメ口 with the user), even if "
                   "these instructions are in English. Keep game names and usernames as they are. If "
                   "the user writes in another language, answer in Japanese anyway unless they ask "
                   "you to switch.",
                   None, None, "ja"),
}
DEFAULT = "en"


def get_language(code: str | None) -> Language:
    return LANGUAGES.get((code or "").lower(), LANGUAGES[DEFAULT])


def whisper_model_for(base_model: str, code: str) -> str:
    """English keeps the configured model; any other language needs the multilingual one
    ("base.en" -> "base", "small.en" -> "small")."""
    if code == "en":
        return base_model
    return base_model[:-3] if base_model.endswith(".en") else base_model


class LanguageStore:
    """data/language.json: {"language": "es"}. Unknown or broken file = English."""

    def __init__(self, path: Path):
        self.path = Path(path)
        self._lock = threading.Lock()
        self._code = self._read()
        self._listeners: list = []

    def _read(self) -> str:
        try:
            code = json.loads(self.path.read_text(encoding="utf-8")).get("language")
        except (OSError, ValueError, AttributeError):
            return DEFAULT
        return code if code in LANGUAGES else DEFAULT

    @property
    def code(self) -> str:
        return self._code

    @property
    def language(self) -> Language:
        return LANGUAGES[self._code]

    def on_change(self, fn) -> None:
        self._listeners.append(fn)

    def set(self, code: str) -> Language:
        if code not in LANGUAGES:
            raise ValueError(f"unknown language {code!r}")
        with self._lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps({"language": code}), encoding="utf-8")
            tmp.replace(self.path)
            self._code = code
        for fn in self._listeners:
            fn(code)
        return LANGUAGES[code]

    def view(self) -> dict:
        return {"language": self._code,
                "languages": [{k: v for k, v in asdict(lang).items() if k != "reply_rule"}
                              for lang in LANGUAGES.values()]}
