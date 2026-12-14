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
    shore = "shore"        # beach: the water's edge
    bonfire = "bonfire"    # beach: the bonfire
    counter = "counter"    # café: the counter with the espresso machine and cakes
    table = "table"        # café: the little round table
    cabinets = "cabinets"  # arcade: the row of arcade cabinets
    prizes = "prizes"      # arcade: the claw machine


class Seat(str, Enum):
    bed = "bed"            # sit on the edge of the bed
    chair = "chair"        # the gaming chair at the desk (swivels round to face Tally)
    couch = "couch"        # couch / cushions (Lonely Starlight), bench / booth / sofa in other rooms
    beanbag = "beanbag"    # a beanbag Tally placed with room decorating
    cushion = "cushion"    # a floor cushion Tally placed with room decorating


class DecorKind(str, Enum):
    """Room decorating items (same ids as frontend/src/avatar/decor.ts)."""
    beanbag = "beanbag"
    cushion = "cushion"
    plant = "plant"
    floor_lamp = "floor_lamp"
    rug = "rug"
    plush_bear = "plush_bear"
    side_table = "side_table"
    bookshelf = "bookshelf"
    wardrobe = "wardrobe"
    pet_bed = "pet_bed"
    mini_arcade = "mini_arcade"
    holiday_tree = "holiday_tree"
    friend_poster = "friend_poster"  # invite reward (cosmetic only)


DECOR_LABELS = {DecorKind.beanbag: "a beanbag (you can sit on it)", DecorKind.cushion: "a floor cushion (you can sit on it)",
                DecorKind.plant: "a potted plant", DecorKind.floor_lamp: "a floor lamp", DecorKind.rug: "a star rug",
                DecorKind.plush_bear: "a big plush bear", DecorKind.side_table: "a side table",
                DecorKind.bookshelf: "a bookshelf", DecorKind.wardrobe: "a wardrobe for your outfits",
                DecorKind.pet_bed: "a pet bed", DecorKind.mini_arcade: "a mini arcade cabinet",
                DecorKind.holiday_tree: "a holiday tree with lights",
                DecorKind.friend_poster: "a 'best friends' poster on an easel (an invite gift)"}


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


class Move(str, Enum):
    dance = "dance"        # upbeat idol dance (~8 s)
    groove = "groove"      # laid-back groove (~7 s)
    victory = "victory"    # jump and fist pump
    sulk = "sulk"          # crossed arms, dramatic pout (playful, never guilt)
    spin = "spin"          # a twirl
    bow = "bow"            # a little bow


class ActionType(str, Enum):
    none = "none"
    walk_to = "walk_to"    # target: a Place
    camera = "camera"      # target: a Shot or a Place (point the webcam at it)
    tour = "tour"          # target: none; walks around showing each spot
    play = "play"          # target: a Game; opens it with Tally as player 1, you as player 2
    sit = "sit"            # target: a Seat; walks there and sits down
    stand = "stand"        # target: none; stands up from wherever she's sitting
    move = "move"          # target: a Move (dance, victory...)
    pet = "pet"            # target: none; call your pet over and pet it


PLACE_LABELS = {
    Place.center: "the middle of the room",
    Place.desk: "your desk",
    Place.bed: "your bed",
    Place.window: "the window",
    Place.tv: "the CRT and consoles",
    Place.shelves: "the game shelves",
    Place.couch: "the couch",
    Place.shore: "the water's edge",
    Place.bonfire: "the bonfire",
    Place.counter: "the café counter",
    Place.table: "the little round table",
    Place.cabinets: "the arcade cabinets",
    Place.prizes: "the claw machine",
}
ROOM_LABELS = {"neon": "your neon bedroom", "lonely-starlight": "Lonely Starlight (a friend's starry room)",
               "beach": "a beach at sunset", "cafe": "a cosy café on a rainy evening",
               "arcade": "a retro arcade"}
# what a place is called in a given room, when it isn't the neon bedroom's thing
ROOM_PLACE_LABELS = {"lonely-starlight": {Place.window: "the hex-light window", Place.bed: "the big bed",
                                          Place.couch: "the couch and cushions"},
                     "beach": {Place.couch: "the driftwood bench"},
                     "cafe": {Place.window: "the rainy window by the booth"},
                     "arcade": {Place.couch: "the lounge sofa"}}
SEAT_LABELS = {Seat.bed: "your bed", Seat.chair: "your gaming chair", Seat.couch: "the couch",
               Seat.beanbag: "the beanbag", Seat.cushion: "the floor cushion"}
ROOM_SEAT_LABELS = {"lonely-starlight": {Seat.bed: "the big bed", Seat.couch: "the couch and cushions"},
                    "beach": {Seat.couch: "the driftwood bench by the fire"},
                    "cafe": {Seat.chair: "a chair at the round table", Seat.couch: "the window booth"},
                    "arcade": {Seat.chair: "the racing-game seat", Seat.couch: "the lounge sofa"}}
MOVE_LABELS = {Move.dance: "an idol dance", Move.groove: "a chill groove", Move.victory: "a victory jump",
               Move.sulk: "a dramatic (playful) sulk", Move.spin: "a twirl", Move.bow: "a little bow"}
TARGETS = list(dict.fromkeys([p.value for p in Place] + [s.value for s in Shot] + [g.value for g in Game]
                             + [s.value for s in Seat] + [m.value for m in Move] + ["none"]))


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
    if t is ActionType.move and target in {m.value for m in Move}:
        return SceneAction(type=t, target=target)
    if t is ActionType.pet:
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
    {"type": "function", "name": "move",
     "description": "Do a move with your whole body: dance, groove, victory (jump and fist pump), sulk (playful pout), spin (twirl) or bow.",
     "parameters": {"type": "object", "properties": {"move": {"type": "string", "enum": [m.value for m in Move]}},
                    "required": ["move"]}},
    {"type": "function", "name": "pet_pet",
     "description": "Call your pet over and pet it (only if you have one; see your room). Only say you did after the result says ok.",
     "parameters": {"type": "object", "properties": {}}},
    {"type": "function", "name": "tour",
     "description": "Walk around the room showing each spot on your webcam, then come back.",
     "parameters": {"type": "object", "properties": {}}},
]


class SceneEvent(BaseModel):
    type: ActionType
    target: str = "none"
    ok: bool
    detail: str = Field(default="", max_length=200)


class PetKind(str, Enum):
    cat = "cat"
    robot = "robot"


class PetReport(BaseModel):
    kind: PetKind
    name: str = Field(max_length=20, pattern=r"^[\w '\-]+$")
    doing: str = Field(default="", max_length=60, pattern=r"^[\w ,'\-]*$")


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
    outfit: str | None = Field(default=None, max_length=40, pattern=r"^[A-Za-z0-9 '_.-]*$")
    pet: PetReport | None = None  # explicit null = no pet
    decor: list[DecorKind] | None = Field(default=None, max_length=40)  # items placed in this room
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
        self.outfit = "Original"
        self.pet: PetReport | None = None
        self.decor: list[DecorKind] = []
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
        if r.outfit is not None:
            self.outfit = r.outfit or "Original"
        if "pet" in r.model_fields_set:
            self.pet = r.pet
        if r.decor is not None:
            self.decor = list(r.decor)
        if r.event is not None:
            self.events.append((self._clock(), r.event))

    def snapshot(self) -> dict:
        return {"location": self.location.value, "camera": self.camera, "walking": self.walking,
                "playing": self.playing, "room": self.room,
                "places": [p.value for p in self.places] if self.places is not None else None,
                "seats": [x.value for x in self.seats] if self.seats is not None else None,
                "sitting": self.sitting.value if self.sitting else None,
                "outfit": self.outfit, "pet": self.pet.model_dump() if self.pet else None,
                "decor": [d.value for d in self.decor],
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
        if action is not None and action.type is ActionType.pet:
            return self.pet is not None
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
        lines.append(f"You're wearing: {self.outfit} (Tally picks your outfits in the wardrobe; "
                     "you can say what you think of it).")
        if self.pet is not None:
            kind = "cat" if self.pet.kind is PetKind.cat else "little robot"
            lines.append(f"Your pet {kind} {self.pet.name} lives with you and is {self.pet.doing or 'around'}. "
                         "Use the pet action to call it over and pet it. It never needs feeding or care.")
        if self.decor:
            names = ", ".join(DECOR_LABELS[d] for d in dict.fromkeys(self.decor))
            lines.append(f"Things Tally placed in this room with decorating: {names}.")
        lines.append("Moves you can do with the move action: " + ", ".join(
            f"{m.value} ({MOVE_LABELS[m]})" for m in Move) + ".")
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
