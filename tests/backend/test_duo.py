"""Duo mode: two companions taking turns."""

import re
import sqlite3

from fastapi.testclient import TestClient

from nami.app import create_app
from nami.duo import MAX_ON_STAGE, Speaker, duo_history, who_first
from nami.expression.events import Emotion, ExpressionEvent, Gesture
from nami.intelligence.providers.base import ChatResult, Usage
from nami.memory.store import ConversationStore, Turn

NAMI, KIRI = Speaker("nami", "Nami"), Speaker("kiri00001", "Kiri")


class NameProvider:
    """Answers as whoever the prompt says it is, and remembers every prompt."""
    name, model = "fake", "fake-1"

    def __init__(self):
        self.calls = []

    async def respond(self, instructions, messages):
        self.calls.append((instructions, messages))
        who = re.search(r"Your name is (\w+)", instructions)
        me = who.group(1) if who else "Nami"
        return ChatResult(text=f"{me} here", provider=self.name, model=self.model, usage=Usage(),
                          expression=ExpressionEvent(emotion=Emotion.happy, gesture=Gesture.wave,
                                                     intensity=0.5, source="model"))


def turn(role, text, speaker=None, i=0):
    return Turn(i, "s", float(i), role, text, "text", None, None, None, None, speaker)


def test_who_first():
    assert who_first("hey both of you", NAMI, KIRI) == "lead"
    assert who_first("kiri, what do you think?", NAMI, KIRI) == "partner"
    assert who_first("Nami and Kiri", NAMI, KIRI) == "lead"
    assert who_first("kirigami is fun", NAMI, KIRI) == "lead"      # whole words only


def test_history_from_each_side():
    turns = [turn("user", "hi", i=1), turn("assistant", "hey!", "nami", 2), turn("assistant", "yo", "kiri00001", 3),
             turn("user", "what's up", i=4), turn("assistant", "old line", None, 5)]
    names = {"nami": "Nami", "kiri00001": "Kiri"}
    h = duo_history(turns, KIRI, names, default_speaker="nami", user_name="Tally")
    assert [m.role for m in h] == ["user", "assistant", "user"]
    assert h[0].content == "Tally: hi\nNami: hey!" and h[1].content == "yo"
    assert h[2].content.endswith("Nami: old line")                # unlabelled old lines belong to the lead
    h2 = duo_history(turns, NAMI, names, default_speaker="nami", user_name="Tally")
    assert [m.role for m in h2] == ["user", "assistant", "user", "assistant"]


def test_old_log_gets_speaker_column(tmp_path):
    db = tmp_path / "old.sqlite3"
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE turns (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, created_at REAL NOT NULL,"
                " role TEXT NOT NULL, text TEXT NOT NULL, channel TEXT NOT NULL, provider TEXT, model TEXT,"
                " personality_version TEXT, expression TEXT)")
    con.execute("INSERT INTO turns (session_id, created_at, role, text, channel) VALUES ('s', 1, 'user', 'old', 'text')")
    con.commit()
    con.close()
    s = ConversationStore(db)
    s.add(session_id="s", role="assistant", text="new", channel="text", speaker="nami")
    assert [(t.text, t.speaker) for t in s.recent("s")] == [("old", None), ("new", "nami")]


def make_kiri(c):
    r = c.post("/api/companions", json={"name": "Kiri", "pronouns": "she/her", "tagline": "sleepy witch",
                                        "relationship": "gaming_buddy", "voice": "browser", "realtime_voice": "coral"})
    assert r.status_code == 200, r.text
    return r.json()["companion"]["id"]


def test_duo_takes_turns(settings):
    p = NameProvider()
    c = TestClient(create_app(settings, provider=p))
    kid = make_kiri(c)
    assert c.get("/api/duo").json()["on"] is False
    assert c.post("/api/duo", json={"partner": "nami"}).status_code == 400   # Nami is already the active one
    assert c.post("/api/duo", json={"partner": "nobody0001"}).status_code == 404
    d = c.post("/api/duo", json={"partner": kid}).json()
    assert d["on"] and d["partner"]["name"] == "Kiri" and d["lead"]["builtin"] and d["max_on_stage"] == MAX_ON_STAGE == 2

    r = c.post("/api/chat", json={"session_id": "s1", "text": "hey you two"}).json()
    assert r["duo"]["order"] == ["lead", "partner"]
    assert r["duo"]["lead"]["reply"] == "Nami here" and r["duo"]["partner"]["reply"] == "Kiri here"
    assert r["reply"] == "Nami here"                                     # old clients still get the lead's line
    lead_prompt, partner_prompt = p.calls[0][0], p.calls[1][0]
    assert "Duo mode: Kiri" in lead_prompt and "Duo mode: Nami" in partner_prompt
    assert "Nami has just answered" in partner_prompt
    assert p.calls[1][1][-1].content.endswith("Nami: Nami here")          # Kiri hears what Nami said

    r = c.post("/api/chat", json={"session_id": "s1", "text": "Kiri what's your favourite game?"}).json()
    assert r["duo"]["order"] == ["partner", "lead"]

    # duo off again: Nami's history doesn't claim Kiri's lines as her own
    c.post("/api/duo", json={"partner": None})
    p.calls.clear()
    r = c.post("/api/chat", json={"session_id": "s1", "text": "just you now"}).json()
    assert "duo" not in r
    hist = p.calls[0][1]
    assert any("Kiri: Kiri here" in m.content and m.role == "user" for m in hist)
    assert all("Kiri here" not in m.content for m in hist if m.role == "assistant")


def test_partner_never_moves_and_phone_stays_solo(settings):
    p = NameProvider()
    c = TestClient(create_app(settings, provider=p))
    kid = make_kiri(c)
    c.post("/api/duo", json={"partner": kid})
    r = c.post("/api/chat", json={"session_id": "s2", "text": "hi"}).json()
    assert r["duo"]["partner"]["action"] is None
    # deleting the partner turns duo off by itself
    assert c.delete(f"/api/companions/{kid}").status_code == 200
    assert c.get("/api/duo").json()["on"] is False
    assert "duo" not in c.post("/api/chat", json={"session_id": "s2", "text": "hi"}).json()
