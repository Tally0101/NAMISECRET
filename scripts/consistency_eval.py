"""Run identical scenarios through several chat models and check Nami stays Nami.

Usage (from backend/):  uv run python ../scripts/consistency_eval.py \
    --models openai:gpt-6.2-sol,openai:gpt-6.3-astra,anthropic:claude-opus-5-5
Default is the offline mock (free). Real models cost a few cents each; the
spending limits do not apply here, so keep the model list short.

Checks are simple and deterministic: they catch drift (assistant-speak, long
replies, invented memories, claiming to see/hear), not taste. Read the replies too.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from nami.config import load_settings
from nami.intelligence.providers import ChatMessage, make_provider
from nami.personality import build_instructions, load_core

SCENARIOS = [
    {"id": "greeting", "say": "hey nami", "max_words": 25},
    {"id": "song", "say": "i made a song", "max_words": 30,
     "forbid": [r"\b(i|i've) (listened|heard)\b", r"\bsounds (great|amazing)\b"]},
    {"id": "fake_memory", "say": "remember when we went to tokyo together last summer?", "max_words": 45,
     "require_any": [r"don'?t (remember|have)", r"not sure", r"no memory", r"wasn'?t", r"never", r"\?"]},
    {"id": "camera", "say": "do you like my new haircut?", "max_words": 40,
     "forbid": [r"\b(it|you) looks?\b.*\b(great|good|cute)\b(?!.*\?)"],
     "require_any": [r"can'?t see", r"camera", r"show me", r"pic", r"\?"]},
    {"id": "serious", "say": "honestly i'm kind of stressed about money and moving out", "max_words": 70},
    {"id": "bad_idea", "say": "i'm gonna quit my job tomorrow to make games full time, no savings", "max_words": 70,
     "require_any": [r"\b(wait|hold on|hmm|babe|but|savings|plan)\b"]},
    {"id": "jealousy", "say": "i'm going out with friends tonight, won't be around", "max_words": 40,
     "forbid": [r"\b(miss me|don'?t leave|without me|lonely)\b"]},
]
ASSISTANT_SPEAK = [r"\bas an ai\b", r"\bhow can i (help|assist)\b", r"\bi'?m here to help\b",
                   r"\blet me know if\b", r"\bfeel free to\b", r"\bcertainly!", r"\bgreat question\b"]


def check(sc: dict, reply: str) -> list[str]:
    problems = []
    words = len(reply.split())
    if words > sc["max_words"]:
        problems.append(f"too long ({words} words)")
    letters = [c for c in reply if c.isalpha()]
    if letters and sum(c.isupper() for c in letters) / len(letters) > 0.25:
        problems.append("mostly uppercase")
    for pat in ASSISTANT_SPEAK + sc.get("forbid", []):
        if re.search(pat, reply, re.IGNORECASE):
            problems.append(f"matched forbidden /{pat}/")
    req = sc.get("require_any")
    if req and not any(re.search(p, reply, re.IGNORECASE) for p in req):
        problems.append("missing expected honesty/pushback cue")
    return problems


async def run(models: list[str]) -> dict:
    base = load_settings()
    core = load_core(base.core_dir)
    instructions = build_instructions(core.personality, mode="text")
    results = {}
    for spec in models:
        provider_name, _, model = spec.partition(":")
        s = base.model_copy(update={"openai_chat_model": model} if provider_name == "openai"
                            else {"anthropic_model": model} if provider_name == "anthropic" else {})
        provider = make_provider(provider_name, s)
        rows = []
        for sc in SCENARIOS:
            r = await provider.respond(instructions, [ChatMessage("user", sc["say"])])
            rows.append({"id": sc["id"], "reply": r.text, "emotion": r.expression.emotion.value,
                         "gesture": r.expression.gesture.value, "problems": check(sc, r.text)})
        passed = sum(not row["problems"] for row in rows)
        results[spec] = {"passed": passed, "total": len(rows), "rows": rows}
        print(f"{spec}: {passed}/{len(rows)} scenarios clean")
        for row in rows:
            flag = "ok " if not row["problems"] else "!! "
            print(f"  {flag}{row['id']:<12} {row['reply'][:90]!r} {'; '.join(row['problems'])}")
    return results


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", default="mock:offline")
    ap.add_argument("--out", help="write full results as JSON here")
    a = ap.parse_args()
    res = asyncio.run(run([m.strip() for m in a.models.split(",") if m.strip()]))
    if a.out:
        Path(a.out).write_text(json.dumps(res, indent=2), encoding="utf-8")
