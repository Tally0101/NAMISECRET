"""Text-to-speech for text-chat replies (voice calls use OpenAI Realtime instead).

Engines:
  * nami       not an engine: her OWN voice (voice/own_voice.py, docs/VOICE.md). Resolves to the
               licensed ElevenLabs clone when it's set up and there's a key, else the matching free
               offline voice (Kokoro, then Piper), else the browser voice. The default.
  * kokoro     free, runs locally, optional extra (`uv sync --extra kokoro`). Kokoro-82M weights are
               Apache-2.0, but kokoro-onnx phonemises with espeak-ng (GPL-3.0, bundled by
               espeakng-loader), so like Piper it is a user-installed extra, not in the paid build.
  * piper      free, runs locally. `piper-tts` (GPL-3.0, OHF-Voice/piper1-gpl) is
               imported lazily; voices are .onnx files in data/voices/, downloaded
               from huggingface.co/rhasspy/piper-voices on request.
  * elevenlabs paid cloud voices (ELEVENLABS_API_KEY). POST /v1/text-to-speech/{voice_id}.
The browser's own voices stay as the fallback in the frontend.
Checked 2026-12-13: piper-tts 1.9.1 on PyPI (Windows wheel); ElevenLabs API reference.
Checked 2026-12-14: kokoro-onnx 0.6.1 (MIT) on PyPI and its model-files-v1.0 GitHub release.
"""

from __future__ import annotations

import hashlib
import io
import re
import threading
import wave
from dataclasses import asdict, dataclass
from pathlib import Path

import httpx

from . import visemes as vz
from .own_voice import OwnVoice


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
# Same voice, plus a start/end time per character (docs: text-to-speech/convert-with-timestamps,
# checked 2026-12-14): {"audio_base64", "alignment"|"normalized_alignment": {"characters",
# "character_start_times_seconds", "character_end_times_seconds"}}.
ELEVENLABS_TIMED_URL = ELEVENLABS_URL + "/with-timestamps"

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
            raise TtsError(self.name, "piper-tts is not installed (run: uv sync --extra piper in backend)", 503)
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
            raise TtsError(self.name, "piper-tts is not installed (run: uv sync --extra piper in backend)", 503)
        if not _PIPER_NAME.match(voice) or not self.installed(voice):
            raise TtsError(self.name, f"voice {voice} isn't installed", 404)
        with self._lock:
            pv = self._voice(mod, voice)
            buf = io.BytesIO()
            with wave.open(buf, "wb") as wf:
                speaker = PIPER_SPEAKER.get(voice)
                if speaker is not None and hasattr(mod, "SynthesisConfig"):
                    pv.synthesize_wav(text, wf, syn_config=mod.SynthesisConfig(speaker_id=speaker))
                else:
                    pv.synthesize_wav(text, wf)
        return buf.getvalue(), "audio/wav"

    def _voice(self, mod, voice: str):
        pv = self._loaded.get(voice)
        if pv is None:
            try:   # in-memory patch so each phoneme reports its length (needs the onnx package)
                pv = mod.PiperVoice.load(self.dir / f"{voice}.onnx", include_alignments=True)
            except TypeError:   # older piper-tts without alignments
                pv = mod.PiperVoice.load(self.dir / f"{voice}.onnx")
            self._loaded[voice] = pv
        return pv

    def synthesize_timed(self, voice: str, text: str) -> tuple[bytes, str, list[dict], str]:
        """WAV plus visemes timed to it. Source: "alignment" when Piper reported phoneme lengths,
        else "phonemes" (each sentence's phonemes spread over that sentence's audio)."""
        mod = self._module()
        if mod is None:
            raise TtsError(self.name, "piper-tts is not installed (run: uv sync in backend)", 503)
        if not _PIPER_NAME.match(voice) or not self.installed(voice):
            raise TtsError(self.name, f"voice {voice} isn't installed", 404)
        track: list[dict] = []
        source = "alignment"
        with self._lock:
            pv = self._voice(mod, voice)
            buf = io.BytesIO()
            with wave.open(buf, "wb") as wf:
                rate = pv.config.sample_rate
                wf.setframerate(rate)
                wf.setsampwidth(2)
                wf.setnchannels(1)
                t = 0.0
                try:
                    chunks = pv.synthesize(text, include_alignments=True)
                except TypeError:
                    chunks = pv.synthesize(text)
                for ch in chunks:
                    data = ch.audio_int16_bytes
                    wf.writeframes(data)
                    secs = len(data) / 2 / ch.sample_rate
                    al = getattr(ch, "phoneme_alignments", None)
                    if al:
                        track += vz.from_alignments([(a.phoneme, a.num_samples / ch.sample_rate) for a in al], t)
                    else:
                        source = "phonemes"
                        track += vz.from_phonemes(ch.phonemes, secs, t)
                    t += secs
        return buf.getvalue(), "audio/wav", track, source


# Kokoro-82M (hexgrad, Apache-2.0) via kokoro-onnx; files from its GitHub release, pinned by sha256
# (downloaded and hashed 2026-12-14). The int8 model is ~88 MB and runs on the CPU.
KOKORO_RELEASE = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
KOKORO_FILES = {
    "kokoro-v1.0.int8.onnx": "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
KOKORO_VOICES: dict[str, tuple[str, str]] = {
    "af_heart": ("Heart (US)", "Warm, bright young voice. Kokoro's best-rated English voice."),
    "af_bella": ("Bella (US)", "Lively and expressive."),
    "af_nicole": ("Nicole (US)", "Soft and breathy, close to a whisper."),
    "af_sky": ("Sky (US)", "Light and airy."),
    "bf_emma": ("Emma (UK)", "British, calm and clear."),
}
_KOKORO_NAME = re.compile(r"^[a-z]{2}_[a-z]{2,20}$")


class KokoroEngine:
    name = "kokoro"
    license = "Kokoro-82M Apache-2.0; espeak-ng phonemiser GPL-3.0 (optional install)"

    def __init__(self, voices_dir: Path, speed: float = 1.0, client: httpx.Client | None = None):
        self.dir = voices_dir / "kokoro"
        self.speed = speed
        self._model = None
        self._lock = threading.Lock()
        self._client = client

    @staticmethod
    def _module():
        try:
            import kokoro_onnx as mod
        except ImportError:
            return None
        return mod

    @property
    def available(self) -> bool:
        return self._module() is not None

    def files_ready(self) -> bool:
        return all((self.dir / f).is_file() for f in KOKORO_FILES)

    def installed(self, voice: str) -> bool:
        return self.files_ready() and bool(_KOKORO_NAME.match(voice))

    def voices(self) -> list[VoiceInfo]:
        if not self.available:
            return []
        ready = self.files_ready()
        return [VoiceInfo(f"kokoro:{v}", "kokoro", n, d, self.license, ready) for v, (n, d) in KOKORO_VOICES.items()]

    def download(self) -> None:
        """Fetch the model files (about 120 MB) and check their sha256 before keeping them."""
        if not self.available:
            raise TtsError(self.name, "kokoro-onnx is not installed (run: uv sync --extra kokoro in backend)", 503)
        self.dir.mkdir(parents=True, exist_ok=True)
        client = self._client or httpx.Client(timeout=120.0, follow_redirects=True)
        try:
            for fname, sha in KOKORO_FILES.items():
                dest = self.dir / fname
                if dest.is_file():
                    continue
                tmp = dest.with_suffix(dest.suffix + ".part")
                h = hashlib.sha256()
                try:
                    with client.stream("GET", KOKORO_RELEASE + fname) as r, tmp.open("wb") as out:
                        if r.status_code != 200:
                            raise TtsError(self.name, f"download of {fname} failed (HTTP {r.status_code})")
                        for chunk in r.iter_bytes(1 << 20):
                            h.update(chunk)
                            out.write(chunk)
                except httpx.HTTPError as e:
                    tmp.unlink(missing_ok=True)
                    raise TtsError(self.name, f"couldn't download {fname}: {e}", 503) from e
                if h.hexdigest() != sha:
                    tmp.unlink(missing_ok=True)
                    raise TtsError(self.name, f"{fname} didn't match its checksum; not kept")
                tmp.replace(dest)
        finally:
            if self._client is None:
                client.close()

    def synthesize(self, voice: str, text: str) -> tuple[bytes, str]:
        mod = self._module()
        if mod is None:
            raise TtsError(self.name, "kokoro-onnx is not installed (run: uv sync --extra kokoro in backend)", 503)
        if not self.installed(voice):
            raise TtsError(self.name, "Kokoro isn't downloaded yet", 404)
        with self._lock:
            if self._model is None:
                names = list(KOKORO_FILES)
                self._model = mod.Kokoro(str(self.dir / names[0]), str(self.dir / names[1]))
            try:
                samples, rate = self._model.create(text, voice=voice, speed=self.speed, lang="en-us")
            except (ValueError, KeyError) as e:
                raise TtsError(self.name, f"couldn't speak with {voice}: {e}", 400) from e
        return _wav(samples, rate), "audio/wav"


def _wav(samples, rate: int) -> bytes:
    """float32 samples in [-1, 1] -> 16-bit mono WAV."""
    import numpy as np

    pcm = (np.clip(np.asarray(samples, dtype=np.float32), -1.0, 1.0) * 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(int(rate))
        wf.writeframes(pcm)
    return buf.getvalue()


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

    def synthesize_timed(self, voice: str, text: str) -> tuple[bytes, str, list[dict], str]:
        """MP3 plus visemes from ElevenLabs' per-character timings."""
        import base64

        if not self.api_key:
            raise TtsError(self.name, "ELEVENLABS_API_KEY is not set", 503)
        if not re.fullmatch(r"[A-Za-z0-9]{8,40}", voice):
            raise TtsError(self.name, "bad voice id", 400)
        client = self._client or httpx.Client(timeout=30.0)
        try:
            r = client.post(ELEVENLABS_TIMED_URL.format(voice_id=voice),
                            params={"output_format": "mp3_44100_128"},
                            headers={"xi-api-key": self.api_key, "accept": "application/json"},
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
        try:
            body = r.json()
            audio = base64.b64decode(body["audio_base64"])
        except (ValueError, KeyError, TypeError) as e:
            raise TtsError(self.name, "unexpected reply") from e
        al = body.get("alignment") or body.get("normalized_alignment") or {}
        try:
            track = vz.from_characters(al["characters"], al["character_start_times_seconds"],
                                       al["character_end_times_seconds"])
            return audio, "audio/mpeg", track, "characters"
        except (KeyError, TypeError, ValueError):
            return audio, "audio/mpeg", [], "none"


class TtsService:
    def __init__(self, voices_dir: Path, elevenlabs_key: str | None, default_voice: str | None = None,
                 own: OwnVoice | None = None):
        self.own = own or OwnVoice()
        self.piper = PiperEngine(voices_dir)
        self.kokoro = KokoroEngine(voices_dir, speed=self.own.offline_speed)
        self.eleven = ElevenLabsEngine(elevenlabs_key)
        self.default_voice = default_voice or "nami"

    # -- her own voice -----------------------------------------------------------
    def _ready(self, voice_id: str) -> bool:
        engine, _, voice = voice_id.partition(":")
        if engine == "kokoro":
            return self.kokoro.available and self.kokoro.installed(voice)
        if engine == "piper":
            return self.piper.available and self.piper.installed(voice)
        if engine == "elevenlabs":
            return self.eleven.available
        return False

    def offline_voice(self) -> str | None:
        """Her free local voice: the one picked in own_voice, else any Kokoro/Piper that's ready."""
        for cand in (self.own.offline_voice, "kokoro:af_heart", f"piper:{DEFAULT_PIPER_VOICE}"):
            if self._ready(cand):
                return cand
        return None

    def resolve(self, voice_id: str) -> str:
        """Turn "nami" into the concrete voice that will speak; other ids pass through."""
        if voice_id != "nami":
            return voice_id
        clone = self.own.reply_voice()
        if clone and self.eleven.available:
            return f"elevenlabs:{clone}"
        return self.offline_voice() or "browser"

    def speaking(self, voice_id: str) -> dict:
        """What Settings shows under the picker: which engine is actually talking."""
        real = self.resolve(voice_id)
        engine = real.partition(":")[0]
        own = voice_id == "nami" and engine == "elevenlabs"
        labels = {"elevenlabs": "ElevenLabs (cloud, paid)", "kokoro": "Kokoro (free, on this PC)",
                  "piper": "Piper (free, on this PC)", "browser": "your computer's built-in voice"}
        return {"voice": real, "engine": engine, "label": labels.get(engine, engine),
                "own_voice": own, "note": "her recorded voice" if own else
                ("closest free match to her voice" if voice_id == "nami" and engine in ("kokoro", "piper") else "")}

    def voices(self) -> list[dict]:
        own_name = self.own.name or "Nami"
        real = self.resolve("nami")
        desc = ("Her own recorded voice (ElevenLabs)." if real.startswith("elevenlabs:")
                else "Her own voice isn't recorded yet; uses the closest free voice on this PC."
                if real != "browser" else "Download a free voice below first.")
        out = [asdict(VoiceInfo("nami", "nami", f"{own_name}'s own voice", desc,
                                "licensed voice actor contract" if self.own.licensed else "see the voice it uses",
                                real != "browser"))]
        out += [asdict(v) for v in self.kokoro.voices() + self.piper.voices() + self.eleven.voices()]
        out.append(asdict(VoiceInfo("browser", "browser", "Windows voice", "Your computer's built-in voice.", "built in")))
        return out

    def engine(self, voice_id: str):
        engine, _, voice = voice_id.partition(":")
        if engine == "piper":
            return self.piper, voice
        if engine == "kokoro":
            return self.kokoro, voice
        if engine == "elevenlabs":
            return self.eleven, voice
        raise TtsError(engine or "tts", "unknown voice engine", 400)

    def synthesize(self, voice_id: str, text: str) -> tuple[bytes, str]:
        text = speakable(text)
        if not text:
            raise TtsError("tts", "nothing to say", 400)
        real = self.resolve(voice_id)
        if real == "browser":
            raise TtsError("tts", "no voice on this PC yet: use the browser voice or download one", 404)
        engine, voice = self.engine(real)
        return engine.synthesize(voice, text)

    def synthesize_timed(self, voice_id: str, text: str) -> tuple[bytes, str, list[dict], str]:
        """Audio plus a viseme track (see visemes.py) for lip sync that follows the words."""
        text = speakable(text)
        if not text:
            raise TtsError("tts", "nothing to say", 400)
        engine, voice = self.engine(voice_id)
        return engine.synthesize_timed(voice, text)
