"""Room codes, friend invites (idea 6) and the weekly "Our week" recap (idea 7)."""

from __future__ import annotations

import datetime as dt
import shutil
import subprocess
from pathlib import Path

import httpx
import pytest

from nami.play.recap import (
    MAX_SECONDS,
    MIN_SECONDS,
    RecapStore,
    Renderer,
    WeekData,
    diary_line,
    pick_clips,
    script,
)
from nami.rooms import (
    KIND_CODES,
    REWARDS,
    CloudClient,
    CloudUnavailable,
    RewardStore,
    RoomCodeError,
    decode_room,
    encode_room,
    is_short,
)
from nami.scene import DecorKind

ITEMS = [{"id": "a", "kind": "beanbag", "x": 1.25, "z": -0.5, "rot": 1.5708},
         {"id": "b", "kind": "friend_poster", "x": -2.0, "z": 2.0, "rot": 0.0},
         {"id": "c", "kind": "rug", "x": 0.0, "z": 0.0, "rot": -1.0}]


# ---- room codes ---------------------------------------------------------------------------

def test_code_round_trips_within_5cm_and_tolerates_messy_pasting():
    code = encode_room("neon", ITEMS)
    assert code.startswith("NAMI-") and not is_short(code)
    out = decode_room(code.lower().replace("-", " "))
    assert out["room"] == "neon" and not out["missing"]
    for want, got in zip(ITEMS, out["items"], strict=True):
        assert got["kind"] == want["kind"]
        assert abs(got["x"] - want["x"]) <= 0.025 and abs(got["z"] - want["z"]) <= 0.025
        assert abs((got["rot"] - want["rot"]) % 6.2832) < 0.03 or abs((got["rot"] - want["rot"]) % 6.2832 - 6.2832) < 0.03


def test_typos_and_cut_off_codes_are_caught():
    code = encode_room("beach", ITEMS)
    swapped = code[:-3] + ("1" if code[-3] != "1" else "2") + code[-2:]
    for bad in (swapped, code[:-5], "NAMI-!!!!", "hello"):
        with pytest.raises(RoomCodeError):
            decode_room(bad)


def test_items_you_lack_come_back_as_get_this_look():
    out = decode_room(encode_room("neon", ITEMS), owned=lambda k: k != "friend_poster")
    assert [m["kind"] for m in out["missing"]] == ["friend_poster"]
    assert out["missing"][0]["how"] == "invite"
    # a kind number from a newer NAMI: shown as a placeholder, not an error
    from nami import rooms
    rooms.KIND_CODES.append("space_couch")
    try:
        future = encode_room("neon", [{"id": "z", "kind": "space_couch", "x": 0, "z": 0, "rot": 0}])
    finally:
        rooms.KIND_CODES.pop()
    out = decode_room(future)
    assert out["items"] == [] and out["missing"][0]["how"] == "update"


def test_kind_numbers_cover_every_decor_kind_and_never_move():
    assert set(KIND_CODES[1:]) == {d.value for d in DecorKind}
    # these numbers are inside codes people have shared: only ever append
    assert KIND_CODES[:4] == ["", "beanbag", "cushion", "plant"] and KIND_CODES[13] == "friend_poster"


def test_room_routes(client):
    assert client.put("/api/decor/neon", json={"items": ITEMS[:1]}).status_code == 200
    code = client.get("/api/rooms/code/neon").json()["code"]
    r = client.post("/api/rooms/visit", json={"code": code})
    visit = r.json()
    assert visit["room"] == "neon" and visit["items"][0]["kind"] == "beanbag"
    # visiting saves nothing
    assert client.get("/api/decor").json()["rooms"]["neon"][0]["id"] == "a"
    assert client.post("/api/rooms/visit", json={"code": "NAMI-ZZZZ-ZZZZ-ZZ"}).status_code == 400
    # short codes and invites wait for the website
    r = client.post("/api/rooms/short", json={"room": "neon"})
    assert r.status_code == 503 and "website" in r.json()["detail"]["message"]
    assert client.post("/api/rooms/visit", json={"code": "NAMI-7KQ2XM"}).status_code == 503
    assert client.post("/api/invites").status_code == 503
    status = client.get("/api/invites").json()
    assert status["online"] is False and status["earned"] == []


# ---- invites -------------------------------------------------------------------------------

def test_rewards_are_cosmetic_ids_only(tmp_path: Path):
    store = RewardStore(tmp_path / "rewards.json")
    assert not store.owns("friend_poster") and store.owns("beanbag")
    assert store.add(["friend_poster", "affection+100", "coins"]) == ["friend_poster"]
    assert store.owns("friend_poster")
    assert set(REWARDS) <= {d.value for d in DecorKind}       # every reward is a room item


def test_cloud_client_against_a_fake_website():
    calls = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append((req.method, req.url.path, req.headers.get("authorization")))
        if req.url.path == "/api/rooms":
            return httpx.Response(200, json={"short": "7KQ2XM"})
        if req.url.path == "/api/rooms/7KQ2XM":
            return httpx.Response(200, json={"code": "NAMI-LONG"})
        if req.url.path == "/api/invites/redeem":
            return httpx.Response(200, json={"rewards": ["friend_poster", "mood_boost"]})
        return httpx.Response(404)

    c = CloudClient("https://nami.test", "NAMI-AAAA-BBBB-CCCC-DDDD", httpx.Client(transport=httpx.MockTransport(handler)))
    assert c.shorten("NAMI-LONG") == "NAMI-7KQ2XM"
    assert c.expand("nami-7kq2xm") == "NAMI-LONG"
    assert c.redeem_invite("friend-abc") == ["friend_poster"]
    assert calls[0][2] == "Bearer NAMI-AAAA-BBBB-CCCC-DDDD"
    with pytest.raises(RoomCodeError):
        c.expand("NAMI-000000")
    with pytest.raises(CloudUnavailable):
        CloudClient(None).shorten("x")
    with pytest.raises(CloudUnavailable):
        CloudClient("https://nami.example").create_invite()


# ---- weekly recap ---------------------------------------------------------------------------

NOW = dt.datetime(2026, 12, 16, 12).timestamp()          # a Wednesday


def _store(tmp_path, values, clips=(), diary=(), unlocked=None):
    return RecapStore(tmp_path / "db.sqlite3", lambda: dict(values), lambda: unlocked or {},
                      lambda: {"first_win": "First win"}, lambda: list(clips), lambda: list(diary), clock=lambda: NOW)


def test_weekly_stats_are_differences_from_the_start_of_the_week(tmp_path: Path):
    values = {"games_finished": 3, "wins": 1}
    st = _store(tmp_path, values)
    st.touch()
    values.update(games_finished=7, wins=2)
    d = st.gather("this")
    assert d.week == "2026-12-14" and d.stats == {"games_finished": 4, "wins": 1}
    assert st.gather("last").stats is None                # no snapshot for last week: stats left out


def test_offer_is_gentle(tmp_path: Path):
    last_week = dt.datetime(2026, 12, 10, 20).timestamp()
    clips = [{"file": "NAMI_a.mp4", "at": last_week, "auto": False}]
    st = _store(tmp_path, {}, clips=clips)
    offer = st.offer()
    assert offer and offer["week"] == "2026-12-07" and offer["clips"] == 1
    st.dismiss(offer["week"])
    assert st.offer() is None                              # "not now" means not again for that week
    assert _store(tmp_path / "x", {}).offer() is None     # nothing happened: no offer, no nagging


def test_clip_choice_prefers_saved_clips_and_skips_recaps():
    clips = [{"file": "NAMI_1_auto.mp4", "at": 5, "auto": True}, {"file": "NAMI_2.mp4", "at": 3, "auto": False},
             {"file": "NAMI_recap_x.mp4", "at": 6, "auto": False}, {"file": "NAMI_3.webm", "at": 4, "auto": False},
             {"file": "NAMI_old.mp4", "at": -1, "auto": False}]
    assert [c["file"] for c in pick_clips(clips, 0, 10)] == ["NAMI_2.mp4", "NAMI_1_auto.mp4"]


def test_diary_line_skips_the_greeting_and_emoji():
    line = diary_line([{"day": "2026-12-12", "text": "Dear diary, Saturday! We beat the rally boss and I did a spin ✨. Yay"}])
    assert line == "We beat the rally boss and I did a spin ."


BANNED = ("miss", "streak", "lonely", "abandon", "didn't play", "where were you", "come back", "sad")


@pytest.mark.parametrize("busy", [True, False])
def test_script_length_and_no_guilt(busy: bool):
    clips = [{"file": f"NAMI_{i}.mp4", "at": i, "auto": i == 2, "caption": "lava again"} for i in range(3)] if busy else []
    d = WeekData("2026-12-07", "Dec 7 to Dec 13", clips, {"games_finished": 5, "wins": 2} if busy else {},
                 ["First win"] if busy else [], "We beat the boss." if busy else None, 3 if busy else 0)
    segs = script(d)
    total = sum(s.seconds for s in segs)
    assert MIN_SECONDS - 0.01 <= total <= MAX_SECONDS + 0.01
    words = " ".join(s.say + " ".join(s.lines) for s in segs).lower()
    assert not any(b in words for b in BANNED)
    if not busy:
        assert any(s.title == "A quiet week" for s in segs)


def test_recap_routes(client):
    r = client.get("/api/recap")
    assert r.status_code == 200 and "this_week" in r.json()
    segs = client.get("/api/recap/preview?week=this").json()["segments"]
    assert segs[0]["title"] == "Our week" and segs[-1]["kind"] == "card"
    assert client.post("/api/recap/dismiss", json={"week": "nope"}).status_code == 422


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_render_makes_a_vertical_video(tmp_path: Path):
    clip = tmp_path / "NAMI_2026-12-10_20-00-00.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=540x960:rate=30",
                    "-t", "12", "-pix_fmt", "yuv420p", str(clip)], check=True)
    d = WeekData("2026-12-07", "Dec 7 to Dec 13", [{"file": clip.name, "at": 0, "auto": False}],
                 {"games_finished": 2}, [], None, 1)
    out = tmp_path / "NAMI_recap.mp4"
    seconds = Renderer(shutil.which("ffmpeg"), tmp_path, synth=None).render(script(d), out)
    assert MIN_SECONDS - 0.5 <= seconds <= MAX_SECONDS
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", str(out)],
                           capture_output=True, text=True, check=False).stdout
    assert "540,960" in probe
