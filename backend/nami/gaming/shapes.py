"""Build shapes as cells, a Python copy of SHAPES in minecraft/lib.mjs.

Each cell is [right, up, forward] relative to where Nami stands, in placing order (every cell
touches one placed before or the ground). The Minecraft bot computes these itself; Nami's
Luanti body gets them with the build command, so its Lua mod stays small. A test checks this
file against lib.mjs so the two games build the same things.
"""

from __future__ import annotations

HEART = [   # bottom row first; x = block
    "...x...",
    "..xxx..",
    ".xxxxx.",
    "xxxxxxx",
    "xxxxxxx",
    ".xx.xx.",
]

Cell = list[int]


def _ring(half: int, f0: int, f1: int) -> list[tuple[int, int]]:
    return [(r, f) for r in range(-half, half + 1) for f in range(f0, f1 + 1)
            if abs(r) == half or f in (f0, f1)]


def _by_rows(cells: list[Cell]) -> list[Cell]:
    # bottom-up, and from the middle outward inside a row (stable, like Array.sort)
    return sorted(cells, key=lambda c: (c[1], abs(c[0]), c[2]))


def _hut() -> list[Cell]:
    walls = [[r, y, f] for r, f in _ring(2, 2, 6) for y in (0, 1, 2)]
    walls = [c for c in walls if not (c[0] == 0 and c[2] == 2 and c[1] < 2)]      # doorway
    roof = [[r, 3, f] for r in range(-2, 3) for f in range(2, 7)]
    roof.sort(key=lambda c: -max(abs(c[0]), abs(c[2] - 4)))
    walls.sort(key=lambda c: (c[1], -abs(c[0]), c[2]))
    return walls + roof


def _arch() -> list[Cell]:
    legs = [[r, y, 3] for r in (-2, 2) for y in (0, 1, 2)]
    top = [[r, 3, 3] for r in (-2, 2, -1, 1, 0)]
    return _by_rows(legs) + top


def _pyramid() -> list[Cell]:
    return _by_rows([[r, y, f] for y in (0, 1, 2) for r in range(-2 + y, 3 - y) for f in range(2 + y, 7 - y)])


def _well() -> list[Cell]:
    floor = [[0, 0, 3]]
    rim = [[r, y, f] for r, f in _ring(1, 2, 4) for y in (0, 1)]
    posts = [[r, y, f] for r, f in ((-1, 2), (1, 2), (-1, 4), (1, 4)) for y in (2, 3)]
    roof = [[r, 4, f] for r in range(-1, 2) for f in range(2, 5)]
    roof.sort(key=lambda c: -(abs(c[0]) + abs(c[2] - 3)))
    return floor + _by_rows(rim) + _by_rows(posts) + roof


def _lighthouse() -> list[Cell]:
    body = [[r, y, f] for r, f in _ring(1, 2, 4) for y in range(5)]
    cap = [[r, 5, f] for r in range(-1, 2) for f in range(2, 5) if r or f != 3]
    cap.append([0, 5, 3])
    return _by_rows(body) + cap


SHAPES = {
    "pillar": lambda: [[0, y, 2] for y in range(5)],
    "wall": lambda: _by_rows([[r, y, 2] for r in (-2, -1, 0, 1, 2) for y in (0, 1, 2)]),
    "tower": lambda: _by_rows([[r, y, f] for r, f in _ring(1, 2, 4) for y in range(5)]),
    "hut": _hut,
    "heart": lambda: _by_rows([[i - 3, y, 3] for y, row in enumerate(HEART) for i, c in enumerate(row) if c == "x"]),
    "bridge": lambda: [[0, -1, f] for f in range(1, 9)],
    "arch": _arch,
    "pyramid": _pyramid,
    "well": _well,
    "lighthouse": _lighthouse,
}


def shape_cells(shape: str) -> list[Cell]:
    if shape not in SHAPES:
        raise KeyError(shape)
    return [list(c) for c in SHAPES[shape]()]
