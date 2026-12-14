"""Timed mouth shapes (visemes) for the voices NAMI makes itself.

When we synthesise a reply we know what is being said, so the mouth can follow the actual
sounds instead of guessing from loudness. Three sources, best first:

  * Piper phoneme alignments: how many audio samples each phoneme got (piper-tts >= 1.9 with
    the [alignment] extra; the model is patched in memory, the file isn't changed).
  * Piper phonemes without alignments: the sentence's phonemes spread over that sentence's
    audio, vowels longer than consonants.
  * Characters: ElevenLabs "with-timestamps" gives a start/end time per character; for any
    other voice the text is spread evenly over the audio.

Output is a list of {"t": start s, "d": duration s, "v": viseme, "w": weight 0..1}. Visemes are
the five VRM mouth shapes (aa ih ou ee oh) plus "mm" (lips together: m, b, p) and "rest"
(mouth nearly closed: pauses). The frontend blends neighbours (coarticulation) and takes the
openness from the audio's loudness, so these only say which shape, not how wide.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence

VISEMES = ("aa", "ih", "ou", "ee", "oh", "mm", "rest")

# espeak-ng IPA (what Piper speaks from) -> (viseme, weight). Vowels are full weight; consonants
# are a lighter version of the closest lip shape. Anything not listed (k, g, h, ŋ ...) keeps the
# tongue inside, so it is a small "rest" and the mouth carries over from its neighbours.
_IPA: dict[str, tuple[str, float]] = {}
for chars, vis, w in (
    ("aɑæɐʌ", "aa", 1.0), ("ɒ", "oh", 1.0), ("ə", "aa", 0.55), ("ɜɚ", "ee", 0.6),
    ("iɪy", "ih", 1.0), ("eɛ", "ee", 1.0), ("oɔ", "oh", 1.0), ("uʊɯ", "ou", 1.0),
    ("j", "ih", 0.6), ("w", "ou", 0.8), ("ɹrɾ", "ou", 0.45),
    ("pbm", "mm", 1.0), ("fv", "ih", 0.35),
    ("ʃʒ", "ou", 0.55), ("θð", "ih", 0.3), ("sz", "ih", 0.4), ("tdnlɫ", "ee", 0.3),
):
    for c in chars:
        _IPA[c] = (vis, w)
_PAUSE = set(".,;:!?—…") | {"_"}
_IGNORE = set("ˈˌ̩̯̃ʲ^$")  # stress, diacritics, BOS/EOS markers
_LONG = "ː"

# letters -> visemes for character timings (ElevenLabs) and the plain-text fallback
_LETTER: dict[str, tuple[str, float]] = {
    "a": ("aa", 1.0), "e": ("ee", 0.9), "i": ("ih", 1.0), "y": ("ih", 0.7), "o": ("oh", 1.0),
    "u": ("ou", 1.0), "w": ("ou", 0.8), "r": ("ou", 0.4), "q": ("ou", 0.5),
    "m": ("mm", 1.0), "b": ("mm", 1.0), "p": ("mm", 1.0), "f": ("ih", 0.35), "v": ("ih", 0.35),
    "s": ("ih", 0.4), "z": ("ih", 0.4), "c": ("ih", 0.35), "j": ("ou", 0.5),
    "t": ("ee", 0.3), "d": ("ee", 0.3), "n": ("ee", 0.3), "l": ("ee", 0.3),
}

_VOWEL_LEN, _CONS_LEN, _GAP_LEN, _PAUSE_LEN = 1.0, 0.55, 0.35, 1.6


def _ipa(ph: str) -> tuple[str, float] | None:
    """One Piper phoneme (may carry stress/length marks) -> viseme, or None to skip it."""
    if ph in _PAUSE:
        return ("rest", 0.0)
    if ph.isspace():
        return ("rest", 0.15)
    for c in ph:
        if c in _IGNORE or c == _LONG:
            continue
        return _IPA.get(c, ("rest", 0.2))
    return None


def _letter(ch: str) -> tuple[str, float]:
    if ch.isspace():
        return ("rest", 0.15)
    if ch in _PAUSE or not ch.isalnum():
        return ("rest", 0.0)
    return _LETTER.get(ch.lower(), ("rest", 0.2))


def _merge(items: Iterable[tuple[float, float, str, float]]) -> list[dict]:
    """Join neighbours with the same viseme and weight; drop zero-length items; round to ms."""
    out: list[dict] = []
    for t, d, v, w in items:
        t, d, w = float(t), float(d), float(w)   # numpy numbers from Piper don't serialise
        if d <= 0:
            continue
        w = round(max(0.0, min(1.0, w)), 2)
        last = out[-1] if out else None
        if last and last["v"] == v and last["w"] == w and abs(last["t"] + last["d"] - t) < 0.002:
            last["d"] = round(t + d - last["t"], 3)
            continue
        out.append({"t": round(t, 3), "d": round(d, 3), "v": v, "w": w})
    return out


def from_alignments(items: Sequence[tuple[str, float]], start: float = 0.0) -> list[dict]:
    """(phoneme, seconds) pairs in order, as Piper aligns them, starting at `start` seconds."""
    t, out = start, []
    prev: tuple[str, float] | None = None
    for ph, secs in items:
        m = _ipa(ph) if ph not in ("^", "$") else ("rest", 0.0)
        if m is None:
            m = prev or ("rest", 0.0)   # a bare length mark: hold the previous sound
        out.append((t, max(0.0, secs), m[0], m[1]))
        prev, t = m, t + max(0.0, secs)
    return _merge(out)


def from_phonemes(phonemes: Sequence[str], duration: float, start: float = 0.0) -> list[dict]:
    """A sentence's phonemes spread over its audio when there are no alignments."""
    marks: list[tuple[str, float, float]] = []   # viseme, weight, relative length
    for ph in phonemes:
        if ph == _LONG and marks:
            v, w, ln = marks[-1]
            marks[-1] = (v, w, ln * 1.6)
            continue
        m = _ipa(ph)
        if m is None:
            continue
        ln = _PAUSE_LEN if ph in _PAUSE else _GAP_LEN if ph.isspace() else (
            _VOWEL_LEN if m[1] >= 0.55 and m[0] in ("aa", "ih", "ou", "ee", "oh") else _CONS_LEN)
        marks.append((m[0], m[1], ln))
    return _spread(marks, duration, start)


def from_characters(chars: Sequence[str], starts: Sequence[float], ends: Sequence[float]) -> list[dict]:
    """Per-character timings (ElevenLabs alignment) -> visemes."""
    out = []
    for ch, a, b in zip(chars, starts, ends):
        v, w = _letter(ch)
        out.append((float(a), max(0.0, float(b) - float(a)), v, w))
    return _merge(out)


def from_text(text: str, duration: float, start: float = 0.0) -> list[dict]:
    """Last resort: the text spread over the audio (vowels and pauses get more time)."""
    marks = []
    for ch in text:
        v, w = _letter(ch)
        ln = _PAUSE_LEN if ch in _PAUSE else _GAP_LEN if ch.isspace() else (
            _VOWEL_LEN if v in ("aa", "ih", "ou", "ee", "oh") and w >= 0.7 else _CONS_LEN)
        marks.append((v, w, ln))
    return _spread(marks, duration, start)


def _spread(marks: list[tuple[str, float, float]], duration: float, start: float) -> list[dict]:
    total = sum(m[2] for m in marks)
    if total <= 0 or duration <= 0:
        return []
    k, t, out = duration / total, start, []
    for v, w, ln in marks:
        out.append((t, ln * k, v, w))
        t += ln * k
    return _merge(out)
