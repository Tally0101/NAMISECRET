"""Estimated API cost from token usage. Estimates only; see config/pricing.json."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class UsageReport:
    """Token usage in provider-neutral form. Realtime splits text vs audio."""

    model: str
    text_in: int = 0
    text_cached_in: int = 0
    text_out: int = 0
    audio_in: int = 0
    audio_cached_in: int = 0
    audio_out: int = 0


@dataclass
class CostBook:
    prices: dict[str, dict[str, float]] = field(default_factory=dict)

    @classmethod
    def load(cls, path: Path) -> CostBook:
        try:
            raw = json.loads(Path(path).read_text(encoding="utf-8"))
            return cls(prices=raw.get("models", {}))
        except (OSError, ValueError):
            return cls()

    def estimate(self, u: UsageReport) -> float | None:
        p = self.prices.get(u.model)
        if p is None or "text_in" not in p:
            return None
        def rate(key: str, fallback: str) -> float:
            return float(p.get(key, p.get(fallback, 0.0)))
        total = (
            u.text_in * rate("text_in", "text_in")
            + u.text_cached_in * rate("text_cached_in", "text_in")
            + u.text_out * rate("text_out", "text_out")
            + u.audio_in * rate("audio_in", "text_in")
            + u.audio_cached_in * rate("audio_cached_in", "audio_in")
            + u.audio_out * rate("audio_out", "text_out")
        )
        return round(total / 1_000_000, 6)


    def per_1k_chars(self, model: str, chars: int) -> float | None:
        """Character-priced models (text-to-speech): models.<id>.per_1k_chars."""
        p = self.prices.get(model)
        if p is None or "per_1k_chars" not in p:
            return None
        return round(float(p["per_1k_chars"]) * chars / 1000, 6)

    def per_minute(self, model: str, active_s: float, standby_s: float = 0.0) -> float | None:
        """Cost of per-minute models (GPT-Live): active and standby seconds."""
        p = self.prices.get(model)
        if not p or "active_per_min" not in p:
            return None
        return round((active_s * p["active_per_min"] + standby_s * p.get("standby_per_min", 0.0)) / 60, 6)


def realtime_usage_from_response_done(model: str, usage: dict) -> UsageReport:
    """Map an OpenAI Realtime `response.done` usage object to a UsageReport.

    Shape (OpenAI SDK types, Dec 2026): input_tokens, output_tokens,
    input_token_details{text_tokens,audio_tokens,cached_tokens,
    cached_tokens_details{text_tokens,audio_tokens}},
    output_token_details{text_tokens,audio_tokens}.
    """
    ind = usage.get("input_token_details") or {}
    outd = usage.get("output_token_details") or {}
    cached = ind.get("cached_tokens_details") or {}
    cached_text = int(cached.get("text_tokens") or 0)
    cached_audio = int(cached.get("audio_tokens") or 0)
    return UsageReport(
        model=model,
        text_in=max(0, int(ind.get("text_tokens") or 0) - cached_text),
        text_cached_in=cached_text,
        audio_in=max(0, int(ind.get("audio_tokens") or 0) - cached_audio),
        audio_cached_in=cached_audio,
        text_out=int(outd.get("text_tokens") or 0),
        audio_out=int(outd.get("audio_tokens") or 0),
    )
