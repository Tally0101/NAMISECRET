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
    couch = "couch"        # couch / floor cushions (only in rooms that have one, e.g. Lonely Starlight)


class Seat(str, Enum):
    bed = "bed"            # sit on the edge of the bed
    chair = "chair"        # the gaming chair at the desk (swivels round to face Tally)
    couch = "couch"        # couch / cushions (Lonely Starlight)


class Shot(str, Enum):
    face = "face"            # close, like a video call (default)
    full_body = "full_body"  # her whole body
    room = "room"            # wide shot of the whole room
    follow = "follow"        # follows her as she moves


class Game(str, Enum):
    rally = "rally"        # Neon Rally: original paddle-and-ball versus game, Tally vs Nami
    console = "console"    # the emulator game Tally set up in the Play panel (e.g. FF7); Nami plays, Tally watches
    minecraft = "minecraft"  # Minecraft Java: Nami joins Tally's world as a real player (Play panel)


GAME_LABELS = {Game.rally: "Neon Rally (a paddle-and-ball versus game on screen)",
               Game.console: "the console game Tally set up in the emulator (like FF7): "
                             "you hold the controller and play while Tally watches",
               Game.minecraft: "Minecraft with Tally: you join their world as a real player (opens the "
                               "Minecraft panel; Tally presses Join if you're not in yet)"}


class ActionType(str, Enum):
    none = "none"
    walk_to = "walk_to"    # target: a Place
    camera = "camera"      # target: a Shot or a Place (point the webcam at it)
    tour = "tour"          # target: none; walks around showing each spot
    play = "play"          # target: a Game; opens it with Tally as player 1, you as player 2
    sit = "sit"            # target: a Seat; walks there and sits down
    stand = "stand"        # target: none; stands up from wherever she's sitting


PLACE_LABELS = {
    Place.center: "the middle of the room",
    Place.desk: "your desk",
    Place.bed: "your bed",
    Place.window: "the window",
    Place.tv: "the CRT and consoles",
    Place.shelves: "the game shelves",
    Place.couch: "the couch",
}
ROOM_LABELS = {"neon": "your neon bedroom", "lonely-starlight": "Lonely Starlight (a friend's starry room)"}
# what a place is called in a given room, when it isn't the neon bedroom's thing
ROOM_PLACE_LABELS = {"lonely-starlight": {Place.window: "the hex-light window", Place.bed: "the big bed",
                                          Place.couch: "the couch and cushions"}}
SEAT_LABELS = {Seat.bed: "your bed", Seat.chair: "your gaming chair", Seat.couch: "the couch"}
ROOM_SEAT_LABELS = {"lonely-starlight": {Seat.bed: "the big bed", Seat.couch: "the couch and cushions"}}
TARGETS = list(dict.fromkeys([p.value for p in Place] + [s.value for s in Shot] + [g.value for g in Game]
                             + [s.value for s in Seat] + ["none"]))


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
    if t is ActionType.sit and target in {s.value for s in Seat}:
        return SceneAction(type=t, target=target)
    if t is ActionType.stand:
        return SceneAction(type=t, target="none")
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
     "description": "Start a game. rally: Neon Rally, Tally vs you. console: the emulator game Tally set up (like FF7); you play it while Tally watches. minecraft: join Tally's Minecraft world. Only say it started after the result says ok.",
     "parameters": {"type": "object", "properties": {"game": {"type": "string", "enum": [g.value for g in Game]}},
                    "required": ["game"]}},
    {"type": "function", "name": "sit",
     "description": "Walk to a seat in your room and sit down (bed, your gaming chair, or the couch if the room has one). Only say you're sitting after the result says ok.",
     "parameters": {"type": "object", "properties": {"seat": {"type": "string", "enum": [s.value for s in Seat]}},
                    "required": ["seat"]}},
    {"type": "function", "name": "stand_up",
     "description": "Stand up from where you're sitting.",
     "parameters": {"type": "object", "properties": {}}},
    {"type": "function", "name": "minecraft",
     "description": "While you're in Tally's Minecraft world: do something there (follow, guard, mine, fight, build, dance...). Pass what Tally asked in plain words; your in-game self picks the move and types your line in game chat. Only say it worked after a result says so.",
     "parameters": {"type": "object", "properties": {"request": {"type": "string"}}, "required": ["request"]}},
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
    room: str | None = Field(default=None, max_length=40, pattern=r"^[A-Za-z0-9_. -]*$")
    places: list[Place] | None = Field(default=None, max_length=12)  # where she can walk in this room
    seats: list[Seat] | None = Field(default=None, max_length=6)     # where she can sit in this room
    sitting: Seat | None = None   # where she's sitting now
    standing: bool | None = None  # true: she stood up (clears `sitting`)
    event: SceneEvent | None = None


class SceneStatus:
    """What the frontend last reported (runtime only, not persisted)."""

    def __init__(self, clock=time.time):
        self.location = Place.center
        self.camera = Shot.face.value
        self.walking = False
        self.playing = ""
        self.room = "neon"
        self.places: list[Place] | None = None   # None: the app hasn't said (allow everything)
        self.seats: list[Seat] | None = None
        self.sitting: Seat | None = None
        self.events: deque[tuple[float, SceneEvent]] = deque(maxlen=4)
        self._clock = clock
        self.screen = lambda: None   # app.py: what she last saw on Tally's shared screen (or None)
        self.extras: list = []       # app.py: more "right now" lines, e.g. everyday.describe (reminders, focus, music)
        self.life = lambda: ""       # app.py: her mood, routine, events and friendship (life/service.py)

    def report(self, r: SceneReport) -> None:
        if r.location is not None:
            self.location = r.location
        if r.camera is not None and r.camera in TARGETS:
            self.camera = r.camera
        if r.walking is not None:
            self.walking = r.walking
        if r.playing is not None:
            self.playing = r.playing
        if r.room is not None:
            self.room = r.room
        if r.places is not None:
            self.places = list(dict.fromkeys(r.places))
        if r.seats is not None:
            self.seats = list(dict.fromkeys(r.seats))
        if r.standing:
            self.sitting = None
        if r.sitting is not None:
            self.sitting = r.sitting
        if r.event is not None:
            self.events.append((self._clock(), r.event))

    def snapshot(self) -> dict:
        return {"location": self.location.value, "camera": self.camera, "walking": self.walking,
                "playing": self.playing, "room": self.room,
                "places": [p.value for p in self.places] if self.places is not None else None,
                "seats": [x.value for x in self.seats] if self.seats is not None else None,
                "sitting": self.sitting.value if self.sitting else None,
                "events": [e.model_dump() | {"at": t} for t, e in self.events]}

    def place_label(self, p: Place) -> str:
        return ROOM_PLACE_LABELS.get(self.room, {}).get(p) or PLACE_LABELS[p]

    def seat_label(self, s: Seat) -> str:
        return ROOM_SEAT_LABELS.get(self.room, {}).get(s) or SEAT_LABELS[s]

    def allows(self, action) -> bool:
        """Can this room do it? (None places = not reported yet: let the app decide.)"""
        if action is not None and action.type is ActionType.sit and self.seats is not None:
            return Seat(action.target) in self.seats
        if action is not None and action.type is ActionType.stand:
            return self.sitting is not None
        if action is None or self.places is None:
            return True
        if action.type is ActionType.walk_to:
            return Place(action.target) in self.places
        if action.type is ActionType.camera and action.target in {p.value for p in Place}:
            return Place(action.target) in self.places
        if action.type is ActionType.tour:
            return len(self.places) >= 3
        return True

    def describe(self) -> str:
        cam = {"face": "on your face, like a video call", "full_body": "showing your whole body",
               "room": "showing the whole room", "follow": "following you"}.get(
            self.camera, f"pointed at {PLACE_LABELS.get(Place(self.camera), self.camera)}"
            if self.camera in {p.value for p in Place} else self.camera)
        lines = []
        if self.places is not None:
            room = ROOM_LABELS.get(self.room, f"the {self.room} room")
            walk = [p for p in self.places if p is not Place.center]
            if walk:
                names = ", ".join(f"{p.value} ({self.place_label(p)})" for p in walk)
                lines.append(f"You're in {room}. Places you can walk to here: {names}, and back to center. "
                             "Anything else isn't in this room: say so instead of pretending to go.")
            else:
                lines.append(f"You're in {room}. You can't walk around in this room yet, so stay where "
                             "you are and don't say you're going anywhere; the webcam can still do face, "
                             "full body, room and follow.")
        if self.seats is not None:
            if self.seats:
                lines.append("Seats here: " + ", ".join(f"{x.value} ({self.seat_label(x)})" for x in self.seats)
                             + ". Use the sit action to sit down and stand to get up; only say you're "
                             "sitting once it's done.")
            else:
                lines.append("There's nowhere you can sit in this room yet.")
        where = (f"You are sitting on {self.seat_label(self.sitting)}." if self.sitting
                 else f"You are standing at {self.place_label(self.location)}.")
        lines += [where + (" You are walking right now." if self.walking else ""),
                 f"Your webcam is {cam}."]
        if self.playing:
            lines.append(f"You are playing a game with Tally right now: {self.playing}. "
                         "The app plays your side; you just react and chat.")
        seen = self.screen()
        if seen is not None:
            lines.append(f"Tally is sharing their screen with you right now (you only watch, you can't "
                         f"click anything). Last thing you saw: {seen}")
        for extra in self.extras:
            text = extra()
            if text:
                lines.append(text)
        life = self.life()
        if life:
            lines.append(life)
        now = self._clock()
        for t, e in self.events:
            if now - t > 600:
                continue
            what = f"{e.type.value} {e.target}".replace(" none", "")
            lines.append(f"Result of your last action '{what}': {'done' if e.ok else 'FAILED'}"
                         + (f" ({e.detail})" if e.detail else "") + ".")
        return "\n".join(lines)
