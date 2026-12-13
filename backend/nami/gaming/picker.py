"""Native file picker on Tally's PC (the browser can't hand us a full file path)."""

from __future__ import annotations

FILETYPES = {
    "emulator": [("Emulator program", "*.exe")],
    "game": [("PlayStation game", "*.bin *.cue *.iso *.img *.chd *.pbp *.ecm *.mdf *.ccd"),
             ("All files", "*.*")],
}


def pick_file(what: str) -> str | None:
    try:
        import tkinter as tk
        from tkinter import filedialog
    except ImportError:
        return None
    root = tk.Tk()
    try:
        root.withdraw()
        root.attributes("-topmost", True)
        path = filedialog.askopenfilename(
            parent=root, title="Pick the emulator program" if what == "emulator" else "Pick the game file",
            filetypes=FILETYPES.get(what, [("All files", "*.*")]))
        return path or None
    finally:
        root.destroy()
