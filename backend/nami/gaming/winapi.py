"""Windows desktop access for game play: find the emulator window, bring it to the
front, capture its picture and press keys.

Only the emulator window is ever captured (its client area), and keys are only sent
while that window is in front, so nothing else on Tally's screen is seen or typed into.
Keys go in as hardware scan codes because emulators read DirectInput/raw keyboard.
On other systems `desktop()` returns None and the Play panel says it needs Windows.
"""

from __future__ import annotations

import sys
import time
from typing import Protocol

# keyboard key name -> (scan code set 1, extended?)
SCANCODES: dict[str, tuple[int, bool]] = {
    "up": (0x48, True), "down": (0x50, True), "left": (0x4B, True), "right": (0x4D, True),
    "enter": (0x1C, False), "backspace": (0x0E, False), "space": (0x39, False),
    "tab": (0x0F, False), "escape": (0x01, False),
    "1": (0x02, False), "2": (0x03, False), "3": (0x04, False), "4": (0x05, False),
    "5": (0x06, False), "6": (0x07, False), "7": (0x08, False), "8": (0x09, False),
    "9": (0x0A, False), "0": (0x0B, False),
    "q": (0x10, False), "w": (0x11, False), "e": (0x12, False), "r": (0x13, False),
    "t": (0x14, False), "y": (0x15, False), "u": (0x16, False), "i": (0x17, False),
    "o": (0x18, False), "p": (0x19, False), "a": (0x1E, False), "s": (0x1F, False),
    "d": (0x20, False), "f": (0x21, False), "g": (0x22, False), "h": (0x23, False),
    "j": (0x24, False), "k": (0x25, False), "l": (0x26, False), "z": (0x2C, False),
    "x": (0x2D, False), "c": (0x2E, False), "v": (0x2F, False), "b": (0x30, False),
    "n": (0x31, False), "m": (0x32, False),
}
# Keys Nami may never press, whatever a key map says: emulator hotkeys that save/load
# states, quit, or leave the game (F-keys, Escape) are simply not in SCANCODES except
# escape, which is refused here.
FORBIDDEN_KEYS = {"escape"}


class Desktop(Protocol):
    def find(self, title: str) -> int | None: ...
    def title(self, hwnd: int) -> str: ...
    def is_foreground(self, hwnd: int) -> bool: ...
    def focus(self, hwnd: int) -> bool: ...
    def capture(self, hwnd: int): ...  # -> PIL.Image.Image | None
    def press(self, key: str, hold_s: float) -> None: ...


class WindowsDesktop:
    def __init__(self):
        import ctypes
        from ctypes import wintypes
        self.ct, self.wt = ctypes, wintypes
        self.user32 = ctypes.WinDLL("user32", use_last_error=True)
        try:  # real pixels, not scaled ones, so the capture box matches the window
            ctypes.WinDLL("shcore").SetProcessDpiAwareness(2)
        except Exception:  # noqa: BLE001 - older Windows: best effort
            try:
                self.user32.SetProcessDPIAware()
            except Exception:  # noqa: BLE001, S110 - very old Windows: run unscaled
                pass
        self._setup_input()

    def _setup_input(self):
        ct, wt = self.ct, self.wt
        ULONG_PTR = ct.c_size_t

        class KEYBDINPUT(ct.Structure):
            _fields_ = [("wVk", wt.WORD), ("wScan", wt.WORD), ("dwFlags", wt.DWORD),
                        ("time", wt.DWORD), ("dwExtraInfo", ULONG_PTR)]

        class MOUSEINPUT(ct.Structure):  # only here so the union has the right size
            _fields_ = [("dx", wt.LONG), ("dy", wt.LONG), ("mouseData", wt.DWORD),
                        ("dwFlags", wt.DWORD), ("time", wt.DWORD), ("dwExtraInfo", ULONG_PTR)]

        class _U(ct.Union):
            _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT)]

        class INPUT(ct.Structure):
            _anonymous_ = ("u",)
            _fields_ = [("type", wt.DWORD), ("u", _U)]

        self.KEYBDINPUT, self.INPUT = KEYBDINPUT, INPUT

    # -- windows ------------------------------------------------------------
    def find(self, title: str) -> int | None:
        ct, wt, u = self.ct, self.wt, self.user32
        found: list[tuple[int, int]] = []
        needle = title.lower()

        @ct.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
        def cb(hwnd, _):
            if u.IsWindowVisible(hwnd):
                t = self.title(hwnd)
                if needle in t.lower():
                    r = wt.RECT()
                    u.GetClientRect(hwnd, ct.byref(r))
                    found.append((r.right * r.bottom, hwnd))
            return True

        u.EnumWindows(cb, 0)
        return max(found)[1] if found else None

    def title(self, hwnd: int) -> str:
        n = self.user32.GetWindowTextLengthW(hwnd)
        buf = self.ct.create_unicode_buffer(n + 1)
        self.user32.GetWindowTextW(hwnd, buf, n + 1)
        return buf.value

    def is_foreground(self, hwnd: int) -> bool:
        return bool(hwnd) and self.user32.GetForegroundWindow() == hwnd

    def focus(self, hwnd: int) -> bool:
        u = self.user32
        if u.IsIconic(hwnd):
            u.ShowWindow(hwnd, 9)  # SW_RESTORE
        # Windows only lets the app that last had input change focus; a tap of Alt counts.
        u.keybd_event(0x12, 0, 0, 0)
        u.keybd_event(0x12, 0, 2, 0)
        u.SetForegroundWindow(hwnd)
        time.sleep(0.15)
        return self.is_foreground(hwnd)

    def capture(self, hwnd: int):
        from PIL import ImageGrab
        ct, wt, u = self.ct, self.wt, self.user32
        r = wt.RECT()
        if not u.GetClientRect(hwnd, ct.byref(r)) or r.right < 32 or r.bottom < 32:
            return None
        pt = wt.POINT(0, 0)
        u.ClientToScreen(hwnd, ct.byref(pt))
        box = (pt.x, pt.y, pt.x + r.right, pt.y + r.bottom)
        return ImageGrab.grab(bbox=box, all_screens=True)

    # -- keys ---------------------------------------------------------------
    def _send(self, scan: int, extended: bool, up: bool) -> None:
        flags = 0x0008  # KEYEVENTF_SCANCODE
        if extended:
            flags |= 0x0001
        if up:
            flags |= 0x0002
        inp = self.INPUT(type=1)  # INPUT_KEYBOARD
        inp.ki = self.KEYBDINPUT(0, scan, flags, 0, 0)
        self.user32.SendInput(1, self.ct.byref(inp), self.ct.sizeof(self.INPUT))

    def press(self, key: str, hold_s: float) -> None:
        if key in FORBIDDEN_KEYS or key not in SCANCODES:
            raise ValueError(f"key '{key}' is not allowed")
        scan, ext = SCANCODES[key]
        self._send(scan, ext, up=False)
        time.sleep(hold_s)
        self._send(scan, ext, up=True)


def desktop() -> Desktop | None:
    if sys.platform != "win32":
        return None
    return WindowsDesktop()
