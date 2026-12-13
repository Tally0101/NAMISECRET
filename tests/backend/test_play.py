"""Play-together features: stats/achievements, clips, mini-game questions, co-host, watch party."""

from __future__ import annotations

import asyncio
import random
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace as NS

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.config import REPO_ROOT
from nami.expression.events import Emotion, ExpressionEvent, Gesture
from nami.intelligence.providers import MockProvider
from nami.intelligence.providers.base import ChatResult, Usage
from nami.play.clips import ClipError, ClipStore
from nami.play.cohost import ChatFilter, ChatMsg, CoHost, clean_settings, parse_irc
from nami.play.stats import PlayStats, StatsError, load_achievements
from nami.play.trivia import TriviaBank, knowme_facts, knowme_round, parse_batch
from nami.screen import Look, ScreenWatch

ACH = load_achievements(REPO_ROOT / "config" / "achievements.json")


class FakeProvider:
    name = "fake"
    model = "fake-1"

    def __init__(self, texts):
        self.texts = list(texts)
        self.calls = []

    async def respond(self, instructions, messages):
        self.calls.append((instructions, messages))
        return ChatResult(text=self.texts.pop(0), provider="fake", model="fake-1", usage=Usage(10, 5),
                          expression=ExpressionEvent(emotion=Emotion.happy, gesture=Gesture.none, intensity=0.6))


def run(coro):
    return asyncio.run(coro)


# -- stats + achievements ------------------------------------------------------------

def test_achievements_file_is_valid_and_earned_only():
    ids = {a.id for a in ACH}
    assert len(ids) == len(ACH) >= 10
    assert all(a.goal > 0 and a.title and a.description for a in ACH)


def test_stats_count_results_and_unlock_once(tmp_path):
    s = PlayStats(tmp_path / "db.sqlite3", ACH)
    new = s.record_game("rally", "win", seconds=120)
    assert {a.id for a in new} == {"first_game", "first_win"}
    assert s.record_game("rally", "win") == []
    new = s.record_game("rally", "win")
    assert [a.id for a in new] == ["rally_champ"]
    snap = s.snapshot()
    assert snap["stats"]["wins"] == 3 and snap["stats"]["per_game"]["rally"]["wins"] == 3
    unlocked = {a["id"] for a in snap["achievements"] if a["unlocked"]}
    assert unlocked == {"first_game", "first_win", "rally_champ"}
    assert "Tally won 3" in s.prompt_line()
    with pytest.raises(StatsError):
        s.record_game("poker", "win")
    with pytest.raises(StatsError):
        s.bump("affection")                # only app counters exist; nothing to buy or fake
    s.bump("play_seconds" if False else "clips_made")
    assert any(a["id"] == "first_clip" and a["unlocked"] for a in s.snapshot()["achievements"])


def test_one_report_cant_fake_hours(tmp_path):
    s = PlayStats(tmp_path / "db.sqlite3", ACH)
    s.record_game("trivia", "finished", seconds=10 ** 9)
    assert s.snapshot()["stats"]["hours_played"] == 6.0


# -- clips ---------------------------------------------------------------------------

def webm(tmp_path: Path, name: str, seconds: int = 2) -> bytes:
    out = tmp_path / name
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"testsrc=size=270x480:rate=30:duration={seconds}",
                    "-f", "lavfi", "-i", f"sine=duration={seconds}", "-c:v", "libvpx", "-c:a", "libopus", "-shortest", str(out)],
                   check=True)
    return out.read_bytes()


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_clip_pieces_join_into_one_mp4(tmp_path):
    store = ClipStore(tmp_path / "Videos" / "NAMI")
    cid = store.begin()
    for i in range(3):
        store.add_part(cid, i, webm(tmp_path, f"p{i}.webm"))
    out = store.finish(cid, seconds=4, total_seconds=6)
    assert out["mp4"] and out["file"].endswith(".mp4")
    f = store.path(out["file"])
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(f)],
                           capture_output=True, text=True, check=True)
    assert 3.0 <= float(probe.stdout) <= 5.0           # kept only the last ~4 s
    assert [c["file"] for c in store.list()] == [out["file"]]
    assert not list(store._tmp.iterdir())               # pieces deleted


def test_clips_without_ffmpeg_keep_webm_and_reject_junk(tmp_path):
    store = ClipStore(tmp_path / "out", ffmpeg=False)
    cid = store.begin()
    with pytest.raises(ClipError):
        store.add_part(cid, 0, b"<html>" + b"x" * 100)      # only WebM
    with pytest.raises(ClipError):
        store.add_part("../../etc", 0, b"\x1a\x45\xdf\xa3" + b"0" * 100)
    store.add_part(cid, 0, b"\x1a\x45\xdf\xa3" + b"0" * 100)
    out = store.finish(cid)
    assert out["mp4"] is False and out["file"].endswith(".webm")
    assert store.path("../secrets.mp4") is None and store.path(out["file"]) is not None
    for _ in range(5):
        store.begin()
    assert len(store._pending) == 3                    # old unfinished uploads are dropped


# -- trivia + quiz --------------------------------------------------------------------

GOOD = """What colour is the sky on a clear day? | Blue | Green | Red | Purple | A
1. Which animal says moo? | Dog | Cow | Cat | Duck | B
Bad line without pipes
What is 2+2? | 3 | 4 | 4 | 5 | B
Is this a question | a | b | c | d | A
What is the capital of France? | Rome | Paris | Berlin | Madrid | E"""


def test_parse_batch_is_strict():
    qs = parse_batch(GOOD)
    assert [q.q for q in qs] == ["What colour is the sky on a clear day?", "Which animal says moo?"]
    assert qs[1].answer == 1 and qs[1].choices[1] == "Cow"


def test_trivia_round_model_then_cache_then_builtin(tmp_path):
    bank = TriviaBank(tmp_path / "trivia.json")
    lines = "\n".join(f"Question number {i}? | a{i} | b{i} | c{i} | d{i} | C" for i in range(8))
    p = FakeProvider([lines])
    costs = []
    r = run(bank.round("science", p, lambda: None, costs.append))
    assert r["source"] == "model" and len(r["questions"]) == 8 and costs
    r2 = run(bank.round("science", p, lambda: None, costs.append))
    assert r2["source"] == "cache" and not p.texts and len(p.calls) == 1   # no second model call
    r3 = run(bank.round("video games", MockProvider(), lambda: None, costs.append, rng=random.Random(1)))
    assert r3["source"] == "builtin" and len(r3["questions"]) == 8
    r4 = run(bank.round("nonsense topic", FakeProvider(["garbage"]), lambda: None, costs.append))
    assert r4["topic"] == "general" and r4["source"] == "builtin"


def test_knowme_uses_approved_facts_only_and_needs_ai():
    mems = [NS(text="Tally's favourite colour is teal", kind="fact", origin="user"),
            NS(text="Tally plays guitar on weekends", kind="fact", origin="conversation"),
            NS(text="Tally is secretly a dragon", kind="joke_or_fiction", origin="user"),
            NS(text="On 2026-12-01: Tally beat you 7-3", kind="fact", origin="game")]
    facts = knowme_facts(mems)
    assert sorted(facts) == ["Tally plays guitar on weekends", "Tally's favourite colour is teal"]
    assert run(knowme_round(mems, MockProvider(), lambda: None, lambda r: None))["questions"] == []
    p = FakeProvider(["What's your favourite colour? | Red | Teal | Blue | Pink | B"])
    r = run(knowme_round(mems, p, lambda: None, lambda r: None))
    assert r["questions"][0]["answer"] == 1
    assert "dragon" not in p.calls[0][1][0].content


# -- co-host --------------------------------------------------------------------------

def test_filter_drops_links_spam_and_blocked_words():
    f = ChatFilter(["spoilers"])
    ok = lambda t: f.check(ChatMsg("t", "u", t))[0]   # noqa: E731
    assert ok("hi nami how's the run going?")
    assert not ok("check out www.free-stuff.com")
    assert not ok("buy followers at bit.ly/abc")
    assert not ok("aaaaaaaaaaaaaaaa")
    assert not ok("THIS IS ALL CAPS SHOUTING AT YOU")
    assert not ok("no SPOILERS please")                  # streamer's list
    assert not ok("you should k y s")                    # built-in, spaced out
    assert ok("this skyscraper level rocks")            # short stems only as whole words
    assert f.safe_name("cool_viewer99") == "cool_viewer99"
    assert f.safe_name("naughty boobs") == "someone in chat"
    assert f.safe_name("xX_nude_Xx") == "someone in chat"


def test_parse_twitch_irc():
    m = parse_irc("@badge-info=;badges=moderator/1;display-name=ModPerson;mod=1 "
                  ":modperson!modperson@modperson.tmi.twitch.tv PRIVMSG #chan :hey nami, nice one!")
    assert (m.user, m.text, m.mod) == ("ModPerson", "hey nami, nice one!", True)
    m = parse_irc("@badges=broadcaster/1;display-name=Streamer;mod=0 :streamer!s@s PRIVMSG #chan :test")
    assert m.broadcaster and m.mod
    m = parse_irc("@display-name=Fan;msg-id=resub;login=fan :tmi.twitch.tv USERNOTICE #chan :2 months!")
    assert (m.kind, m.user) == ("sub", "Fan")
    m = parse_irc("@msg-id=raid;msg-param-displayName=Raider;login=raider :tmi.twitch.tv USERNOTICE #chan")
    assert (m.kind, m.user) == ("raid", "Raider")
    assert parse_irc(":tmi.twitch.tv 001 justinfan123 :Welcome") is None


def test_settings_are_cleaned():
    s = clean_settings({"twitch_channel": "#My_Channel", "youtube_video_id": "https://youtube.com/watch?v=dQw4w9WgXcQ&t=1",
                        "reply_every_s": 1, "blocklist": ["  word ", "", 5]})
    assert (s.twitch_channel, s.youtube_video_id, s.reply_every_s, s.blocklist) == \
        ("my_channel", "dQw4w9WgXcQ", 10, ["word"])
    assert clean_settings({"twitch_channel": "bad channel!"}).twitch_channel == ""


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


def test_cohost_replies_rarely_safely_and_thanks(tmp_path):
    clock = Clock()
    said = []

    async def reply(name, text):
        said.append((name, text))
        return f"hey {name}, good question!", {"emotion": "happy", "intensity": 0.5, "gesture": "wave"}

    c = CoHost(tmp_path / "cohost.json", reply, clock=clock, rng=random.Random(1))
    c.update({"reply_every_s": 30})
    assert not c.receive(ChatMsg("test", "a", "ignored while off"))
    run(c.start())
    try:
        c.receive(ChatMsg("test", "lurker", "gg"))
        c.receive(ChatMsg("test", "asker", "nami what game is this?"))
        c.receive(ChatMsg("test", "spammer", "go to www.scam.net"))
        assert c.dropped == 1
        assert run(c.tick()) is None                     # first reply only after ~8 s
        clock.t += 9
        item = run(c.tick())
        assert item["kind"] == "reply" and item["to"] == "asker" and said == [("asker", "nami what game is this?")]
        c.receive(ChatMsg("test", "another", "nami again?"))
        clock.t += 10
        assert run(c.tick()) is None                     # rate limit: one every 30 s
        c.receive(ChatMsg("twitch", "Big_Fan", "", kind="sub"))
        item = run(c.tick())
        assert item["kind"] == "thanks" and "Big_Fan" in item["text"]
        c.update({"mods_only": True})
        c.queue.clear()
        c.receive(ChatMsg("test", "viewer", "nami hi?"))
        assert not c.queue and c.snapshot()["chat"][-1]["user"] == "viewer"
        snap = c.snapshot(since=1)
        assert [f["kind"] for f in snap["feed"]] == ["thanks"]
    finally:
        run(c.stop())
    assert (tmp_path / "cohost.json").is_file() and "nami what game" not in (tmp_path / "cohost.json").read_text()


def test_cohost_drops_her_own_bad_reply(tmp_path):
    clock = Clock()

    async def reply(name, text):
        return "go visit www.example.com", None

    c = CoHost(tmp_path / "c.json", reply, clock=clock)
    run(c.start())
    try:
        c.receive(ChatMsg("test", "v", "hello nami?"))
        clock.t += 60
        assert run(c.tick()) is None and not c.feed      # her line had a link: not said
    finally:
        run(c.stop())


# -- watch party ---------------------------------------------------------------------

def test_watch_party_hears_reacts_rarely_and_forgets():
    clock = Clock()
    w = ScreenWatch(clock=clock)
    w.rng = random.Random(0)
    w.start("watch")
    w.hear("  I can't believe you did that!  ")
    pic = "data:image/jpeg;base64," + "A" * 64
    seen = []

    async def ask(task, url):
        seen.append(task)
        return Look(seen="two people argue in a kitchen", speak=True, line="ooh, drama!")

    assert run(w.look(pic, ask)).speak is True
    assert "I can't believe you did that!" in seen[0] and "Watch party" in seen[0]
    clock.t += 13
    second = run(w.look(pic, ask))
    assert second is not None and second.speak is False      # too soon to react again (20-40 s)
    clock.t += 5
    assert run(w.look(pic, ask)) is None                     # watch mode looks every 12 s at most
    w.quiet = True
    assert "stay quiet" in w.task()
    w.stop()
    assert not w.heard and not w.recent and w.quiet is False


# -- endpoints -----------------------------------------------------------------------

@pytest.fixture
def play_client(settings, tmp_path, monkeypatch):
    monkeypatch.setenv("NAMI_CLIPS_DIR", str(tmp_path / "clips"))
    return TestClient(create_app(settings, provider=MockProvider(seed=1)))


def test_play_endpoints(play_client):
    c = play_client
    r = c.post("/api/play/stats/game", json={"game": "cards", "result": "loss", "seconds": 300}).json()
    assert {a["id"] for a in r["new"]} == {"first_game"} and r["stats"]["losses"] == 1
    assert c.post("/api/play/stats/game", json={"game": "cards", "result": "maybe"}).status_code == 400
    assert c.post("/api/play/stats/bump", json={"key": "watch_seconds", "n": 1800}).json()["new"][0]["id"] == "watch_party"
    t = c.post("/api/play/trivia", json={"topic": "space"}).json()
    assert t["source"] == "builtin" and t["questions"]
    assert c.post("/api/play/knowme").json()["questions"] == []        # offline mock: polite no
    cid = c.post("/api/clips/begin").json()["id"]
    assert c.post(f"/api/clips/{cid}/part/0", content=b"not a video" * 10).status_code == 400
    assert c.get("/api/clips").json()["clips"] == []
    # co-host: off until started; test messages; settings saved
    assert c.post("/api/cohost/test", json={"text": "hi"}).status_code == 409
    s = c.put("/api/cohost/settings", json={"twitch_channel": "", "reply_every_s": 15}).json()
    assert s["settings"]["reply_every_s"] == 15
    started = c.post("/api/cohost/start").json()
    assert started["active"] and started["new"][0]["id"] == "cohost"
    assert c.post("/api/cohost/test", json={"text": "check bit.ly/x"}).json()["kept"] is False
    assert c.post("/api/cohost/stop").json()["active"] is False
    # watch party needs sharing on in watch mode
    assert c.post("/api/play/watch/heard", json={"text": "hello"}).status_code == 409
    assert c.get("/api/cohost").json()["youtube_ready"] is False
    assert "SECRET" not in c.get("/api/cohost").text


def test_auto_clip_keeps_caption_and_can_be_deleted(tmp_path):
    store = ClipStore(tmp_path / "out", ffmpeg=False)
    cid = store.begin()
    store.add_part(cid, 0, b"\x1a\x45\xdf\xa3" + b"\0" * 100)
    out = store.finish(cid, auto=True, caption="Nami vs Minecraft 💀\x07\n\n#NAMI")
    assert out["auto"] is True and "_auto" in out["file"]
    listed = store.list()[0]
    assert listed["auto"] is True
    assert listed["caption"] == "Nami vs Minecraft 💀\n\n#NAMI"     # control characters dropped
    assert sorted(store.delete(out["file"])) == sorted([out["file"], out["file"].rsplit(".", 1)[0] + ".txt"])
    assert store.list() == []
    with pytest.raises(ClipError):
        store.delete("../secret.mp4")


def test_manual_clip_has_no_caption_file(tmp_path):
    store = ClipStore(tmp_path / "out", ffmpeg=False)
    cid = store.begin()
    store.add_part(cid, 0, b"\x1a\x45\xdf\xa3" + b"\0" * 100)
    out = store.finish(cid)
    assert out["auto"] is False and out["caption"] is None
    assert not list((tmp_path / "out").glob("*.txt"))
