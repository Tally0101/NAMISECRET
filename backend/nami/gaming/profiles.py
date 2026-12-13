"""Emulator and game profiles.

Key maps are each emulator's *default keyboard* bindings (sources in docs/GAMING.md).
Tally can change them in the Play panel if their emulator is set up differently; the
"Test buttons" step there is how we check they match.
"""

from __future__ import annotations

from dataclasses import dataclass, field

BUTTONS = ("up", "down", "left", "right", "cross", "circle", "square", "triangle",
           "l1", "r1", "l2", "r2", "start", "select")


@dataclass(frozen=True)
class EmulatorProfile:
    kind: str
    label: str
    exe_names: tuple[str, ...]          # lower-case basenames we accept
    window_title: str                   # substring of the game window's title
    keys: dict[str, str]                # PS button -> keyboard key name (see winapi.SCANCODES)
    launch: tuple[str, ...]             # args after the exe; "{game}" is replaced
    consoles: tuple[str, ...] = ("ps1",)
    common_paths: tuple[str, ...] = ()  # where we look for it on Windows (%VARS% expanded)


EMULATORS: dict[str, EmulatorProfile] = {
    "epsxe": EmulatorProfile(
        kind="epsxe", label="ePSXe (PS1)", exe_names=("epsxe.exe",), window_title="ePSXe",
        keys={"up": "up", "down": "down", "left": "left", "right": "right",
              "cross": "z", "circle": "x", "square": "s", "triangle": "d",
              "l1": "w", "r1": "e", "l2": "q", "r2": "r", "start": "v", "select": "c"},
        launch=("-nogui", "-loadbin", "{game}"),
        common_paths=(r"%USERPROFILE%\Downloads\ePSXe2018\ePSXe.exe",
                      r"%USERPROFILE%\Downloads\ePSXe\ePSXe.exe",
                      r"%USERPROFILE%\Desktop\ePSXe\ePSXe.exe",
                      r"C:\ePSXe\ePSXe.exe"),
    ),
    "duckstation": EmulatorProfile(
        kind="duckstation", label="DuckStation (PS1)",
        exe_names=("duckstation-qt-x64-releaseltcg.exe", "duckstation-qt.exe", "duckstation.exe"),
        window_title="DuckStation",
        keys={"up": "w", "down": "s", "left": "a", "right": "d",
              "cross": "k", "circle": "l", "square": "j", "triangle": "i",
              "l1": "q", "r1": "e", "l2": "1", "r2": "3", "start": "enter", "select": "backspace"},
        launch=("-batch", "{game}"),
        common_paths=(r"%LOCALAPPDATA%\Programs\DuckStation\duckstation-qt-x64-ReleaseLTCG.exe",
                      r"%USERPROFILE%\Downloads\duckstation-windows-x64-release\duckstation-qt-x64-ReleaseLTCG.exe"),
    ),
    "pcsx2": EmulatorProfile(
        kind="pcsx2", label="PCSX2 (PS2)", exe_names=("pcsx2-qt.exe", "pcsx2.exe"),
        window_title="PCSX2",
        keys={"up": "up", "down": "down", "left": "left", "right": "right",
              "cross": "k", "circle": "l", "square": "j", "triangle": "i",
              "l1": "q", "r1": "e", "l2": "1", "r2": "3", "start": "enter", "select": "backspace"},
        launch=("-batch", "--", "{game}"),
        consoles=("ps2",),
        common_paths=(r"C:\Program Files\PCSX2\pcsx2-qt.exe",),
    ),
}

GAME_EXTENSIONS = (".bin", ".cue", ".iso", ".img", ".chd", ".pbp", ".ecm", ".mdf", ".ccd")


@dataclass(frozen=True)
class GameProfile:
    id: str
    title: str
    console: str
    # what Nami is told about the controls and how to play; this is the game policy,
    # kept apart from her chat personality
    hints: str
    setup: tuple[str, ...] = ()        # checklist Tally does once in the game
    keywords: tuple[str, ...] = ()     # words in chat/voice that mean this game


FF7_HINTS = """Final Fantasy VII (PS1, North American controls).
Buttons: circle = confirm / talk / open, cross = cancel / back (hold while walking to run),
triangle = open the main menu on the field, square = hide the battle menu, start = pause,
select = toggle the field pointer/hand cursor, d-pad = move and move cursors,
l1/r1 = switch target groups and characters in menus.
Battles are turn-based with an ATB gauge; with Battle mode set to Wait, time stops while you
are inside a menu. In battle: the command menu is at the bottom left (Attack, Magic, Item...).
Usually pick Attack (circle), then circle again to hit the highlighted enemy. Heal with
Cure (Magic) or a Potion (Item) when someone's HP is below about a third.
Dialogue boxes advance with circle. On the field, walk with the d-pad toward exits, people
and objects that the story is pointing at; use select to show exits if you are lost.
Never open the PlayStation or emulator menus, never save over or delete a save slot, never
quit the game."""

GAMES: dict[str, GameProfile] = {
    "ff7": GameProfile(
        id="ff7", title="Final Fantasy VII", console="ps1", hints=FF7_HINTS,
        setup=(("In FF7's main menu (triangle) go to Config, set Battle mode to Wait, so enemies "
                "wait while Nami thinks."),
               "Set Battle speed and Battle message speed to the slowest setting.",
               "Make a save of your own first, so you can always go back."),
        keywords=("ff7", "ffvii", "final fantasy 7", "final fantasy vii", "cloud strife"),
    ),
}

GENERIC_HINTS = """A PlayStation game. Buttons: d-pad moves, cross and circle confirm or cancel
(it depends on the game; watch what happens), triangle often opens a menu, start pauses.
Play slowly and carefully. Never delete or overwrite saves, never quit the game."""


@dataclass
class GameEntry:
    """A game Tally added in the Play panel (stored in data/games.json)."""
    id: str
    title: str
    path: str
    emulator: str
    profile: str | None = None    # a GAMES key, if we know the game
    extra: dict = field(default_factory=dict)


def guess_profile(title: str, path: str) -> str | None:
    hay = f"{title} {path}".lower().replace("_", " ").replace("-", " ").replace(".", " ")
    for gid, g in GAMES.items():
        if any(k in hay for k in g.keywords) or g.title.lower() in hay:
            return gid
    return None


def hints_for(entry: GameEntry) -> str:
    if entry.profile and entry.profile in GAMES:
        return GAMES[entry.profile].hints
    return f"Game: {entry.title}.\n{GENERIC_HINTS}"
