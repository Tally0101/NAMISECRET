"""Nami plays console games in an emulator on Tally's PC while Tally watches.

Pieces (each swappable and testable without Windows):
- library.py   which emulators and games Tally set up (data/games.json, local only)
- profiles.py  per-emulator window match + key map, per-game play hints
- winapi.py    Windows-only: find/focus the emulator window, capture it, press keys
- policy.py    the vision model that looks at a frame and picks buttons (separate from chat)
- agent.py     the play loop: capture -> decide -> press -> wait, with pause/stop/budget
"""
