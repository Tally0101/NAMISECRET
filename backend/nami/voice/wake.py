"""'Hey Nami' wake word: listens on the PC's microphone and starts a call when it hears her name.

Off by default. Turned on in Settings, it reads the microphone here in the backend (so it keeps
working while the window is minimised or a game is in front) in 80 ms frames and runs a small
LiveKit WakeWord model (livekit-wakeword, Apache-2.0) on the CPU. Audio stays in memory, is
never saved and never sent anywhere; only "heard it" events leave this module.

The listener is paused (microphone closed) while she is talking, during a call, and while the
Discord bot is in a voice channel, so she doesn't wake herself up.

The model file is trained once by a developer (docs/WAKE_WORD.md) and lives at
assets/wake/hey_nami.onnx (or NAMI_WAKE_MODEL). Without it the feature reports "no model"
and stays off.
"""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

log = logging.getLogger(__name__)

RATE = 16_000
FRAME = 1280                 # 80 ms at 16 kHz: one model step
REFRACTORY_S = 2.5           # ignore the tail of the same "hey nami"
PAUSE_REASONS = ("speaking", "call", "discord", "user")
DEFAULT_SENSITIVITY = 0.5


def threshold_for(sensitivity: float) -> float:
    """Slider 0 (strict) .. 1 (eager) -> model score threshold 0.85 .. 0.35. 0.5 -> 0.6.
    Stricter than the library's 0.5 default in the middle: false wake-ups during games
    annoy more than a repeated "hey Nami"."""
    s = min(max(float(sensitivity), 0.0), 1.0)
    return round(0.85 - 0.5 * s, 3)


class Mic(Protocol):
    def read(self) -> Any: ...      # next FRAME samples, int16 mono
    def close(self) -> None: ...


class Model(Protocol):
    def predict(self, audio: Any) -> dict[str, float]: ...
    def reset(self) -> None: ...


@dataclass
class Detector:
    """Pure decision step: score in, "fire?" out. Tested without a microphone or model."""
    threshold: float = threshold_for(DEFAULT_SENSITIVITY)
    refractory: float = REFRACTORY_S
    _last: float = field(default=-1e9, repr=False)

    def step(self, score: float, now: float) -> bool:
        if score < self.threshold or now - self._last < self.refractory:
            return False
        self._last = now
        return True


class SoundDeviceMic:
    """16 kHz mono int16 from the default (or chosen) input through PortAudio."""

    def __init__(self, device: int | str | None = None):
        import sounddevice as sd   # lazy: PortAudio may be missing on dev machines

        self._s = sd.InputStream(samplerate=RATE, channels=1, dtype="int16", blocksize=FRAME, device=device)
        self._s.start()

    def read(self):
        data, _overflow = self._s.read(FRAME)
        return data.reshape(-1)

    def close(self) -> None:
        try:
            self._s.stop()
            self._s.close()
        except Exception:   # already closed / device gone
            pass


def _load_model(path: Path) -> Model:
    from livekit.wakeword import WakeWordModel

    return WakeWordModel(models=[path])


def check_runtime() -> str | None:
    """Why the listener can't run on this machine, or None if it can."""
    try:
        import livekit.wakeword  # noqa: F401
    except ImportError:
        return "livekit-wakeword isn't installed (run: uv sync in backend)"
    try:
        import sounddevice  # noqa: F401
    except (ImportError, OSError):
        return "no microphone library (sounddevice / PortAudio) on this computer"
    return None


class WakeService:
    def __init__(self, model_path: Path, state_file: Path, *,
                 mic_factory: Callable[[], Mic] | None = None,
                 model_factory: Callable[[Path], Model] | None = None,
                 runtime_check: Callable[[], str | None] = check_runtime,
                 extra_pause: Callable[[], str | None] = lambda: None,
                 clock: Callable[[], float] = time.monotonic):
        self.model_path = model_path
        self.state_file = state_file
        self._mic_factory = mic_factory or SoundDeviceMic
        self._model_factory = model_factory or _load_model
        self._runtime_check = runtime_check
        self._extra_pause = extra_pause      # e.g. "discord" while the bot sits in a call
        self._clock = clock
        self.enabled = False
        self.sensitivity = DEFAULT_SENSITIVITY
        self._load_state()
        self.detector = Detector(threshold_for(self.sensitivity))
        self.paused: set[str] = set()
        self.listening = False             # microphone open and being checked right now
        self.error: str | None = None
        self.hits = 0
        self.last_hit: float | None = None
        self.peak = 0.0                    # highest score in the last few seconds (Settings meter)
        self._peak_at = 0.0
        self._step_ms = 0.0                # measured model time per 80 ms step (moving average)
        self._lock = threading.Lock()
        self._wake = threading.Event()     # nudges the loop when settings change
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._subs: set[tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = set()

    # -- settings ------------------------------------------------------------
    def _load_state(self) -> None:
        try:
            d = json.loads(self.state_file.read_text(encoding="utf-8"))
            self.enabled = bool(d.get("enabled", False))
            self.sensitivity = min(max(float(d.get("sensitivity", DEFAULT_SENSITIVITY)), 0.0), 1.0)
        except (OSError, ValueError, TypeError):
            pass

    def _save_state(self) -> None:
        try:
            self.state_file.parent.mkdir(parents=True, exist_ok=True)
            self.state_file.write_text(json.dumps({"enabled": self.enabled, "sensitivity": self.sensitivity}),
                                       encoding="utf-8")
        except OSError as e:
            log.warning("wake: couldn't save settings: %s", e)

    @property
    def model_present(self) -> bool:
        return self.model_path.is_file()

    def unavailable(self) -> str | None:
        if not self.model_present:
            return "no wake-word model yet (see docs/WAKE_WORD.md)"
        return self._runtime_check()

    def configure(self, enabled: bool | None = None, sensitivity: float | None = None) -> dict:
        if sensitivity is not None:
            self.sensitivity = min(max(float(sensitivity), 0.0), 1.0)
            self.detector.threshold = threshold_for(self.sensitivity)
        if enabled is not None:
            if enabled and (why := self.unavailable()):
                self.enabled = False
                self.error = why
            else:
                self.enabled = bool(enabled)
                self.error = None
        self._save_state()
        if self.enabled:
            self.start()
        self._wake.set()
        return self.status()

    def pause(self, reason: str, on: bool) -> dict:
        if reason not in PAUSE_REASONS:
            raise ValueError(f"unknown pause reason: {reason}")
        with self._lock:
            (self.paused.add if on else self.paused.discard)(reason)
        self._wake.set()
        return self.status()

    def _pause_reasons(self) -> list[str]:
        r = sorted(self.paused)
        extra = self._extra_pause()
        if extra and extra not in r:
            r.append(extra)
        return r

    def status(self) -> dict:
        why = self.unavailable()
        return {
            "enabled": self.enabled, "listening": self.listening, "available": why is None,
            "reason": why, "error": self.error, "paused": self._pause_reasons(),
            "sensitivity": self.sensitivity, "threshold": self.detector.threshold,
            "peak": round(self.peak, 3), "hits": self.hits,
            # model time per second of audio, measured on this PC (12.5 steps a second)
            "cpu_ms_per_s": round(self._step_ms * RATE / FRAME, 2) if self._step_ms else None,
            "model": self.model_path.name if self.model_present else None,
        }

    # -- events (SSE) --------------------------------------------------------
    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=20)
        self._subs.add((asyncio.get_running_loop(), q))
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        self._subs = {s for s in self._subs if s[1] is not q}

    def _publish(self, event: dict) -> None:
        for loop, q in list(self._subs):
            def put(q=q):
                if not q.full():
                    q.put_nowait(event)
            try:
                loop.call_soon_threadsafe(put)
            except RuntimeError:   # loop closed
                self.unsubscribe(q)

    # -- the listening loop --------------------------------------------------
    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, name="nami-wake", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        if self._thread:
            self._thread.join(timeout=2)
        self._thread = None

    def _should_listen(self) -> bool:
        return self.enabled and not self._pause_reasons() and not self._stop.is_set()

    def _run(self) -> None:
        model: Model | None = None
        while not self._stop.is_set():
            if not self._should_listen():
                self._set_listening(False)
                self._wake.wait(0.5)
                self._wake.clear()
                continue
            try:
                if model is None:
                    model = self._model_factory(self.model_path)
                mic = self._mic_factory()
            except Exception as e:   # model or microphone failed to open
                self.error = f"couldn't start listening: {e}"
                log.warning("wake: %s", self.error)
                self.enabled = False
                self._set_listening(False)
                continue
            self.error = None
            model.reset()
            self._set_listening(True)
            try:
                self._listen(mic, model)
            except Exception as e:
                self.error = f"microphone stopped: {e}"
                log.warning("wake: %s", self.error)
            finally:
                mic.close()
                self._set_listening(False)
        self._set_listening(False)

    def _listen(self, mic: Mic, model: Model) -> None:
        while self._should_listen():
            frame = mic.read()
            t0 = time.perf_counter()
            scores = model.predict(frame)
            ms = (time.perf_counter() - t0) * 1000
            self._step_ms = ms if not self._step_ms else self._step_ms * 0.98 + ms * 0.02
            score = max(scores.values(), default=0.0)
            now = self._clock()
            if score > self.peak or now - self._peak_at > 3:
                self.peak, self._peak_at = score, now
            if self.detector.step(score, now):
                self.hits += 1
                self.last_hit = time.time()
                model.reset()
                self._publish({"type": "wake", "score": round(score, 3), "at": self.last_hit})

    def _set_listening(self, on: bool) -> None:
        if on != self.listening:
            self.listening = on
            self._publish({"type": "status", "listening": on})
