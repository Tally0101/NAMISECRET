"""Mini-game questions (feature 3): trivia nights and "How well do you know me?".

Trivia comes from her chat model in batches, in a strict one-line-per-question format that is
checked here (4 different choices, one right answer, short text). Good batches are cached on
disk per topic, so a trivia night costs one model call and replays cost nothing. Offline (or
when the model's batch is bad) a small built-in bank is used.

"How well do you know me?" questions are made from Tally's approved memories. They are built
for the prompt and the screen only: never cached, never written to disk.
"""

from __future__ import annotations

import logging
import json
import random
import re
import time
from dataclasses import asdict, dataclass
from pathlib import Path

from ..intelligence.providers import ChatMessage

BATCH = 8
MAX_Q = 200
MAX_CHOICE = 80
TOPICS = ("general", "video games", "anime", "science", "music", "movies", "food", "animals", "space", "geography")
CACHE_PER_TOPIC = 40


@dataclass
class Question:
    q: str
    choices: list[str]
    answer: int
    note: str = ""


BUILTIN: dict[str, list[Question]] = {
    "general": [
        Question("How many sides does a hexagon have?", ["5", "6", "7", "8"], 1),
        Question("Which planet is known as the Red Planet?", ["Venus", "Jupiter", "Mars", "Mercury"], 2),
        Question("What is the largest ocean on Earth?", ["Atlantic", "Indian", "Arctic", "Pacific"], 3),
        Question("How many minutes are in a day?", ["1,440", "1,240", "1,640", "960"], 0),
        Question("Which gas do plants take in for photosynthesis?", ["Oxygen", "Carbon dioxide", "Nitrogen", "Helium"], 1),
        Question("What is the freezing point of water in Fahrenheit?", ["0°F", "22°F", "32°F", "40°F"], 2),
        Question("Which is the smallest prime number?", ["0", "1", "2", "3"], 2),
        Question("How many legs does a spider have?", ["6", "8", "10", "12"], 1),
    ],
    "video games": [
        Question("In Tetris, how many squares make up each piece?", ["3", "4", "5", "6"], 1),
        Question("Which company makes the PlayStation consoles?", ["Nintendo", "Microsoft", "Sega", "Sony"], 3),
        Question("Pong, one of the first arcade hits, simulates which sport?", ["Tennis/table tennis", "Golf", "Soccer", "Bowling"], 0),
        Question("In Minecraft, what material do you need to mine diamonds at minimum?", ["Stone pickaxe", "Iron pickaxe", "Gold pickaxe", "Wooden pickaxe"], 1),
        Question("What does 'NPC' stand for?", ["New Player Character", "Non-player character", "Network play client", "No points collected"], 1),
        Question("Which genre is about placing towers to stop waves of enemies?", ["Tower defense", "Rhythm", "Roguelike", "Visual novel"], 0),
        Question("What does 'GG' usually mean at the end of a match?", ["Get going", "Good game", "Great graphics", "Game glitch"], 1),
        Question("In most games, what does 'respawn' mean?", ["Save the game", "Come back after dying", "Change your outfit", "Skip a level"], 1),
    ],
    "space": [
        Question("Which planet has the most famous rings?", ["Mars", "Saturn", "Earth", "Mercury"], 1),
        Question("What is the closest star to Earth?", ["Sirius", "Polaris", "The Sun", "Alpha Centauri A"], 2),
        Question("Roughly how long does sunlight take to reach Earth?", ["8 seconds", "8 minutes", "8 hours", "8 days"], 1),
        Question("Which is the largest planet in our solar system?", ["Saturn", "Neptune", "Jupiter", "Uranus"], 2),
    ],
    "animals": [
        Question("What is a group of crows called?", ["A murder", "A pride", "A pod", "A gaggle"], 0),
        Question("Which mammal can truly fly?", ["Flying squirrel", "Bat", "Sugar glider", "Colugo"], 1),
        Question("How many hearts does an octopus have?", ["1", "2", "3", "4"], 2),
        Question("What do cats do when they 'knead' with their paws?", ["Hunt", "Show comfort", "Clean", "Warn you"], 1),
    ],
}


class TriviaError(ValueError):
    pass


def _clean(text: str, limit: int) -> str:
    return " ".join(str(text or "").split())[:limit].strip()


def parse_batch(raw: str) -> list[Question]:
    """Lines of `question | choice A | choice B | choice C | choice D | right letter`.

    Anything malformed is dropped (never repaired): wrong field count, empty or duplicate
    choices, a right answer that isn't A-D, overlong text."""
    out: list[Question] = []
    seen: set[str] = set()
    for line in (raw or "").splitlines():
        line = re.sub(r"^\s*(\d+[.)]|[-*])\s*", "", line.strip())
        parts = [p.strip() for p in line.split("|")]
        if len(parts) != 6:
            continue
        q, *choices, letter = parts
        letter = letter.strip().upper().rstrip(".)")
        if letter not in ("A", "B", "C", "D"):
            continue
        q = _clean(q, MAX_Q + 1)
        choices = [_clean(c, MAX_CHOICE + 1) for c in choices]
        if not q.endswith("?") or len(q) > MAX_Q or len(q) < 8:
            continue
        if any(not c or len(c) > MAX_CHOICE for c in choices):
            continue
        if len({c.lower() for c in choices}) != 4 or q.lower() in seen:
            continue
        seen.add(q.lower())
        out.append(Question(q, choices, "ABCD".index(letter)))
    return out


def batch_prompt(topic: str, avoid: list[str]) -> str:
    skip = "\n".join(f"- {q}" for q in avoid[-12:]) or "- (none)"
    return (f"[app: trivia night, Tally didn't type this] Write {BATCH} fun multiple-choice trivia questions about "
            f"{topic}, mixed difficulty, with facts you are sure are true. Reply with ONLY {BATCH} lines, each exactly:\n"
            "question? | choice A | choice B | choice C | choice D | letter of the right answer\n"
            "No numbering, no extra text. Don't repeat these:\n" + skip)


class TriviaBank:
    def __init__(self, cache_path: Path):
        self.path = cache_path

    def _load(self) -> dict[str, list[dict]]:
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    def cached(self, topic: str) -> list[Question]:
        return [Question(**q) for q in self._load().get(topic, [])]

    def save(self, topic: str, qs: list[Question]) -> None:
        data = self._load()
        have = {q["q"].lower() for q in data.get(topic, [])}
        data[topic] = (data.get(topic, []) + [asdict(q) for q in qs if q.q.lower() not in have])[-CACHE_PER_TOPIC:]
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")

    @staticmethod
    def builtin(topic: str) -> list[Question]:
        return list(BUILTIN.get(topic) or [q for qs in BUILTIN.values() for q in qs])

    async def round(self, topic: str, provider, budget_check, record_cost, *, fresh: bool = False,
                    n: int = BATCH, rng: random.Random | None = None) -> dict:
        """Questions for one round: cache, else model (then cached), else built-in."""
        topic = topic if topic in TOPICS else "general"
        rng = rng or random.Random()
        cached = self.cached(topic)
        source = "cache"
        pool = cached
        if (fresh or len(cached) < n) and getattr(provider, "name", "mock") != "mock":
            try:
                budget_check()
                result = await provider.respond(
                    "You are Nami, hosting a friendly trivia night. Follow the format exactly.",
                    [ChatMessage("user", batch_prompt(topic, [q.q for q in cached]))])
                record_cost(result)
                made = parse_batch(result.text)
                if len(made) >= n // 2:
                    self.save(topic, made)
                    pool, source = made + [q for q in cached if q.q not in {m.q for m in made}], "model"
            except Exception:  # noqa: BLE001 - provider down / budget: fall back below
                logging.getLogger("nami").warning("trivia: model questions failed, using the built-in ones", exc_info=True)
                pass
        if len(pool) < n:
            extra = [q for q in self.builtin(topic) if q.q not in {p.q for p in pool}]
            if not pool:
                source = "builtin"
            pool = pool + extra
        pick = pool[:n] if source == "model" else rng.sample(pool, min(n, len(pool)))
        return {"topic": topic, "source": source, "questions": [asdict(q) for q in pick]}


# -- "How well do you know me?" --------------------------------------------------

KNOWME_PROMPT = """[app: quiz game, Tally didn't type this] You're playing "How well do you know me?" with Tally,
but this round YOU quiz Tally about what you know about Tally, to see if you remember right.
Use ONLY these remembered facts (don't invent anything):
{facts}
Write {n} playful multiple-choice questions, each about one fact above, phrased to Tally ("What's your...?").
The right answer must come from the fact; the 3 wrong choices must be plausible but clearly wrong.
Reply with ONLY {n} lines, each exactly:
question? | choice A | choice B | choice C | choice D | letter of the right answer"""


def knowme_facts(memories: list, k: int = 8, rng: random.Random | None = None) -> list[str]:
    """Approved facts about Tally (not jokes or guesses), shuffled."""
    rng = rng or random.Random()
    facts = [m.text for m in memories
             if getattr(m, "kind", "fact") == "fact" and getattr(m, "origin", "") != "game" and len(m.text) >= 8]
    rng.shuffle(facts)
    return facts[:k]


async def knowme_round(memories: list, provider, budget_check, record_cost, n: int = 5,
                       rng: random.Random | None = None) -> dict:
    facts = knowme_facts(memories, k=max(n + 3, 8), rng=rng)
    if len(facts) < 2:
        return {"questions": [], "reason": "Nami doesn't remember enough about you yet. Tell her more, or add "
                                         "memories in the 🧠 panel."}
    if getattr(provider, "name", "mock") == "mock":
        return {"questions": [], "reason": "This game needs an AI key (NVIDIA is free)."}
    budget_check()
    prompt = KNOWME_PROMPT.format(facts="\n".join(f"- {f}" for f in facts), n=n)
    result = await provider.respond("You are Nami, playing a friendly quiz. Follow the format exactly.",
                                    [ChatMessage("user", prompt)])
    record_cost(result)
    qs = parse_batch(result.text)[:n]
    if not qs:
        return {"questions": [], "reason": "Nami fumbled the questions. Try again?"}
    return {"questions": [asdict(q) for q in qs], "made_at": time.time()}
