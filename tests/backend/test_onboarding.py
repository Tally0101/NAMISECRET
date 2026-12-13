"""Welcome screen: saving the player's own AI key and their name from the app."""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.config import BadKeyError, env_file_of, load_settings, save_api_key
from nami.intelligence.providers import MockProvider


def test_save_key_keeps_other_lines_and_switches_brain(settings, tmp_path):
    env = tmp_path / ".env"
    env.write_text("# my notes\nNVIDIA_API_KEY=old-old-old-old-old\nNAMI_DAILY_LIMIT_USD=2\n", encoding="utf-8")
    s = settings.model_copy(update={"env_path": env})
    save_api_key(s, "nvidia", "  nvapi-abcdefghijklmnop_1234  ")
    text = env.read_text(encoding="utf-8")
    assert text.splitlines() == ["# my notes", "NVIDIA_API_KEY=nvapi-abcdefghijklmnop_1234",
                                 "NAMI_DAILY_LIMIT_USD=2", "NAMI_CHAT_PROVIDER=nvidia"]
    assert s.nvidia_api_key == "nvapi-abcdefghijklmnop_1234"
    assert "nvidia" in s.available_providers and s.chat_provider == "nvidia"


def test_saved_key_is_read_back_on_restart(settings, tmp_path, monkeypatch):
    for k in ("NVIDIA_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "NAMI_CHAT_PROVIDER"):
        monkeypatch.delenv(k, raising=False)
    env = tmp_path / ".env"
    save_api_key(settings.model_copy(update={"env_path": env}), "nvidia", "nvapi-0123456789abcdef")
    s = load_settings(env)
    assert s.nvidia_api_key == "nvapi-0123456789abcdef" and s.chat_provider == "nvidia"
    assert env_file_of(s) == env


@pytest.mark.parametrize("key", ["short", "nvapi-has spaces in it ok", "nvapi-abc\nOPENAI_API_KEY=x123456789", "x" * 300])
def test_bad_keys_are_refused(settings, tmp_path, key):
    s = settings.model_copy(update={"env_path": tmp_path / ".env"})
    with pytest.raises(BadKeyError):
        save_api_key(s, "nvidia", key)
    assert not (tmp_path / ".env").exists()


def test_unknown_provider_is_refused(settings, tmp_path):
    with pytest.raises(BadKeyError):
        save_api_key(settings.model_copy(update={"env_path": tmp_path / ".env"}), "mock", "abcdefghijklmnopqrstu")


def test_env_defaults_next_to_data_dir(settings, tmp_path):
    assert env_file_of(settings) == tmp_path / ".env"   # data_dir is tmp_path/data: never the repo's .env in tests


@pytest.fixture
def app_client(settings, tmp_path, minter):
    from nami.voice.realtime import RealtimeSessionFactory
    s = settings.model_copy(update={"openai_api_key": None, "env_path": tmp_path / ".env"})
    rt = RealtimeSessionFactory(None, s.realtime_model, s.realtime_voice, s.realtime_vad, minter=minter)
    return TestClient(create_app(s, provider=MockProvider(seed=1), realtime=rt))


def test_keys_endpoint_never_echoes_the_key(app_client, tmp_path):
    secret = "nvapi-SECRET-abcdefghijklmnop"
    r = app_client.post("/api/keys", json={"provider": "nvidia", "key": secret})
    assert r.status_code == 200, r.text
    assert secret not in r.text
    body = r.json()
    assert body["keys_set"]["nvidia"] is True and body["chat_provider"] == "nvidia"
    assert secret not in app_client.get("/api/config").text
    assert f"NVIDIA_API_KEY={secret}" in (tmp_path / ".env").read_text(encoding="utf-8")


def test_keys_endpoint_rejects_junk(app_client):
    r = app_client.post("/api/keys", json={"provider": "nvidia", "key": "oops"})
    assert r.status_code == 400 and "oops" not in r.text
    assert app_client.post("/api/keys", json={"provider": "mock", "key": "abcdefghijklmnopqrstuv"}).status_code == 400


def test_openai_key_turns_on_voice_calls_without_restart(app_client):
    assert app_client.get("/api/config").json()["realtime_available"] is False
    r = app_client.post("/api/keys", json={"provider": "openai", "key": "sk-test-abcdefghijklmnop"})
    assert r.status_code == 200
    assert r.json()["realtime_available"] is True
    assert app_client.post("/api/realtime/session", json={}).status_code == 200


def test_keys_endpoint_refuses_other_websites(app_client):
    r = app_client.post("/api/keys", json={"provider": "nvidia", "key": "nvapi-abcdefghijklmnop"},
                        headers={"origin": "https://evil.example"})
    assert r.status_code == 403


def test_profile_name_keeps_other_fields(app_client, core_dir):
    path = core_dir / "user_profile.json"
    before = json.loads(path.read_text(encoding="utf-8"))
    r = app_client.post("/api/profile/name", json={"name": "  River   Song "})
    assert r.status_code == 200 and "River" not in r.text   # personal: not echoed
    after = json.loads(path.read_text(encoding="utf-8"))
    assert after["name"] == "River Song"
    assert {k: v for k, v in after.items() if k != "name"} == {k: v for k, v in before.items() if k != "name"}


def test_profile_name_creates_profile_for_new_player(app_client, core_dir):
    (core_dir / "user_profile.json").unlink()
    assert app_client.get("/api/config").json()["personality"]["user_profile_loaded"] is False
    r = app_client.post("/api/profile/name", json={"name": "Kai"})
    assert r.json() == {"ok": True, "user_profile_loaded": True}
    assert app_client.get("/api/config").json()["personality"]["user_profile_loaded"] is True


@pytest.mark.parametrize("name", ["", "   ", "a\u0007b", "x" * 41])
def test_profile_name_rejects_junk(app_client, name):
    assert app_client.post("/api/profile/name", json={"name": name}).status_code in (400, 422)
