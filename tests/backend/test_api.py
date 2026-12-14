import json

from nami.config import REPO_ROOT
from nami.telemetry.costs import CostBook, realtime_usage_from_response_done
from nami.voice.realtime import build_session_config


def test_config_never_leaks_keys(client):
    r = client.get("/api/config")
    assert r.status_code == 200
    body = r.text
    assert "sk-test-SECRET" not in body
    data = r.json()
    assert data["personality"]["name"] == "Nami"
    assert data["realtime_available"] is True
    assert "mock" in data["available_providers"]


def test_realtime_session_mints_ephemeral_secret(client, minter):
    r = client.post("/api/realtime/session", json={})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["client_secret"] == "ek_test_123"
    assert "sk-test-SECRET" not in r.text
    sent = minter.calls[0]
    assert sent["session"]["type"] == "realtime"
    assert "Nami" in sent["session"]["instructions"]
    assert sent["session"]["audio"]["input"]["turn_detection"]["interrupt_response"] is True
    assert 10 <= sent["expires_after"]["seconds"] <= 7200


def test_realtime_requires_key(settings, tmp_path):
    from fastapi.testclient import TestClient

    from nami.app import create_app
    from nami.intelligence.providers import MockProvider

    s = settings.model_copy(update={"openai_api_key": None})
    c = TestClient(create_app(s, provider=MockProvider()))
    r = c.post("/api/realtime/session", json={})
    assert r.status_code == 400 and "OPENAI_API_KEY" in r.text


def test_chat_roundtrip_logs_turns_and_updates_state(client):
    r = client.post("/api/chat", json={"session_id": "s1", "text": "hey nami"})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["reply"]
    assert data["expression"]["emotion"]
    assert set(data["state"]) >= {"happiness", "energy"}
    turns = client.get("/api/memory/turns").json()["turns"]
    assert [t["role"] for t in turns] == ["user", "assistant"]
    assert turns[1]["personality_version"]


def test_voice_turns_and_memory_controls(client):
    r = client.post("/api/turns", json={"session_id": "s2", "role": "assistant",
                                        "text": "hahaha okay that's hilarious", "channel": "voice"})
    assert r.json()["expression"]["emotion"] == "laughing"
    client.post("/api/turns", json={"session_id": "s2", "role": "user", "text": "lol"})
    turns = client.get("/api/memory/turns").json()["turns"]
    assert len(turns) == 2
    assert client.delete(f"/api/memory/turns/{turns[0]['id']}").status_code == 200
    export = client.get("/api/memory/export").json()
    assert len(export["turns"]) == 1
    assert client.delete("/api/memory/turns").json()["deleted"] == 1


def test_validation_rejects_bad_input(client):
    assert client.post("/api/turns", json={"session_id": "x", "role": "system",
                                           "text": "hi"}).status_code == 422
    assert client.post("/api/chat", json={"session_id": "x", "text": ""}).status_code == 422


def test_foreign_origin_blocked(client):
    r = client.post("/api/realtime/session", json={}, headers={"origin": "https://evil.example"})
    assert r.status_code == 403
    r = client.post("/api/realtime/session", json={}, headers={"origin": "http://localhost:5173"})
    assert r.status_code == 200


def test_dns_rebinding_host_blocked(client):
    # A website whose domain resolves to 127.0.0.1 sends its own name as Host and Origin.
    evil = {"host": "evil.example:8765", "origin": "http://evil.example:8765"}
    assert client.get("/api/memory/export", headers={"host": "evil.example:8765"}).status_code == 403
    assert client.post("/api/realtime/session", json={}, headers=evil).status_code == 403
    assert client.put("/api/world", json={}, headers=evil).status_code == 403
    for ok in ("127.0.0.1:8765", "localhost:8765", "[::1]:8765", "localhost:5173", "127.0.0.1"):
        assert client.get("/api/memory/export", headers={"host": ok}).status_code == 200, ok


def test_foreign_origin_blocked_on_reads(client):
    r = client.get("/api/memory/export", headers={"origin": "https://evil.example"})
    assert r.status_code == 403
    for ok in ("tauri://localhost", "http://tauri.localhost", "http://localhost:5173"):
        assert client.get("/api/memory/export", headers={"origin": ok}).status_code == 200, ok
    # same-origin pages (the app, OBS overlay, desk window) send their own address
    assert client.get("/api/memory/export", headers={"host": "127.0.0.1:8765",
                                                     "origin": "http://127.0.0.1:8765"}).status_code == 200
    assert client.post("/api/realtime/session", json={}, headers={"origin": "null"}).status_code == 403


def test_host_is_local_parsing():
    from nami.app import host_is_local
    assert host_is_local("127.0.0.1:8765") and host_is_local("LOCALHOST") and host_is_local("[::1]:1")
    assert host_is_local("localhost.:8765")
    for bad in (None, "", "evil.example", "127.0.0.1.evil.example:8765", "localhost.evil.example",
                "[::1", "0.0.0.0:8765", "192.168.1.5:8765"):
        assert not host_is_local(bad), bad


def test_provider_switch_requires_key(client):
    assert client.post("/api/config", json={"chat_provider": "anthropic"}).status_code == 400
    assert client.post("/api/config", json={"chat_provider": "mock"}).status_code == 200


def test_realtime_cost_estimate():
    book = CostBook.load(REPO_ROOT / "config" / "pricing.json")
    usage = {"input_tokens": 1500, "output_tokens": 600,
             "input_token_details": {"text_tokens": 1000, "audio_tokens": 500, "cached_tokens": 800,
                                     "cached_tokens_details": {"text_tokens": 800,
                                                               "audio_tokens": 0}},
             "output_token_details": {"text_tokens": 100, "audio_tokens": 500}}
    rep = realtime_usage_from_response_done("gpt-realtime-2.1-mini", usage)
    assert (rep.text_in, rep.text_cached_in, rep.audio_in, rep.audio_out) == (200, 800, 500, 500)
    cost = book.estimate(rep)
    expected = (200 * 0.6 + 800 * 0.06 + 100 * 2.4 + 500 * 10 + 500 * 20) / 1e6
    assert abs(cost - expected) < 1e-9
    assert book.estimate(realtime_usage_from_response_done("unknown-model", usage)) is None


def test_usage_endpoint(client):
    r = client.post("/api/usage", json={"session_id": "s3", "model": "gpt-realtime-2.1-mini",
                                        "usage": {"output_token_details": {"audio_tokens": 1000}}})
    assert r.json()["cost_usd"] == 0.02


def test_session_config_vad_modes():
    c = build_session_config(model="m", voice="marin", instructions="i", vad="server_vad")
    assert c["audio"]["input"]["turn_detection"]["type"] == "server_vad"
    c = build_session_config(model="m", voice="marin", instructions="i", vad="semantic_vad")
    assert c["audio"]["input"]["turn_detection"]["type"] == "semantic_vad"
    assert c["audio"]["output"]["voice"] == "marin"


def test_expression_endpoint(client):
    r = client.post("/api/expression", json={"text": "omg no way!!"})
    assert r.json()["expression"]["emotion"] == "excited"


def test_avatar_listing(settings, tmp_path):
    from fastapi.testclient import TestClient

    from nami.app import create_app
    from nami.intelligence.providers import MockProvider

    av = tmp_path / "avatars"
    av.mkdir()
    (av / "nami.vrm").write_bytes(b"glTF")
    c = TestClient(create_app(settings.model_copy(update={"avatars_dir": av}),
                              provider=MockProvider()))
    assert c.get("/api/avatars").json() == {"avatars": ["nami.vrm"], "default": "nami.vrm", "outfits": []}
    (av / "outfits").mkdir()
    (av / "outfits" / "summer.vrm").write_bytes(b"glTF")
    assert c.get("/api/avatars").json()["outfits"] == ["summer.vrm"]
    assert c.get("/avatars/nami.vrm").content == b"glTF"
    # the official, sellable Nami wins over the player's own nami.vrm
    (av / "nami-official.vrm").write_bytes(b"glTF")
    assert c.get("/api/avatars").json()["default"] == "nami-official.vrm"


def test_config_reports_core_without_personal_details(client):
    data = client.get("/api/config").json()
    assert data["personality"]["version"] == "2.3.0"
    assert data["personality"]["user_profile_loaded"] is True
    assert data["personality"]["shared_memories"] >= 1
    assert "Sam" not in json.dumps(data)


def test_world_state_roundtrip_and_validation(client):
    w = client.get("/api/world").json()
    assert w["location"] == "desk" and w["outfit"] == "default"
    w.update(outfit="hoodie", location="bed", posture="lying_down", music_playing="night drive")
    assert client.put("/api/world", json=w).status_code == 200
    assert client.get("/api/world").json()["outfit"] == "hoodie"
    for bad in ({"outfit": "../../x"}, {"mood": "furious"}, {"energy": 7}, {"rm": "-rf"}):
        assert client.put("/api/world", json={**w, **bad}).status_code == 422
    assert client.get("/api/world").json()["outfit"] == "hoodie"


def test_world_put_blocks_foreign_origin(client):
    r = client.put("/api/world", json={}, headers={"origin": "https://evil.example"})
    assert r.status_code == 403


def test_corrupt_world_file_falls_back(client, settings):
    (settings.data_dir / "world_state.json").write_text("{nope")
    assert client.get("/api/world").json()["mood"] == "happy"


def test_room_listing_only_lists_folders_with_a_model(settings, tmp_path):
    from fastapi.testclient import TestClient

    from nami.app import create_app
    from nami.intelligence.providers import MockProvider

    rooms = tmp_path / "rooms"
    (rooms / "starry").mkdir(parents=True)
    (rooms / "starry" / "room.fbx").write_bytes(b"Kaydara FBX")
    (rooms / "empty").mkdir()
    c = TestClient(create_app(settings.model_copy(update={"rooms_dir": rooms}), provider=MockProvider()))
    assert c.get("/api/rooms").json() == {"rooms": ["starry"]}
    assert c.get("/rooms/starry/room.fbx").content == b"Kaydara FBX"


def test_extra_rooms_are_git_ignored():
    from pathlib import Path

    ignore = (Path(__file__).resolve().parents[2] / ".gitignore").read_text()
    assert "assets/rooms/*" in ignore
