"""Nami's body and webcam: validated actions, reported results, prompt honesty."""

from fastapi.testclient import TestClient

from nami.app import create_app
from nami.expression.events import ExpressionEvent
from nami.intelligence.providers import ChatResult
from nami.intelligence.providers.base import REPLY_SCHEMA
from nami.intelligence.providers.parsing import parse_action
from nami.scene import (
    ActionType,
    SceneAction,
    SceneEvent,
    SceneReport,
    SceneStatus,
    validate_action,
)


def test_validate_action_accepts_only_known_combinations():
    assert validate_action({"type": "walk_to", "target": "desk"}) == SceneAction(type=ActionType.walk_to, target="desk")
    assert validate_action({"type": "camera", "target": "room"}).target == "room"
    assert validate_action({"type": "camera", "target": "bed"}).target == "bed"
    assert validate_action({"type": "tour", "target": "whatever"}).target == "none"
    for bad in ({"type": "walk_to", "target": "room"}, {"type": "walk_to", "target": "kitchen"},
                {"type": "fly", "target": "desk"}, {"type": "none", "target": "none"}, "walk", None):
        assert validate_action(bad) is None


def test_reply_schema_requires_action_and_stays_strict():
    assert "action" in REPLY_SCHEMA["required"]
    a = REPLY_SCHEMA["properties"]["action"]
    assert a["additionalProperties"] is False and set(a["required"]) == {"type", "target"}
    assert parse_action('{"reply":"x","action":{"type":"walk_to","target":"window"}}').target == "window"
    assert parse_action("not json") is None


def test_situation_reports_only_confirmed_results():
    s = SceneStatus(clock=lambda: 100.0)
    assert "middle of the room" in s.describe()
    s.report(SceneReport(location="desk", camera="follow",
                         event=SceneEvent(type=ActionType.walk_to, target="desk", ok=True)))
    d = s.describe()
    assert "your desk" in d and "following you" in d and "walk_to desk': done" in d
    s.report(SceneReport(event=SceneEvent(type=ActionType.walk_to, target="bed", ok=False, detail="path blocked")))
    assert "FAILED (path blocked)" in s.describe()


class CapturingProvider:
    name, model = "cap", "cap-1"

    def __init__(self):
        self.instructions = ""

    async def respond(self, instructions, messages):
        self.instructions = instructions
        return ChatResult(text="ok come look!", expression=ExpressionEvent(source="model"), provider=self.name,
                          model=self.model, action=SceneAction(type=ActionType.walk_to, target="desk"))


def test_chat_returns_action_and_prompt_includes_reported_scene(settings):
    prov = CapturingProvider()
    c = TestClient(create_app(settings, provider=prov))
    c.post("/api/scene", json={"location": "window", "camera": "room",
                               "event": {"type": "camera", "target": "room", "ok": True}})
    r = c.post("/api/chat", json={"session_id": "s1", "text": "can u show me your desk?"})
    assert r.json()["action"] == {"type": "walk_to", "target": "desk"}
    assert "You are standing at the window." in prov.instructions
    assert "Your body and your webcam" in prov.instructions
    assert c.post("/api/scene", json={"location": "kitchen"}).status_code == 422


def test_offline_mode_can_still_give_a_tour(client):
    r = client.post("/api/chat", json={"session_id": "s2", "text": "can u actually show me?"})
    assert r.json()["action"] == {"type": "tour", "target": "none"}
    r = client.post("/api/chat", json={"session_id": "s2", "text": "walk to the window"})
    assert r.json()["action"] == {"type": "walk_to", "target": "window"}


def test_voice_call_gets_room_tools(client, minter):
    client.post("/api/realtime/session", json={})
    session = minter.calls[0]["session"]
    assert {t["name"] for t in session["tools"]} == {"walk_to", "camera", "tour", "play_game", "sit", "stand_up", "minecraft", "move", "pet_pet"}
    assert client.post("/api/scene/validate", json={"type": "walk_to", "target": "bed"}).json()["action"]["target"] == "bed"
    assert client.post("/api/scene/validate", json={"type": "walk_to", "target": "roof"}).json()["action"] is None


def test_play_action_validation_and_status():
    from nami.scene import SceneReport, SceneStatus, validate_action

    assert validate_action({"type": "play", "target": "rally"}).target == "rally"
    assert validate_action({"type": "play", "target": "chess"}) is None
    st = SceneStatus(clock=lambda: 100.0)
    st.report(SceneReport(playing="rally: Tally 3, you 2 (normal)"))
    assert "playing a game with Tally right now: rally: Tally 3, you 2" in st.describe()
    st.report(SceneReport(playing="", event={"type": "play", "target": "rally", "ok": True,
                                               "detail": "game over: Tally won 7-5 (normal)"}))
    d = st.describe()
    assert "playing a game" not in d and "Tally won 7-5" in d


def test_offline_mode_starts_a_game_and_voice_has_the_tool(client):
    r = client.post("/api/chat", json={"session_id": "s3", "text": "wanna play a game?"}).json()
    assert r["action"] == {"type": "play", "target": "rally"}
    from nami.scene import REALTIME_TOOLS
    assert any(t["name"] == "play_game" for t in REALTIME_TOOLS)


def test_room_places_limit_walking_and_prompt(settings):
    from fastapi.testclient import TestClient

    from nami.app import create_app
    from nami.intelligence.providers import MockProvider
    app = create_app(settings, provider=MockProvider(seed=3))
    with TestClient(app) as c:
        # Lonely Starlight before it had a map: nowhere to walk
        c.post("/api/scene", json={"room": "lonely-starlight", "places": ["center"]})
        r = c.post("/api/chat", json={"text": "walk to the bed", "session_id": "w1"}).json()
        assert r["action"] is None and r["refused_action"] == {"type": "walk_to", "target": "bed"}
        snap = c.get("/api/scene").json()
        assert snap["events"][-1]["ok"] is False
        # with its map: bed works, desk doesn't exist there
        c.post("/api/scene", json={"room": "lonely-starlight", "places": ["center", "bed", "window", "couch"]})
        assert c.post("/api/chat", json={"text": "walk to the bed", "session_id": "w1"}).json()["action"] == {
            "type": "walk_to", "target": "bed"}
        assert c.post("/api/chat", json={"text": "go to your desk", "session_id": "w1"}).json()["action"] is None
        assert c.post("/api/scene", json={"room": "../etc"}).status_code == 422


def test_describe_lists_room_places():
    from nami.scene import Place, SceneReport, SceneStatus
    s = SceneStatus()
    s.report(SceneReport(room="lonely-starlight", places=[Place.center]))
    assert "can't walk around in this room" in s.describe()
    s.report(SceneReport(places=[Place.center, Place.bed, Place.couch]))
    d = s.describe()
    assert "bed (the big bed)" in d and "couch (the couch and cushions)" in d and "desk" not in d


def test_sitting_is_validated_room_checked_and_described():
    from nami.scene import ActionType, Seat, SceneReport, SceneStatus, validate_action

    assert validate_action({"type": "sit", "target": "chair"}).type is ActionType.sit
    assert validate_action({"type": "sit", "target": "tv"}) is None
    assert validate_action({"type": "stand", "target": "bed"}).target == "none"
    s = SceneStatus(clock=lambda: 0)
    s.report(SceneReport(room="lonely-starlight", places=["center", "bed", "couch"], seats=["bed", "couch"]))
    assert not s.allows(validate_action({"type": "sit", "target": "chair"}))
    assert s.allows(validate_action({"type": "sit", "target": "couch"}))
    assert not s.allows(validate_action({"type": "stand"}))  # not sitting
    assert "couch (the couch and cushions)" in s.describe()
    s.report(SceneReport(sitting=Seat.bed))
    assert "You are sitting on the big bed." in s.describe() and s.allows(validate_action({"type": "stand"}))
    s.report(SceneReport(standing=True))
    assert s.sitting is None


def test_offline_mode_understands_sit_requests():
    from nami.intelligence.providers.mock_provider import _offline_action

    assert _offline_action("sit on your bed").target == "bed"
    assert _offline_action("go sit at your desk").target == "chair"
    assert _offline_action("stand up please").type.value == "stand"
