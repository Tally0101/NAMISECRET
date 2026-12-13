"""Nami's body and webcam in her room: validated actions and what's happening now.

The model may ask for one action per reply (text chat: the `action` field of the
reply schema; voice calls: realtime function tools). Actions are validated here,
the frontend performs them, then reports the result to /api/scene. Only the
reported result counts: the prompt tells Nami what has actually happened, so she
never claims to have walked somewhere or shown something before it's done.
"""

from __future__ import annotations

import time
from collections import deque
from enum import Enum

from pydantic import BaseModel, Field


class Place(str, Enum):
    center = "center"      # middle of the room, on the cat rug
    desk = "desk"          # gaming desk with dual monitors, mic arm, lava lamp
    bed = "bed"            # bed under the window, leopard throw, plushies
    window = "window"      # night-city window with blinds and star lights
    tv = "tv"              # CRT on the shelf unit with retro consoles
    shelves = "shelves"    # game shelves, vines and the neon cat sign


class Shot(str, Enum):
    face = "face"            # close, like a video call (default)
    full_body = "full_body"  # her whole body
    room = "room"            # wide shot of the whole room
    follow = "follow"        # follows her as she moves


class Game(str, Enum):
    rally = "rally"        # Neon Rally: original paddle-and-ball versus game, Tally vs Nami
    console = "console"    # the emulator game Tally set up in the Play panel (e.g. FF7); Nami plays, Tally watches


GAME_LABELS = {Game.rally: "Neon Rally (a paddle-and-ball versus game on screen)",
               Game.console: "the console game Tally set up in the emulator (like FF7): "
                             "you hold the controller and play while Tally watches"}


class ActionType(str, Enum):
    none = "none"
    walk_to = "walk_to"    # target: a Place
    camera = "camera"      # target: a Shot or a Place (point the webcam at it)
    tour = "tour"          # target: none; walks around showing each spot
    play = "play"          # target: a Game; opens it with Tally as player 1, you as player 2


PLACE_LABELS = {
    Place.center: "the middle of the room",
    Place.desk: "your desk",
    Place.bed: "your bed",
    Place.window: "the window",
    Place.tv: "the CRT and consoles",
    Place.shelves: "the game shelves",
}
TARGETS = [p.value for p in Place] + [s.value for s in Shot] + [g.value for g in Game] + ["none"]


class SceneAction(BaseModel):
    type: ActionType = ActionType.none
    target: str = "none"


def validate_action(raw: object) -> SceneAction | None:
    """Untrusted model output -> a valid action, or None (nothing to do)."""
    if not isinstance(raw, dict):
        return None
    try:
        t = ActionType(raw.get("type", "none"))
    except ValueError:
        return None
    target = str(raw.get("target", "none"))
    places = {p.value for p in Place}
    shots = {s.value for s in Shot}
    if t is ActionType.walk_to and target in places:
        return SceneAction(type=t, target=target)
    if t is ActionType.camera and (target in places or target in shots):
        return SceneAction(type=t, target=target)
    if t is ActionType.tour:
        return SceneAction(type=t, target="none")
    if t is ActionType.play and target in {g.value for g in Game}:
        return SceneAction(type=t, target=target)
    return None


ACTION_SCHEMA: dict = {
    "type": "object",
    "properties": {
        "type": {"type": "string", "enum": [a.value for a in ActionType]},
        "target": {"type": "string", "enum": TARGETS},
    },
    "required": ["type", "target"],
    "additionalProperties": False,
}

# Realtime (voice call) function tools: same actions, same validation.
REALTIME_TOOLS: list[dict] = [
    {"type": "function", "name": "walk_to",
     "description": "Walk to a spot in your room. Only say you're there after the result says ok.",
     "parameters": {"type": "object", "properties": {"place": {"type": "string", "enum": [p.value for p in Place]}},
                    "required": ["place"]}},
    {"type": "function", "name": "camera",
     "description": "Aim your webcam: at your face, your full body, the whole room, following you, or at a spot.",
     "parameters": {"type": "object", "properties": {"target": {"type": "string",
                    "enum": [s.value for s in Shot] + [p.value for p in Place]}}, "required": ["target"]}},
    {"type": "function", "name": "play_game",
     "description": "Start a game. rally: Neon Rally, Tally vs you. console: the emulator game Tally set up (like FF7); you play it while Tally watches. Only say it started after the result says ok.",
     "parameters": {"type": "object", "properties": {"game": {"type": "string", "enum": [g.value for g in Game]}},
                    "required": ["game"]}},
    {"type": "function", "name": "tour",
     "description": "Walk around the room showing each spot on your webcam, then come back.",
     "parameters": {"type": "object", "properties": {}}},
]


class SceneEvent(BaseModel):
    type: ActionType
    target: str = "none"
    ok: bool
    detail: str = Field(default="", max_length=200)


class SceneReport(BaseModel):
    location: Place | None = None
    camera: str | None = Field(default=None, max_length=20)
    walking: bool | None = None
    # game in progress, e.g. "rally: Tally 3, you 2 (normal)"; "" when no game is open
    playing: str | None = Field(default=None, max_length=80)
    event: SceneEvent | None = None


class SceneStatus:
    """What the frontend last reported (runtime only, not persisted)."""

    def __init__(self, clock=time.time):
        self.location = Place.center
        self.camera = Shot.face.value
        self.walking = False
        self.playing = ""
        self.events: deque[tuple[float, SceneEvent]] = deque(maxlen=4)
        self._clock = clock

    def report(self, r: SceneReport) -> None:
        if r.location is not None:
            self.location = r.location
        if r.camera is not None and r.camera in TARGETS:
            self.camera = r.camera
        if r.walking is not None:
            self.walking = r.walking
        if r.playing is not None:
            self.playing = r.playing
        if r.event is not None:
            self.events.append((self._clock(), r.event))

    def snapshot(self) -> dict:
        return {"location": self.location.value, "camera": self.camera, "walking": self.walking,
                "playing": self.playing,
                "events": [e.model_dump() | {"at": t} for t, e in self.events]}

    def describe(self) -> str:
        cam = {"face": "on your face, like a video call", "full_body": "showing your whole body",
               "room": "showing the whole room", "follow": "following you"}.get(
            self.camera, f"pointed at {PLACE_LABELS.get(Place(self.camera), self.camera)}"
            if self.camera in {p.value for p in Place} else self.camera)
        lines = [f"You are standing at {PLACE_LABELS[self.location]}." +
                 (" You are walking right now." if self.walking else ""),
                 f"Your webcam is {cam}."]
        if self.playing:
            lines.append(f"You are playing a game with Tally right now: {self.playing}. "
                         "The app plays your side; you just react and chat.")
        now = self._clock()
        for t, e in self.events:
            if now - t > 600:
                continue
            what = f"{e.type.value} {e.target}".replace(" none", "")
            lines.append(f"Result of your last action '{what}': {'done' if e.ok else 'FAILED'}"
                         + (f" ({e.detail})" if e.detail else "") + ".")
        return "\n".join(lines)
