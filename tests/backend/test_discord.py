"""Nami in Discord voice calls: consent, who she answers, leave/hush, privacy, and the token."""

from __future__ import annotations

import asyncio
import base64
import io
import json
import time
import wave

import numpy as np
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.expression.events import Emotion, ExpressionEvent, Gesture
from nami.intelligence.providers import MockProvider
from nami.intelligence.providers.base import ChatResult, Usage
from nami.voice.discord_call import (
    DISCORD_RATE,
    addressed,
    short_line,
    to_discord_pcm,
    wants_hush,
    wants_leave,
)

TOKEN = "MTIzNDU2.fake-bot-token.SECRET"
TALLY = "111111111111111111"
FRIEND = "222222222222222222"


def make_wav(seconds=0.5, rate=22050, channels=1) -> bytes:
    n = int(seconds * rate)
    s = (8000 * np.sin(np.arange(n) * 2 * np.pi * 440 / rate)).astype("<i2")
    if channels == 2:
        s = np.repeat(s, 2)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(s.tobytes())
    return buf.getvalue()


def test_wake_words_leave_and_hush():
    assert addressed("hey Nami what do you think")
    assert addressed("Naomi, you there?")            # how Whisper often hears her name
    assert not addressed("the tsunami level in that game")
    assert wants_leave("Nami, leave please")
    assert wants_leave("okay nami bye bye")
    assert not wants_leave("nami don't leave yet")
    assert not wants_leave("I have to leave soon")     # not to her
    assert wants_hush("nami shush")
    assert not wants_hush("be quiet")


def test_voice_audio_becomes_48k_stereo():
    pcm = to_discord_pcm(make_wav(0.5, 22050))
    assert len(pcm) == round(0.5 * 22050 * DISCORD_RATE / 22050) * 4
    a = np.frombuffer(pcm, dtype="<i2").reshape(-1, 2)
    assert (a[:, 0] == a[:, 1]).all() and np.abs(a).max() > 7000
    assert len(to_discord_pcm(make_wav(0.25, 16000, 2))) == int(0.25 * DISCORD_RATE) * 4


def test_short_line_keeps_it_speakable():
    assert short_line("**hi** 😄 *giggles* there") == "hi there"
    assert len(short_line("word " * 80).split()) <= 41


class FakeBot:
    """Stands in for `node discord/bot.mjs`."""

    def __init__(self):
        self.sent: list[dict] = []
        self.stdout = None
        self.returncode = None
        bot = self

        class Stdin:
            def write(self, data: bytes):
                for line in data.decode().splitlines():
                    bot.on(json.loads(line))

            def is_closing(self):
                return bot.returncode is not None
        self.stdin = Stdin()

    def feed(self, obj):
        self.stdout.feed_data((json.dumps(obj) + "\n").encode())

    def members(self):
        return [{"id": TALLY, "name": "tally", "bot": False, "owner": True, "ignored": False},
                {"id": FRIEND, "name": "Jo", "bot": False, "owner": False, "ignored": False}]

    def on(self, m):
        self.sent.append(m)
        if m["cmd"] == "join":
            self.feed({"ev": "joined", "guild": "Friends", "channel": "Gaming", "channel_id": "333333333333333333",
                       "members": self.members()})
        elif m["cmd"] == "play":
            self.feed({"ev": "played"})
        elif m["cmd"] == "leave":
            self.feed({"ev": "left", "reason": "asked to leave"})
        elif m["cmd"] == "quit":
            self.returncode = 0
            self.stdout.feed_eof()

    async def wait(self):
        return 0

    def kill(self):
        self.returncode = -9


class FakeStt:
    """Each clip carries its own 'transcript' after the WAV header, so tests choose what was said."""

    def __init__(self):
        self.calls = 0

    def status(self):
        return {"state": "ready"}

    async def warm_up(self):
        pass

    async def transcribe(self, wav: bytes) -> str:
        self.calls += 1
        return wav.split(b"|", 1)[1].decode()


class FakeEngine:
    def __init__(self):
        self.said: list[str] = []

    def synthesize(self, voice, text):
        self.said.append(text)
        return make_wav(0.2), "audio/wav"


class FakeTts:
    def __init__(self):
        self.engine_ = FakeEngine()
        self.piper = self.engine_

    def engine(self, voice_id):
        assert voice_id.startswith("piper:")
        return self.engine_, voice_id.split(":", 1)[1]

    def voices(self):
        return []


class Scripted(MockProvider):
    name = "nvidia"
    model = "nvidia/test"

    def __init__(self, replies):
        super().__init__(seed=1)
        self.replies = list(replies)
        self.prompts = []

    async def respond(self, instructions, messages):
        self.prompts.append((instructions, messages[-1].content))
        text = self.replies.pop(0) if self.replies else "haha yeah"
        return ChatResult(text=text, expression=ExpressionEvent(emotion=Emotion.happy, gesture=Gesture.none,
                          intensity=0.5, source="model"), provider=self.name, model=self.model, usage=Usage(400, 20))


def _app(settings, tmp_path, provider, token=TOKEN):
    fake, stt, tts = FakeBot(), FakeStt(), FakeTts()

    async def spawn():
        fake.stdout = asyncio.StreamReader()
        fake.feed({"ev": "ready", "tag": "Nami#0001", "owner_id": TALLY, "owner_name": "tally",
                   "invite": "https://discord.com/oauth2/authorize?client_id=1", "guilds": [{"id": "1", "name": "Friends"}],
                   "owner_channel": "Gaming"})
        return fake
    s = settings.model_copy(update={"discord_bot_token": token})
    app = create_app(s, provider=provider, stt=stt, tts=tts, discord_spawn=spawn)
    (tmp_path / "discord" / "node_modules" / "discord.js").mkdir(parents=True, exist_ok=True)
    (tmp_path / "discord" / "node_modules" / "@discordjs" / "voice").mkdir(parents=True, exist_ok=True)
    app.state.discord.dir = tmp_path / "discord"
    return fake, stt, tts, app


def wait_for(client, pred, timeout=3.0):
    t0 = time.time()
    snap = None
    while time.time() - t0 < timeout:
        snap = client.get("/api/discord").json()
        if pred(snap):
            return snap
        time.sleep(0.03)
    raise AssertionError(f"timed out; last: {snap}")


def heard(c, fake, user_id, name, text, owner=False):
    wav = base64.b64encode(b"RIFFfake|" + text.encode()).decode()
    c.portal.call(fake.feed, {"ev": "heard", "user_id": user_id, "name": name, "owner": owner, "wav": wav})


def test_joins_announces_and_answers_when_called(settings, tmp_path):
    prov = Scripted(["Jo! Obviously the blue team, duh.", "Because blue is the best colour, Jo."])
    fake, _stt, tts, app = _app(settings, tmp_path, prov)
    with TestClient(app) as c:
        snap = c.get("/api/discord").json()
        assert snap["phase"] == "off" and snap["token_set"] is True and TOKEN not in json.dumps(snap)
        assert c.post("/api/discord/join", json={}).status_code == 400          # not started yet
        c.post("/api/discord/start")
        wait_for(c, lambda s: s["phase"] == "online")
        assert c.post("/api/discord/join", json={"channel_id": "../../x"}).status_code == 422
        c.post("/api/discord/join", json={})
        snap = wait_for(c, lambda s: s["phase"] == "in_call" and any(e["kind"] == "say" for e in s["events"]))
        # consent: she says out loud that she's an AI and listening, and how to make her leave
        intro = tts.engine_.said[0]
        assert "AI" in intro and "listening" in intro and "leave" in intro
        assert "Discord voice call with tally" in c.get("/api/scene").json()["playing"]

        heard(c, fake, FRIEND, "Jo", "so who wins this round")              # not to her: silence
        time.sleep(0.2)
        assert len(prov.prompts) == 0
        heard(c, fake, FRIEND, "Jo", "Nami which team are you on")
        wait_for(c, lambda s: sum(e["kind"] == "say" for e in s["events"]) == 2)
        instructions, last = prov.prompts[0]
        assert last == "[Jo in the call] Nami which team are you on"
        assert "Discord voice call" in instructions and "so who wins this round" in instructions
        assert "don't bring up private things" in instructions
        # right after she answered Jo, Jo's follow-up counts as talking to her
        heard(c, fake, FRIEND, "Jo", "why that one")
        wait_for(c, lambda s: sum(e["kind"] == "say" for e in s["events"]) == 3)
        plays = [m for m in fake.sent if m["cmd"] == "play"]
        assert len(plays) == 3 and all(len(base64.b64decode(p["pcm"])) % 4 == 0 for p in plays)

        # anyone can make her leave by voice
        heard(c, fake, FRIEND, "Jo", "okay Nami, leave now")
        snap = wait_for(c, lambda s: s["phase"] == "online")
        assert any(m["cmd"] == "leave" for m in fake.sent)
        assert "bye" in tts.engine_.said[-1].lower()
        assert c.get("/api/scene").json()["playing"] == ""
        c.post("/api/discord/stop")
        assert c.get("/api/discord").json()["phase"] == "off"


def test_hush_and_chatty_mode(settings, tmp_path):
    prov = Scripted(["ooh I love that song"])
    fake, _stt, _tts, app = _app(settings, tmp_path, prov)
    with TestClient(app) as c:
        c.post("/api/discord/start")
        wait_for(c, lambda s: s["phase"] == "online")
        c.post("/api/discord/join", json={})
        wait_for(c, lambda s: s["phase"] == "in_call")
        heard(c, fake, TALLY, "tally", "nami shush", owner=True)
        wait_for(c, lambda s: any("stop talking" in e["text"] for e in s["events"]))
        assert any(m["cmd"] == "hush" for m in fake.sent) and prov.prompts == []
        assert c.post("/api/discord/mode", json={"mode": "loud"}).status_code == 422
        app.state.discord._last_said = -1e9
        c.post("/api/discord/mode", json={"mode": "chatty"})
        heard(c, fake, FRIEND, "Jo", "this song on the radio is so good")
        wait_for(c, lambda s: any(e["text"] == "ooh I love that song" for e in s["events"]))


def test_privacy_nothing_said_is_kept_after_the_call(settings, tmp_path):
    prov = Scripted(["hi!"])
    fake, _stt, _tts, app = _app(settings, tmp_path, prov)
    with TestClient(app) as c:
        c.post("/api/discord/start")
        wait_for(c, lambda s: s["phase"] == "online")
        c.post("/api/discord/join", json={})
        wait_for(c, lambda s: s["phase"] == "in_call")
        dc = app.state.discord
        dc._call_started = time.time() - 300          # a 5-minute call
        heard(c, fake, FRIEND, "Jo", "my secret password is hunter2 nami")
        wait_for(c, lambda s: any(e["text"] == "hi!" for e in s["events"]))
        c.post("/api/discord/leave")
        wait_for(c, lambda s: s["phase"] == "online")
        assert not dc._log and not dc._history
        mems = c.get("/api/memories").json()
        texts = json.dumps(mems)
        assert "Discord voice call for 5 minutes with 1 of their friends" in texts
        assert "hunter2" not in texts and "Jo" not in texts
        assert not app.state.store.recent(limit=50)          # nothing went into chat history


def test_needs_token_and_install_and_never_returns_the_token(settings, tmp_path):
    _fake, _stt, _tts, app = _app(settings, tmp_path, MockProvider(seed=1), token=None)
    with TestClient(app) as c:
        r = c.post("/api/discord/start")
        assert r.status_code == 400 and "DISCORD_BOT_TOKEN" in r.json()["detail"]["message"]
    _fake, _stt, _tts, app = _app(settings, tmp_path, MockProvider(seed=1))
    app.state.discord.dir = tmp_path / "nothing"
    with TestClient(app) as c:
        r = c.post("/api/discord/start")
        assert r.status_code == 400 and "Install" in r.json()["detail"]["message"]
        for path in ("/api/discord", "/api/config"):
            assert TOKEN not in c.get(path).text


def test_crisis_in_a_call_gets_the_fixed_helpline_line_and_3h_reminder(settings, tmp_path):
    from nami.voice.discord_call import AI_REMINDER_SPOKEN, CRISIS_SPOKEN
    prov = Scripted(["sure thing"])
    fake, _stt, tts, app = _app(settings, tmp_path, prov)
    with TestClient(app) as c:
        c.post("/api/discord/start")
        wait_for(c, lambda s: s["phase"] == "online")
        c.post("/api/discord/join", json={})
        wait_for(c, lambda s: s["phase"] == "in_call")
        heard(c, fake, FRIEND, "Jo", "honestly I want to kill myself")       # not even addressed to her
        wait_for(c, lambda s: any(CRISIS_SPOKEN.startswith(e["text"]) and e["kind"] == "say" for e in s["events"]))
        assert prov.prompts == [] and "988" in CRISIS_SPOKEN.replace(" ", "")
        assert "kill myself" not in (settings.data_dir / "safety.json").read_text()
        # three hours into the call, she reminds everyone she's an AI before answering
        dc = app.state.discord
        dc.disclosure._told["call"] -= 3 * 3600 + 1
        heard(c, fake, FRIEND, "Jo", "Nami what's up")
        wait_for(c, lambda s: any(e["text"] == "sure thing" for e in s["events"]))
        said = [e["text"] for e in c.get("/api/discord").json()["events"] if e["kind"] == "say"]
        assert said.index(AI_REMINDER_SPOKEN) == said.index("sure thing") - 1
        assert "calm, warm and gentle" in prov.prompts[0][0]     # after a referral: gentle
