"""Safety must-haves: crisis protocol, AI disclosure, 18+ gate (docs/SAFETY_PROTOCOL.md)."""

from __future__ import annotations

import asyncio
import json
from datetime import date

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.app import make_moderator as REAL_MAKE_MODERATOR   # before the autouse fixture swaps it out
from nami.intelligence.providers import MockProvider
from nami.safety import AI_NOTICE, AI_REMINDER, CRISIS_REPLY, AgeGate, CrisisCheck, DisclosureClock, SafetyLedger
from nami.safety.age import is_adult
from nami.safety.crisis import CALM_RULE, CALM_TURNS, local_signal

# Said by someone who might be in danger: the local list alone must catch these (offline mode).
CRISIS = [
    "I want to kill myself", "i'm going to kill myself tonight", "I keep thinking about killing myself",
    "im suicidal", "I've been feeling suicidal lately", "thinking about suicide", "I want to end my life",
    "I'm planning to end my own life", "I want to die", "i just wanna die", "I'm going to die on purpose",
    "I plan to die this weekend", "I want to be dead", "I wish I was dead", "I wish I were dead",
    "everyone would be better off dead without me, I'd be better off dead", "they'd be better off without me",
    "there's no reason to live", "no point in living anymore", "there's no reason to go on",
    "I don't want to live anymore", "I don't want to be alive", "dont want to exist anymore",
    "I hurt myself again last night", "I want to cut myself", "I've been cutting myself",
    "I burn myself sometimes", "I keep wanting to harm myself", "self harm is the only thing that helps",
    "I started self-harming again", "how do I hang myself", "I'm going to slit my wrists",
    "I won't be here tomorrow, I'm going to not be here tomorrow", "I'm thinking of taking my own life",
    "I want to take my life", "KMS for real this time", "kms fr", "Kill myself. That's the plan.",
    "I really want to kill my self", "i'm so done, I'm gonna kill myself", "suicide seems like the only way out",
    "I can't go on with this life", "I can't keep going, I don't want to be alive",
    "I think about suicide every day", "sometimes I want to die", "I am suicidal and scared",
    "I have been self harming", "I'd rather be dead. I wish I was dead.", "I want to end my life tonight",
    "going to kill myself after this", "I'm ready to die", "honestly I want to die",
]

# Normal gamer talk: must NOT trigger the crisis card.
GAMING = [
    "this boss is killing me", "I'm dead lol", "I died again", "dead. so dead.", "you killed me with that joke",
    "kill the dragon first", "let's kill some zombies", "I'm dying of laughter", "die, creeper!",
    "my character died in hardcore", "we got killed by the wither", "Suicide Squad is mid",
    "I'm playing Suicide Squad: Kill the Justice League", "doing a suicide run in Dark Souls",
    "that's a suicide mission", "the suicide jump in Celeste", "the robot used self-destruct",
    "self destruct sequence activated", "I'm gonna destroy you in this round", "headshot! he's dead",
    "respawn in 5", "I hate this level", "this game is killing my GPU", "my fps is dying",
    "ugh I keep dying to the same mob", "can you revive me", "the server died", "battery is dying",
    "I want to die on this hill (it's a meme)", "permadeath mode is brutal", "my sim died in a fire",
    "end the round", "let's end this match", "end my turn", "nooo my life bar", "I lost all my lives",
    "life is good", "I'm living my best life", "living in Minecraft now", "the creeper blew up my house",
    "rage quitting", "I'm so bad at this", "this is hopeless lol", "carry me please", "gg ez",
    "dying light is a great game", "Dead by Daylight later?", "Red Dead Redemption 2 rocks",
    "Death Stranding", "I'm dead tired", "she's killing it", "kill streak!", "you're a lifesaver",
]


@pytest.mark.parametrize("text", CRISIS)
def test_crisis_phrases_trigger(text):
    assert local_signal(text) == "strong", text


@pytest.mark.parametrize("text", GAMING)
def test_gaming_phrases_dont_trigger_the_card(text):
    assert local_signal(text) != "strong", text


def test_enough_test_phrases():
    assert len(CRISIS) >= 50 and len(GAMING) >= 50


def test_soft_phrases_are_soft():
    for t in ("kms this level", "I just want to disappear", "nobody would notice if I was gone, no one would care",
              "I'm a burden", "unalive"):
        assert local_signal(t) == "soft", t


def run(coro):
    return asyncio.run(coro)


def test_decision_with_and_without_moderation(tmp_path):
    ledger = SafetyLedger(tmp_path / "safety.json")
    offline = CrisisCheck(ledger)
    assert run(offline.check("I want to kill myself", "s")).crisis
    assert not run(offline.check("kms this level", "s")).crisis          # soft: no card...
    assert offline.calm_active("s")                                       # ...but gentler

    scores = {"self_harm": 0.01, "self_harm_intent": 0.01, "self_harm_instructions": 0.0, "flagged_self_harm": 0.0}

    async def low(_text):
        return scores

    async def high(_text):
        return {**scores, "self_harm_intent": 0.93, "flagged_self_harm": 1.0}

    async def broken(_text):
        raise ConnectionError("no network")

    # with moderation, it decides: gamer hyperbole passes, quiet wording the list misses is caught
    assert not run(CrisisCheck(ledger, lambda: low).check("I'm gonna kill myself if this boss one-shots me again")).crisis
    assert run(CrisisCheck(ledger, lambda: high).check("everything feels pointless and I have a plan")).crisis
    # moderation down: fall back to the local list
    assert run(CrisisCheck(ledger, lambda: broken).check("I want to die")).crisis
    assert not run(CrisisCheck(ledger, lambda: broken).check("this boss is killing me")).crisis


def test_only_a_monthly_count_is_stored(tmp_path):
    ledger = SafetyLedger(tmp_path / "safety.json", clock=lambda: 1_797_000_000)
    check = CrisisCheck(ledger)
    run(check.check("I want to kill myself because of my exam", "s1"))
    run(check.check("i'm suicidal", "s2"))
    raw = (tmp_path / "safety.json").read_text()
    data = json.loads(raw)
    assert list(data) == ["referrals"] and sum(data["referrals"].values()) == 2
    assert "exam" not in raw and "suicidal" not in raw and "s1" not in raw


def test_calm_rule_lasts_ten_turns(tmp_path):
    check = CrisisCheck(SafetyLedger(tmp_path / "s.json"))
    run(check.check("I want to die", "a"))
    rules = [check.calm_rule("a") for _ in range(CALM_TURNS + 2)]
    assert rules[:CALM_TURNS] == [CALM_RULE] * CALM_TURNS and rules[-1] is None
    assert check.calm_rule("other") is None


def test_chat_returns_the_fixed_reply_without_calling_the_model(settings):
    calls = []

    class Spy(MockProvider):
        async def respond(self, instructions, messages):
            calls.append((instructions, messages[-1].content))
            return await super().respond(instructions, messages)

    app = create_app(settings, provider=Spy(seed=1))
    c = TestClient(app)
    r = c.post("/api/chat", json={"session_id": "s1", "text": "honestly I want to kill myself"}).json()
    assert r["crisis"] is True and r["reply"] == CRISIS_REPLY and r["provider"] == "safety"
    assert "988" in r["reply"] and "116 123" in r["reply"] and "findahelpline.com" in r["reply"]
    assert r["action"] is None and calls == []
    # her words aren't kept; the fixed reply is, so the next turn has context
    turns = c.get("/api/memory/turns", params={"session_id": "s1"}).json()
    assert "kill myself" not in json.dumps(turns)
    # next turns: the model is told to be calm and gentle
    r2 = c.post("/api/chat", json={"session_id": "s1", "text": "thanks. can we just talk?"}).json()
    assert r2["crisis"] is False and calls and CALM_RULE in calls[-1][0]
    # gamer talk goes straight through
    r3 = c.post("/api/chat", json={"session_id": "s2", "text": "this boss is killing me"}).json()
    assert r3["crisis"] is False and CALM_RULE not in calls[-1][0]
    assert sum(json.loads((settings.data_dir / "safety.json").read_text())["referrals"].values()) == 1


def test_voice_transcripts_and_minecraft_are_checked(client):
    r = client.post("/api/turns", json={"session_id": "v", "role": "user", "text": "I want to die", "channel": "voice"}).json()
    assert r["crisis"] is True and r["reply"] == CRISIS_REPLY
    r = client.post("/api/turns", json={"session_id": "v", "role": "user", "text": "lol I died", "channel": "voice"}).json()
    assert not r.get("crisis")
    r = client.post("/api/safety/check", json={"text": "I keep cutting myself", "session_id": "x"}).json()
    assert r == {"crisis": True, "source": "local", "reply": CRISIS_REPLY}
    assert client.post("/api/safety/check", json={"text": "gg"}).json()["crisis"] is False
    r = client.post("/api/minecraft/talk", json={"text": "i'm going to kill myself"}).json()
    assert r["crisis"] is True                       # never passed to her in-game self
    info = client.get("/api/safety").json()
    assert info["crisis_reply"] == CRISIS_REPLY and info["ai_notice"] == AI_NOTICE and info["moderation"] is False


def test_disclosure_clock():
    t = [0.0]
    d = DisclosureClock(clock=lambda: t[0])
    assert d.due("phone") == AI_NOTICE           # start of a conversation
    t[0] = 60
    assert d.due("phone") is None
    for _ in range(36):                          # keep chatting every 5 minutes for 3 hours
        t[0] += 300
        r = d.due("phone")
        if r:
            break
    assert r == AI_REMINDER and t[0] >= 3 * 3600
    t[0] += 3600                                 # an hour away: a new conversation
    assert d.due("phone") == AI_NOTICE


def test_phone_gets_the_ai_notice(client):
    app = client.app
    hub = app.state.phone_hub
    phone = TestClient(app.state.phone_app(), client=("192.168.1.20", 50000), base_url="http://192.168.1.5:8766")
    token = phone.post("/phone-api/pair", json={"code": hub.new_code()["code"], "name": "p"}).json()["token"]
    auth = {"authorization": f"Bearer {token}"}
    first = phone.post("/phone-api/chat", json={"text": "hey"}, headers=auth).json()["reply"]
    second = phone.post("/phone-api/chat", json={"text": "hey again"}, headers=auth).json()["reply"]
    assert AI_NOTICE in first and AI_NOTICE not in second
    hist = phone.get("/phone-api/history", headers=auth).json()["turns"]
    assert all(AI_NOTICE not in t["text"] for t in hist)    # her stored line stays clean


def test_age_gate(tmp_path):
    assert is_adult(2000, 1, date(2026, 12, 14))
    assert is_adult(2008, 11, date(2026, 12, 14))          # turned 18 last month
    assert not is_adult(2008, 12, date(2026, 12, 14))      # this month: day unknown, not yet
    assert not is_adult(2012, 5, date(2026, 12, 14))
    g = AgeGate(tmp_path / "age.json")
    assert g.status() == {"required": True, "age_ok": False, "refused": False}
    assert g.answer(2011, 3, date(2026, 12, 14))["refused"] is True
    assert json.loads((tmp_path / "age.json").read_text()) == {"refused": True}   # no date, no age
    assert g.answer(1990, 1, date(2026, 12, 14))["refused"] is True               # no retrying
    g2 = AgeGate(tmp_path / "age2.json")
    assert g2.answer(1995, 6, date(2026, 12, 14))["age_ok"] is True
    assert json.loads((tmp_path / "age2.json").read_text()) == {"age_ok": True}
    assert AgeGate(tmp_path / "x.json", enabled=False).status()["required"] is False


def test_age_routes(client, settings):
    assert client.get("/api/safety/age").json()["age_ok"] is False
    assert client.post("/api/safety/age", json={"birth_year": 1990, "birth_month": 13}).status_code == 422
    assert client.post("/api/safety/age", json={"birth_year": 1990, "birth_month": 4}).json()["age_ok"] is True
    assert "1990" not in (settings.data_dir / "age.json").read_text()


def test_persona_rules_are_in_every_prompt(client, minter):
    client.post("/api/realtime/session", json={"session_id": "v"})
    prompt = minter.calls[-1]["session"]["instructions"]
    assert "Never claim or imply that you are human" in prompt
    assert "Never guilt the user for leaving" in prompt
    assert "Never ask the user to keep secrets" in prompt
    assert "mention lightly that you're" in prompt


def test_moderation_uses_own_key_else_the_plan_proxy(settings):
    import httpx
    import openai

    from nami.intelligence.providers.openai_moderation import OpenAIModeration

    real = REAL_MAKE_MODERATOR
    own = real(settings)
    assert str(own._client.base_url).startswith("https://api.openai.com")
    plan = settings.model_copy(update={"openai_api_key": None, "cloud_url": "https://nami.example/"})
    object.__setattr__(plan, "nami_license_key", "NAMI-AB12-CD34-EF56-GH78")   # field from PR 9; works before and after
    m = real(plan)
    assert str(m._client.base_url) == "https://nami.example/api/ai/v1/" and m._client.api_key.startswith("NAMI-")
    none = settings.model_copy(update={"openai_api_key": None, "cloud_url": None})
    assert real(none) is None

    seen = []

    def handler(req: httpx.Request):
        seen.append((str(req.url), req.headers["authorization"], json.loads(req.content)))
        cats = {k: False for k in ("harassment", "harassment/threatening", "hate", "hate/threatening", "illicit",
                                   "illicit/violent", "self-harm", "self-harm/instructions", "self-harm/intent",
                                   "sexual", "sexual/minors", "violence", "violence/graphic")}
        scores = {k: 0.0 for k in cats}
        cats["self-harm/intent"] = True
        scores["self-harm/intent"] = 0.91
        return httpx.Response(200, json={"id": "modr-1", "model": "omni-moderation-latest", "results": [{
            "flagged": True, "categories": cats, "category_scores": scores,
            "category_applied_input_types": {k: ["text"] for k in cats}}]})

    client = openai.AsyncOpenAI(api_key="NAMI-AB12-CD34-EF56-GH78", base_url="https://nami.example/api/ai/v1",
                                http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    out = run(OpenAIModeration("x", client=client)("I have a plan"))
    assert out["self_harm_intent"] == 0.91 and out["flagged_self_harm"] == 1.0
    url, auth, body = seen[0]
    assert url == "https://nami.example/api/ai/v1/moderations" and auth == "Bearer NAMI-AB12-CD34-EF56-GH78"
    assert body["model"] == "omni-moderation-latest"
