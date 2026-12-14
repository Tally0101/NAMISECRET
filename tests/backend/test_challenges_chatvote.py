"""Minecraft challenge modes and Chat vs Nami (votes, free requests, channel points)."""

from __future__ import annotations

import asyncio
import json
import random
import time

from fastapi.testclient import TestClient

from nami.gaming.challenges import BLUEPRINTS, Challenges
from nami.gaming.minecraft import SHAPES, parse_do
from nami.intelligence.providers import MockProvider
from nami.play.chatvote import CATALOG, ChatVote, is_mean, match_request
from nami.play.cohost import ChatFilter, ChatMsg
from nami.play.twitch_points import TwitchPoints


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def run(coro):
    return asyncio.run(coro)


# -- challenges (pure) -----------------------------------------------------------------

def test_blueprints_are_buildable_commands():
    for bp in BLUEPRINTS:
        assert bp in SHAPES and parse_do(f"build {bp}") == {"type": "build", "shape": bp, "block": None}
    assert parse_do("hide Tally_") == {"type": "hide", "player": "Tally_"}
    assert parse_do("stay") == {"type": "stay"}


def test_build_off_first_done_wins_and_records(tmp_path):
    clock = Clock()
    ch = Challenges(lambda: "Tally_", tmp_path / "rec.json", clock=clock)
    step = ch.start("blueprint", {"blueprint": "arch"})
    assert step.actions == [{"type": "build", "shape": "arch", "block": None}] and "GO" in step.prompt
    clock.t += 95
    step = ch.on_done({"type": "build", "shape": "arch"}, True, "arch: placed 11/11")
    assert ch.run.outcome == "nami_won" and "1:35" in step.prompt
    assert ch.mark("tally_done").prompt is None                 # too late, it's over
    # Tally wins the next one
    ch.start("blueprint", {"blueprint": "well"})
    step = ch.mark("tally_done")
    assert ch.run.outcome == "tally_won" and {"type": "stop"} in step.actions
    rec = json.loads((tmp_path / "rec.json").read_text())
    assert rec["played"]["blueprint"] == 2 and rec["won"]["blueprint"] == 2


def test_hide_and_seek_both_ways():
    clock = Clock()
    ch = Challenges(lambda: "Tally_", None, clock=clock)
    step = ch.start("hide_seek", {"role": "nami_hides"})
    assert step.actions == [{"type": "hide", "player": "Tally_"}]
    assert "never reveal" in ch.prompt_text()
    clock.t += 301
    step = ch.tick()
    assert ch.run.outcome == "nami_won" and step.actions[0]["type"] == "come"
    # Nami seeks: counts first, then seeks, then spots Tally
    ch.start("hide_seek", {"role": "nami_seeks"})
    assert ch.tick().actions == []
    clock.t += 31
    assert ch.tick().actions == [{"type": "seek", "player": "Tally_"}]
    clock.t += 40
    ch.on_event("spotted", "you spotted Tally_ 6 blocks away")
    assert ch.run.outcome == "nami_won"


def test_protect_waits_for_night_and_survives_or_fails():
    clock = Clock()
    ch = Challenges(lambda: "Tally_", None, clock=clock)
    step = ch.start("protect", {}, {"day": True})
    assert step.actions == [{"type": "stay"}] and ch.run.stage == "waiting_night"
    assert ch.on_event("morning", "").prompt is None             # no sunrise before a night
    ch.on_event("night", "it's getting dark")
    assert ch.run.stage == "night"
    step = ch.on_event("morning", "the sun came up")
    assert ch.run.outcome == "survived" and {"type": "emote", "kind": "dance"} in step.actions
    ch.start("protect", {}, {"day": False})
    ch.on_event("death", "killed")
    assert ch.run.outcome == "failed"


def test_speedrun_splits_and_hardcore_best(tmp_path):
    clock = Clock()
    ch = Challenges(lambda: "Tally_", tmp_path / "r.json", clock=clock)
    assert ch.start("speedrun").actions == [{"type": "follow", "player": "Tally_"}]
    clock.t += 40
    step = ch.on_status({"inventory": ["oak_log x3", "dirt x2"], "dimension": "overworld"})
    assert "first wood" in step.prompt and ch.run.splits[0]["t"] == 40
    assert ch.on_status({"inventory": ["oak_log x3"], "dimension": "overworld"}).prompt is None   # once
    clock.t += 600
    ch.on_event("dimension", "you went to the_nether")
    assert [s["key"] for s in ch.run.splits] == ["wood", "nether"]
    ch.mark("finished")
    assert ch.records["best"]["speedrun"] == 640
    ch.start("hardcore")
    clock.t += 125
    step = ch.on_event("death", "killed by a zombie")
    assert ch.run.outcome == "failed" and "2:05" in step.prompt and ch.records["best"]["hardcore"] == 125


# -- Chat vs Nami (pure) ---------------------------------------------------------------

def test_mean_requests_are_spotted_nice_ones_are_not():
    f = ChatFilter()
    for mean in ("kill the streamer", "burn down tally's house", "grief the base", "say I hate you",
                 "insult everyone", "put lava on him", "blow up their stuff with tnt"):
        assert is_mean(mean, f), mean
    for nice in ("build a heart", "dance!", "go chop some trees", "fight the zombie", "pick flowers"):
        assert not is_mean(nice, f), nice


def test_free_requests_map_only_to_the_allow_list():
    allowed = ["dance", "heart", "wood", "follow"]
    assert match_request("can you dance", allowed) == "dance"
    assert match_request("build a heart please", allowed) == "heart"
    assert match_request("chop some trees", allowed) == "wood"
    assert match_request("build a tower", allowed) is None            # tower not ticked
    assert match_request("op me", allowed) is None


def _vote(tmp_path, clock, ran, said):
    async def runner(key, who, via):
        ran.append((key, who, via))
        return True, "ok"

    def say(text, to, expr):
        said.append(text)
    v = ChatVote(tmp_path / "v.json", runner, say, lambda: ChatFilter(), clock=clock, rng=random.Random(3))
    v.enabled = True
    return v


def test_vote_round_one_vote_each_and_winner_runs(tmp_path):
    clock, ran, said = Clock(), [], []
    v = _vote(tmp_path, clock, ran, said)
    v.update({"allowed": ["dance", "heart", "wood"], "options": 3, "vote_s": 20})
    r = v.start_round()
    assert len(r.options) == 3 and "!1 !2 !3" in said[-1]
    first = r.options[1]
    v.receive(ChatMsg("twitch", "a", "!2"), "a")
    v.receive(ChatMsg("twitch", "a", "!1"), "a")              # can't switch / vote twice
    v.receive(ChatMsg("twitch", "b", "!vote 2"), "b")
    v.receive(ChatMsg("twitch", "c", f"!{r.options[0]}"), "c")  # by name works too
    assert r.tally() == [1, 2, 0]
    run(v.tick())
    assert ran == []                                           # still open
    clock.t += 21
    run(v.tick())
    assert ran == [(first, "chat vote", "vote")] and v.last["key"] == first
    assert v.round is None


def test_requests_refuse_mean_and_respect_cooldown(tmp_path):
    clock, ran, said = Clock(), [], []
    v = _vote(tmp_path, clock, ran, said)
    v.update({"allowed": ["dance", "heart"], "cooldown_s": 30})
    v.receive(ChatMsg("twitch", "troll", "!nami kill the streamer"), "troll")
    assert ran == [] and "troll" in said[-1] and v.history[-1]["result"] == "refused (mean)"
    v.receive(ChatMsg("twitch", "fan", "!nami do a dance"), "fan")
    v.receive(ChatMsg("twitch", "fan2", "!nami build a heart"), "fan2")
    run(v.tick())
    assert ran == [("dance", "fan", "request")]
    run(v.tick())
    assert len(ran) == 1                                       # cooldown
    clock.t += 31
    run(v.tick())
    assert ran[-1] == ("heart", "fan2", "request")
    v.receive(ChatMsg("twitch", "fan", "!nami dance again"), "fan")
    assert v.queue == []                                       # same viewer, too soon


def test_points_redemptions_refund_when_refused(tmp_path):
    clock, ran, said = Clock(), [], []
    v = _vote(tmp_path, clock, ran, said)
    results = []

    async def done(ok):
        results.append(ok)
    assert v.request("grief their house", "x", "x", via="points", done=done) == "refused"
    assert v.redeem("dance", "fan", done) == "queued"
    run(v.tick())
    assert ran == [("dance", "fan", "points")] and results == [True]


# -- Twitch (fake HTTP, no network) ------------------------------------------------------

class FakeResp:
    def __init__(self, code, body, ctype="application/json"):
        self.status_code, self._body, self.headers = code, body, {"content-type": ctype}

    def json(self):
        return self._body


class FakeHttp:
    def __init__(self):
        self.calls = []
        self.polls = 0

    async def post(self, url, data=None):
        self.calls.append(("POST", url, data))
        if url.endswith("/device"):
            return FakeResp(200, {"device_code": "dc", "user_code": "ABCD1234", "interval": 0,
                                  "verification_uri": "https://www.twitch.tv/activate?public=true&device-code=ABCD1234",
                                  "expires_in": 30})
        self.polls += 1
        if self.polls == 1:
            return FakeResp(400, {"status": 400, "message": "authorization_pending"})
        return FakeResp(200, {"access_token": "at_secret", "refresh_token": "rt_secret", "expires_in": 14000})

    async def get(self, url, headers=None):
        return FakeResp(200, {"user_id": "123", "login": "tally_streams"})

    async def request(self, method, url, headers=None, params=None, json=None):
        self.calls.append((method, url, json, params))
        if "custom_rewards?" in url:
            return FakeResp(200, {"data": [{"id": f"rw{len(self.calls)}"}]})
        return FakeResp(204, {})


def test_twitch_device_sign_in_keeps_tokens_private(tmp_path):
    async def go():
        http = FakeHttp()
        tp = TwitchPoints(tmp_path / "tok.json", lambda: "abcdefghij0123456789", http=http)
        view = await tp.begin_sign_in()
        assert view["pending"]["user_code"] == "ABCD1234"
        for _ in range(60):
            if tp.token:
                break
            await asyncio.sleep(0.05)
        pub = tp.public()
        assert pub["connected"] and pub["login"] == "tally_streams"
        assert "secret" not in json.dumps(pub)
        grant = [c for c in http.calls if c[1].endswith("/token")][-1][2]
        assert grant["grant_type"] == "urn:ietf:params:oauth:grant-type:device_code" and "client_secret" not in grant
        made = await tp.create_rewards([("dance", "Nami: dance", False), ("ask", "Ask Nami", True)], 300)
        assert set(made.values()) == {"dance", "ask"}
        ask_body = [c for c in http.calls if c[0] == "POST" and c[2] and c[2].get("title") == "Ask Nami"][0][2]
        assert ask_body["is_user_input_required"] is True and ask_body["cost"] == 300
        await tp.set_status("rw1", "red1", False)
        patch = http.calls[-1]
        assert patch[0] == "PATCH" and patch[2] == {"status": "CANCELED"} and patch[3]["reward_id"] == "rw1"
    run(go())


# -- through the app: challenge over the API, chat vote runs a Minecraft command ------------

def test_app_challenge_and_chat_vote_drive_her_body(settings, tmp_path):
    from test_minecraft import _app, wait_for
    fake, app = _app(settings, tmp_path, MockProvider(seed=1))
    with TestClient(app) as c:
        c.post("/api/minecraft/connect", json={"owner": "Tally_"})
        wait_for(c, lambda s: s["phase"] == "playing")
        assert c.post("/api/minecraft/challenge", json={"op": "start", "kind": "nope"}).status_code == 422
        snap = c.post("/api/minecraft/challenge", json={"op": "start", "kind": "protect"}).json()
        assert snap["challenge"]["run"]["kind"] == "protect"
        wait_for(c, lambda s: any(m.get("action") == {"type": "stay"} for m in fake.sent if m["cmd"] == "act"))
        c.post("/api/minecraft/challenge", json={"op": "end"})
        assert c.get("/api/minecraft").json()["challenge"]["run"]["outcome"] == "ended"

        # Chat vs Nami: co-host reads chat, a !nami request becomes a Minecraft command
        c.post("/api/cohost/start")
        v = c.put("/api/chatvote/settings", json={"allowed": ["dance", "heart"], "cooldown_s": 10}).json()
        assert "twitch_client_id" in v["settings"] and v["twitch"]["connected"] is False
        c.post("/api/chatvote/start")
        c.post("/api/cohost/test", json={"user": "fan", "text": "!nami build a heart"})
        c.post("/api/cohost/test", json={"user": "troll", "text": "!nami grief the house"})
        t0 = time.time()
        while time.time() - t0 < 4 and not any(m.get("action", {}).get("shape") == "heart"
                                               for m in fake.sent if m["cmd"] == "act"):
            time.sleep(0.1)
        acts = [m["action"] for m in fake.sent if m["cmd"] == "act"]
        assert {"type": "build", "shape": "heart", "block": None} in acts
        feed = c.get("/api/cohost").json()["feed"]
        assert any(f["kind"] == "vote" and "troll" in f["text"] for f in feed)
        assert c.post("/api/chatvote/round").status_code == 200
        assert c.get("/api/chatvote").json()["round"]["seconds_left"] > 0
        c.post("/api/chatvote/stop")
        c.post("/api/cohost/stop")
        assert c.post("/api/twitch/signin").status_code == 400      # no client id yet
        c.post("/api/minecraft/disconnect")
