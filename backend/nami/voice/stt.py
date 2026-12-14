"""Local speech-to-text for free voice calls (no OpenAI key needed).

faster-whisper 1.2.1 (MIT, CTranslate2) on the CPU with int8 weights. The model
("base.en" by default, about 140 MB; "base" multilingual when Nami speaks Spanish,
Portuguese or Japanese, see nami/language.py) downloads once into data/whisper on first
use, then runs offline. The app sends 16 kHz mono 16-bit WAV clips cut by its
own voice detector, so no ffmpeg/decoding step is needed here.
"""

from __future__ import annotations

import asyncio
import io
import threading
import wave
from pathlib import Path
from typing import Protocol

MAX_SECONDS = 30
RATE = 16_000


# what Whisper "hears" in breath, clicks and room noise: never a real turn
NOISE_TEXT = {"", "you", "thank you", "thank you.", "thanks for watching", "thanks for watching!",
              "bye", "bye.", ".", "...", "uh", "um", "hmm"}


def clean_transcript(text: str) -> str:
    t = " ".join(text.split())
    return "" if t.lower().strip(" .!?,") in {n.strip(" .!?,") for n in NOISE_TEXT} else t


class SttError(Exception):
    pass


class Transcriber(Protocol):
    def status(self) -> dict: ...
    async def transcribe(self, wav: bytes) -> str: ...
    async def warm_up(self) -> None: ...


def read_wav(data: bytes):
    """16 kHz mono 16-bit PCM WAV -> float32 samples in [-1, 1]."""
    import numpy as np

    try:
        with wave.open(io.BytesIO(data)) as w:
            if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != RATE:
                raise SttError("audio must be 16 kHz mono 16-bit WAV")
            n = w.getnframes()
            if n > RATE * MAX_SECONDS:
                raise SttError(f"clip longer than {MAX_SECONDS} s")
            frames = w.readframes(n)
    except (wave.Error, EOFError) as e:
        raise SttError("not a WAV file") from e
    return np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0


class LocalTranscriber:
    engine = "faster-whisper"

    def __init__(self, model: str, models_dir: Path, threads: int = 0, language: str = "en"):
        self.model_name = model
        self.language = language
        self.models_dir = models_dir
        self.threads = threads
        self._model = None
        self._state = "not_loaded"   # not_loaded | loading | ready | error
        self._error: str | None = None
        self._lock = threading.Lock()

    def status(self) -> dict:
        return {"engine": self.engine, "model": self.model_name, "language": self.language,
                "state": self._state, "error": self._error}

    def set_language(self, code: str, model: str) -> None:
        """Switch language; a different model (base.en <-> base) loads (or downloads) on next use."""
        with self._lock:
            self.language = code
            if model != self.model_name:
                self.model_name, self._model, self._state, self._error = model, None, "not_loaded", None

    def _load(self):
        with self._lock:
            if self._model is not None:
                return self._model
            self._state, self._error = "loading", None
            try:
                from faster_whisper import WhisperModel

                self.models_dir.mkdir(parents=True, exist_ok=True)
                self._model = WhisperModel(self.model_name, device="cpu", compute_type="int8",
                                           cpu_threads=self.threads, download_root=str(self.models_dir))
            except Exception as e:  # download or load failure: report it, try again next time
                self._state, self._error = "error", f"{type(e).__name__}: {e}"[:300]
                raise SttError(f"speech-to-text model couldn't load ({self._error})") from e
            self._state = "ready"
            return self._model

    def _run(self, wav: bytes) -> str:
        audio = read_wav(wav)
        if len(audio) < RATE // 4:
            return ""
        model = self._load()
        lang = "en" if self.model_name.endswith(".en") else (self.language or None)
        segments, _info = model.transcribe(audio, language=lang, beam_size=1,
                                           condition_on_previous_text=False, vad_filter=False)
        return clean_transcript(" ".join(s.text.strip() for s in segments))

    async def transcribe(self, wav: bytes) -> str:
        return await asyncio.to_thread(self._run, wav)

    async def warm_up(self) -> None:
        await asyncio.to_thread(self._load)
