"""Outfits, room decorating, new rooms, moves and pets: validation and what Nami is told."""

from nami.scene import ActionType, SceneReport, SceneStatus, validate_action


def test_moves_and_pet_actions_are_validated():
    assert validate_action({"type": "move", "target": "dance"}).target == "dance"
    assert validate_action({"type": "move", "target": "backflip"}) is None
    assert validate_action({"type": "pet", "target": "anything"}).target == "none"
    assert validate_action({"type": "walk_to", "target": "shore"}).target == "shore"
    assert validate_action({"type": "sit", "target": "beanbag"}).target == "beanbag"


def test_prompt_mentions_outfit_pet_decor_and_moves():
    s = SceneStatus(clock=lambda: 0.0)
    s.report(SceneReport(outfit="Sakura", pet={"kind": "cat", "name": "Mochi", "doing": "napping on your bed"},
                         decor=["beanbag", "plant", "plant"], room="beach", places=["center", "shore", "bonfire"]))
    text = s.describe()
    assert "wearing: Sakura" in text
    assert "cat Mochi" in text and "napping on your bed" in text and "never needs feeding" in text
    assert "a beanbag (you can sit on it), a potted plant." in text
    assert "dance (an idol dance)" in text
    assert "a beach at sunset" in text and "shore (the water's edge)" in text
    # an explicit null removes the pet; leaving it out keeps it
    s.report(SceneReport(outfit="Mint"))
    assert s.pet is not None
    s.report(SceneReport.model_validate({"pet": None}))
    assert s.pet is None and "Your pet" not in s.describe()
    assert not s.allows(validate_action({"type": "pet", "target": "none"}))


def test_bad_pet_names_and_decor_kinds_are_refused(client):
    r = client.post("/api/scene", json={"pet": {"kind": "cat", "name": "<script>", "doing": ""}})
    assert r.status_code == 422
    assert client.post("/api/scene", json={"decor": ["rocket"]}).status_code == 422
    assert client.post("/api/scene", json={"outfit": "Sakura"}).status_code == 200
    assert client.get("/api/scene").json()["outfit"] == "Sakura"


def test_decor_layouts_round_trip_and_validate(client):
    assert client.get("/api/decor").json() == {"rooms": {}}
    items = [{"id": "d1", "kind": "beanbag", "x": 0.5, "z": 1.0, "rot": 0},
             {"id": "d2", "kind": "holiday_tree", "x": -1.2, "z": 0.8, "rot": 1.5708}]
    r = client.put("/api/decor/neon", json={"items": items})
    assert r.status_code == 200 and len(r.json()["items"]) == 2
    assert client.get("/api/decor").json()["rooms"]["neon"][1]["kind"] == "holiday_tree"
    assert client.put("/api/decor/neon", json={"items": [{"id": "x", "kind": "car", "x": 0, "z": 0, "rot": 0}]}).status_code == 422
    assert client.put("/api/decor/neon", json={"items": [{"id": "x", "kind": "plant", "x": 99, "z": 0, "rot": 0}]}).status_code == 422
    assert client.put("/api/decor/neon", json={"items": [items[0]] * 41}).status_code == 422
    assert client.put("/api/decor/..%2Fetc", json={"items": []}).status_code in (400, 404)
    # emptying a room removes it from the file
    client.put("/api/decor/neon", json={"items": []})
    assert client.get("/api/decor").json() == {"rooms": {}}


def test_notice_moments_are_allowed(client):
    r = client.post("/api/game/moment", json={"game": "notice", "kind": "new outfit", "detail": "Tally put you in Sakura"})
    assert r.status_code == 200 and r.json()["fallback"] is True  # mock provider: the app uses its own line


def test_decor_ids_match_the_frontend_catalogue():
    import re
    from pathlib import Path

    from nami.scene import DecorKind
    src = (Path(__file__).resolve().parents[2] / "frontend" / "src" / "avatar" / "decor.ts").read_text(encoding="utf-8")
    front = set(re.findall(r'\{ id: "([a-z_]+)", name:', src))
    assert front == {d.value for d in DecorKind}


def test_new_rooms_have_matching_places():
    import re
    from pathlib import Path

    from nami.scene import Place
    src = (Path(__file__).resolve().parents[2] / "frontend" / "src" / "avatar" / "locomotion.ts").read_text(encoding="utf-8")
    m = re.search(r"export const PLACES: Place\[\] = \[(.*?)\];", src, re.S)
    assert set(re.findall(r'"(\w+)"', m.group(1))) == {p.value for p in Place}
    assert ActionType.move.value == "move"
