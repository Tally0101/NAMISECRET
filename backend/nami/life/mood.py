"""Named moods on top of the bounded character state (feature 6).

The state engine (expression/state.py) keeps nine 0..1 values that drift back to
a baseline. Here those values plus the clock become one of a few moods people
can see and that Nami acts out: cheerful, excited, sleepy, focused and playfully
grumpy. Life events (a win, a loss streak, Tally coming back) nudge the values by
small capped amounts through `CharacterState.nudge`, so every change stays
gradual and fades on its own.

Project rule: no punishment, abandonment, guilt or dependency. Time away only
ever makes her *happy* to see Tally again, and "grumpy" is a short, theatrical
sulk about a game, never at Tally.
"""

from __future__ import annotations

from enum import Enum


class Mood(str, Enum):
    cheerful = "cheerful"
    excited = "excited"
    sleepy = "sleepy"
    focused = "focused"
    grumpy = "grumpy"      # playfully grumpy: dramatic, short, about a game, never at Tally


MOOD_LABELS = {
    Mood.cheerful: "cheerful",
    Mood.excited: "excited",
    Mood.sleepy: "sleepy",
    Mood.focused: "focused",
    Mood.grumpy: "playfully grumpy",
}

MOOD_EMOJI = {Mood.cheerful: "😊", Mood.excited: "🤩", Mood.sleepy: "😪", Mood.focused: "🎯", Mood.grumpy: "😤"}

# How to act it out (goes into her prompt). Subtle: colour, not a script.
MOOD_GUIDANCE = {
    Mood.cheerful: "You're in a good, easy-going mood.",
    Mood.excited: "You're buzzing: a bit faster, more exclamation, eager to do things.",
    Mood.sleepy: "You're sleepy: slower, softer, the odd yawn, shorter replies. Still glad Tally's here.",
    Mood.focused: "You're in the zone: a little terse and on-task, in a fun way.",
    Mood.grumpy: ("You're playfully grumpy about a game (dramatic pouting, demanding a rematch). "
                  "It's theatrical and short-lived, never aimed at Tally, and you cheer up quickly."),
}

# Life events -> small nudges (applied through CharacterState.nudge, which caps each step).
EVENT_NUDGES: dict[str, dict[str, float]] = {
    "game_win": {"happiness": 0.10, "excitement": 0.12, "energy": 0.05, "frustration": -0.08},
    "game_loss": {"frustration": 0.06, "playfulness": 0.04, "excitement": 0.04},
    "loss_streak": {"frustration": 0.12, "playfulness": 0.06},           # dramatic sulk, fades in minutes
    "game_together": {"happiness": 0.05, "affection": 0.04},             # finishing any game together
    "welcome_back": {"happiness": 0.12, "affection": 0.06, "energy": 0.05, "frustration": -0.12},
    "woken_up": {"energy": 0.08, "happiness": 0.04},                     # grumbles cutely, then happy
    "story": {"excitement": 0.06, "happiness": 0.05},                  # something new in her life
    "birthday": {"happiness": 0.12, "excitement": 0.12, "affection": 0.06},
}


def is_late(hour: int) -> bool:
    return hour >= 23 or hour < 6


def name_mood(values: dict[str, float], hour: int, *, asleep: bool = False) -> Mood:
    """Pick the mood that stands out most. Pure: same inputs, same mood."""
    v = values
    if asleep:
        return Mood.sleepy
    # a sulk about a game shows first, but only past a clear threshold (frustration is capped)
    if v.get("frustration", 0) >= 0.2:
        return Mood.grumpy
    if v.get("excitement", 0) >= 0.55 or (v.get("energy", 0) >= 0.75 and v.get("happiness", 0) >= 0.7):
        return Mood.excited
    sleepy_line = 0.45 if is_late(hour) else 0.3
    if v.get("energy", 1) <= sleepy_line:
        return Mood.sleepy
    if v.get("focus", 0) >= 0.7:
        return Mood.focused
    return Mood.cheerful


def clock_energy(hour: int) -> float:
    """Gentle pull on energy from the time of day (late night: lower). Small on purpose."""
    if is_late(hour):
        return -0.15
    if 6 <= hour < 8:
        return -0.05
    return 0.0


def describe(mood: Mood) -> str:
    return f"Your mood right now: {MOOD_LABELS[mood]}. {MOOD_GUIDANCE[mood]}"
