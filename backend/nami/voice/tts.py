"""Text-to-speech for text-chat replies (voice calls use OpenAI Realtime instead).

Engines:
  * piper      free, runs locally. `piper-tts` (GPL-3.0, OHF-Voice/piper1-gpl) is
               imported lazily; voices are .onnx files in data/voices/, downloaded
               from huggingface.co/rhasspy/piper-voices on request.
  * elevenlabs paid cloud voices (ELEVENLABS_API_KEY). POST /v1/text-to-speech/{voice_id}.
The browser's own voices stay as the fallback in the frontend.
Checked 2026-12-13: piper-tts 1.9.1 on PyPI (Windows wheel); ElevenLabs API reference.
"""

from __future__ import annotations

import io
import re
import threading
import wave
from dataclasses import asdict, dataclass
from pathlib import Path

import httpx


class TtsError(RuntimeError):
    def __init__(self, engine: str, message: str, status: int = 502):
        super().__init__(f"{engine}: {message}")
        self.engine, self.status = engine, status


@dataclass(frozen=True)
class VoiceInfo:
    id: str            # "piper:en_US-hfc_female-medium" | "elevenlabs:<voice_id>"
    engine: str
    name: str
    description: str
    license: str
    installed: bool = True


# Young-sounding female English Piper voices, licences from each voice's MODEL_CARD
# (huggingface.co/rhasspy/piper-voices, read 2026-12-13).
PIPER_VOICES: dict[str, tuple[str, str, str]] = {
    "en_US-hfc_female-medium": ("HFC (US)", "Clear, bright young voice. Default.",
                                "dataset CC BY-NC-SA 4.0 (personal, non-commercial use)"),
    "en_US-kristin-medium": ("Kristin (US)", "Soft and warm, a bit calmer.", "dataset public domain"),
    "en_US-amy-medium": ("Amy (US)", "Casual and light.", "dataset licence: github.com/MycroftAI/mimic3-voices"),
    "en_GB-jenny_dioco-medium": ("Jenny (UK)", "British, friendly.", "dataset licence: github.com/dioco-group/jenny-tts-dataset"),
    # Spanish (nami/language.py). Two speakers; speaker 1 is the female one (MODEL_CARD, read 2026-12-14).
    # No female pt_BR voice exists (cadu, edresson, faber, jeff) and ja_JP has only hi_fi_captain,
    # so Portuguese and Japanese use the Windows voice.
    "es_ES-sharvard-medium": ("Sharvard (Spain)", "Spanish. Clear and friendly.", "dataset CC BY 3.0 (credit the sharvard corpus)"),
}
# multi-speaker voices: which speaker sounds like Nami
PIPER_SPEAKER: dict[str, int] = {"es_ES-sharvard-medium": 1}
DEFAULT_PIPER_VOICE = "en_US-hfc_female-medium"

# A few ElevenLabs premade voices; any voice id from the user's account also works.
ELEVENLABS_VOICES: dict[str, tuple[str, str]] = {
    "21m00Tcm4TlvDq8ikWAM": ("Rachel", "Calm young American woman (ElevenLabs premade)."),
    "EXAVITQu4vr4xnSDxMaL": ("Sarah", "Soft young American woman (ElevenLabs premade)."),
    "XrExE9yKIg1WjnnlVkGX": ("Matilda", "Warm, friendly American woman (ElevenLabs premade)."),
}
ELEVENLABS_MODEL = "eleven_flash_v2_5"  # low latency, cheapest tier ($0.04 / 1K chars on Starter)
ELEVENLABS_URL = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"

MAX_CHARS = 1200
_PIPER_NAME = re.compile(r"^[a-z]{2}_[A-Z]{2}-[A-Za-z0-9_]+-(x_low|low|medium|high)$")


def speakable(text: str) -> str:
    """Strip things a voice shouldn't read aloud (markdown, emoji, stage directions)."""
    t = re.sub(r"\*\*(.+?)\*\*", r"\1", text)            # **bold** -> bold
    t = re.sub(r"(?<![\w*])\*[^*\n]{1,40}\*(?![\w*])", " ", t)  # *giggles*
    t = re.sub(r"[`#_>~|]", " ", t)
    t = re.sub(r"https?://\S+", "a link", t)
    t = re.sub(r"[\U0001F000-\U0001FAFF☀-➿]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t[:MAX_CHARS]


class PiperEngine:
    name = "piper"

    def __init__(self, voices_dir: Path):
        self.dir = voices_dir
        self._loaded: dict[str, object] = {}
        self._lock = threading.Lock()

    @staticmethod
    def _module():
        try:
            import piper_tts as mod  # piper-tts >= 1.9
        except ImportError:
            try:
                import piper as mod  # older releases
            except ImportError:
                return None
        return mod

    @property
    def available(self) -> bool:
        return self._module() is not None

    def installed(self, voice: str) -> bool:
        return (self.dir / f"{voice}.onnx").is_file() and (self.dir / f"{voice}.onnx.json").is_file()

    def voices(self) -> list[VoiceInfo]:
        if not self.available:
            return []
        names = dict.fromkeys(list(PIPER_VOICES) + sorted(p.name[:-5] for p in self.dir.glob("*.onnx")))
        out = []
        for v in names:
            label, desc, lic = PIPER_VOICES.get(v, (v, "Installed Piper voice.", "see the voice's MODEL_CARD"))
            out.append(VoiceInfo(f"piper:{v}", "piper", label, desc, lic, self.installed(v)))
        return out

    def download(self, voice: str) -> None:
        if not _PIPER_NAME.match(voice):
            raise TtsError(self.name, "not a Piper voice name", 400)
        mod = self._module()
        if mod is None:
            raise TtsError(self.name, "piper-tts is not installed (run: uv sync in backend)", 503)
        from importlib import import_module

        dl = import_module(mod.__name__ + ".download_voices")
        self.dir.mkdir(parents=True, exist_ok=True)
        try:
            dl.download_voice(voice, self.dir)
        except Exception as e:  # network / 404
            raise TtsError(self.name, f"couldn't download {voice}: {e}") from e

    def synthesize(self, voice: str, text: str) -> tuple[bytes, str]:
        mod = self._module()
        if mod is None:
            raise TtsError(self.name, "piper-tts is not installed (run: uv sync in backend)", 503)
        if not _PIPER_NAME.match(voice) or not self.installed(voice):
            raise TtsError(self.name, f"voice {voice} isn't installed", 404)
        with self._lock:
            pv = self._loaded.get(voice)
            if pv is None:
                pv = mod.PiperVoice.load(self.dir / f"{voice}.onnx")
                self._loaded[voice] = pv
            buf = io.BytesIO()
            with wave.open(buf, "wb") as wf:
                speaker = PIPER_SPEAKER.get(voice)
                if speaker is not None and hasattr(mod, "SynthesisConfig"):
                    pv.synthesize_wav(text, wf, syn_config=mod.SynthesisConfig(speaker_id=speaker))
                else:
                    pv.synthesize_wav(text, wf)
        return buf.getvalue(), "audio/wav"


class ElevenLabsEngine:
    name = "elevenlabs"

    def __init__(self, api_key: str | None, model: str = ELEVENLABS_MODEL, client: httpx.Client | None = None):
        self.api_key, self.model = api_key, model
        self._client = client

    @property
    def available(self) -> bool:
        return bool(self.api_key)

    def voices(self) -> list[VoiceInfo]:
        if not self.available:
            return []
        return [VoiceInfo(f"elevenlabs:{vid}", "elevenlabs", n, d, "ElevenLabs terms (paid per character)")
                for vid, (n, d) in ELEVENLABS_VOICES.items()]

    def synthesize(self, voice: str, text: str) -> tuple[bytes, str]:
        if not self.api_key:
            raise TtsError(self.name, "ELEVENLABS_API_KEY is not set", 503)
        if not re.fullmatch(r"[A-Za-z0-9]{8,40}", voice):
            raise TtsError(self.name, "bad voice id", 400)
        client = self._client or httpx.Client(timeout=30.0)
        try:
            r = client.post(ELEVENLABS_URL.format(voice_id=voice),
                            params={"output_format": "mp3_44100_128"},
                            headers={"xi-api-key": self.api_key, "accept": "audio/mpeg"},
                            json={"text": text, "model_id": self.model})
        except httpx.HTTPError as e:
            raise TtsError(self.name, "network error", 503) from e
        finally:
            if self._client is None:
                client.close()
        if r.status_code == 401:
            raise TtsError(self.name, "API key was rejected")
        if r.status_code == 429:
            raise TtsError(self.name, "rate limited or out of characters", 503)
        if r.status_code >= 400:
            raise TtsError(self.name, f"API error {r.status_code}")
        return r.content, "audio/mpeg"


class TtsService:
    def __init__(self, voices_dir: Path, elevenlabs_key: str | None, default_voice: str | None = None):
        self.piper = PiperEngine(voices_dir)
        self.eleven = ElevenLabsEngine(elevenlabs_key)
        self.default_voice = default_voice or f"piper:{DEFAULT_PIPER_VOICE}"

    def voices(self) -> list[dict]:
        out = [asdict(v) for v in self.piper.voices() + self.eleven.voices()]
        out.append(asdict(VoiceInfo("browser", "browser", "Windows voice", "Your computer's built-in voice.", "built in")))
        return out

    def engine(self, voice_id: str):
        engine, _, voice = voice_id.partition(":")
        if engine == "piper":
            return self.piper, voice
        if engine == "elevenlabs":
            return self.eleven, voice
        raise TtsError(engine or "tts", "unknown voice engine", 400)

    def synthesize(self, voice_id: str, text: str) -> tuple[bytes, str]:
        text = speakable(text)
        if not text:
            raise TtsError("tts", "nothing to say", 400)
        engine, voice = self.engine(voice_id)
        return engine.synthesize(voice, text)
