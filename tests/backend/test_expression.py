from nami.config import REPO_ROOT
from nami.expression import (
    DIMENSIONS,
    CharacterState,
    Emotion,
    ExpressionEvent,
    Gesture,
    StateConfig,
    classify_text,
    validate_expression,
)
from nami.intelligence.providers.parsing import parse_structured_reply

CFG = StateConfig.load(REPO_ROOT / "nami_core" / "character_state.json")


def test_validate_rejects_unknown_values():
    e = validate_expression({"emotion": "rm -rf /", "gesture": "<script>", "intensity": 7})
    assert e.emotion == Emotion.neutral and e.gesture == Gesture.none
    e = validate_expression({"emotion": "happy", "intensity": 7, "gesture": "nod", "x": 1})
    assert e.emotion == Emotion.happy and e.intensity == 1.0 and e.gesture == Gesture.nod
    assert validate_expression("not a dict").emotion == Emotion.neutral


def test_classifier():
    assert classify_text("hahaha no way").emotion == Emotion.laughing
    assert classify_text("wait what do you mean").emotion in (Emotion.surprised, Emotion.confused)
    assert classify_text("what game are you playing?").emotion == Emotion.curious
    assert classify_text("").emotion == Emotion.neutral


def test_structured_reply_parsing_and_fallback():
    text, e = parse_structured_reply(
        '{"reply":"lol yes","emotion":"laughing","intensity":0.9,"gesture":"laugh"}')
    assert text == "lol yes" and e.emotion == Emotion.laughing and e.source == "model"
    text, e = parse_structured_reply("plain words, nice")
    assert text == "plain words, nice" and e.source == "heuristic"


def test_state_changes_are_gradual_and_bounded():
    s = CharacterState(CFG)
    before = s.snapshot()
    for _ in range(100):
        deltas = s.apply(ExpressionEvent(emotion=Emotion.frustrated, intensity=1.0), now=1000.0)
        assert all(abs(d) <= CFG.max_step + 1e-9 for d in deltas.values())
    assert s.values["frustration"] <= CFG.caps["frustration"] + 1e-9
    assert set(s.snapshot()) == set(DIMENSIONS)
    assert all(0.0 <= v <= 1.0 for v in s.values.values())
    assert s.values["frustration"] > before["frustration"]


def test_state_returns_to_baseline_no_absence_penalty():
    s = CharacterState(CFG, updated_at=0.0)
    for _ in range(10):
        s.apply(ExpressionEvent(emotion=Emotion.sad, intensity=1.0), now=0.0)
    s.decay(now=60 * 60 * 24 * 30)  # a month away
    for k in DIMENSIONS:
        assert abs(s.values[k] - CFG.baseline[k]) < 1e-3


def test_state_persistence(tmp_path):
    path = tmp_path / "state.json"
    s = CharacterState(CFG)
    s.apply(ExpressionEvent(emotion=Emotion.excited, intensity=1.0))
    s.save(path)
    s2 = CharacterState.load(CFG, path)
    assert s2.snapshot() == s.snapshot()
    path.write_text("{corrupt")
    assert CharacterState.load(CFG, path).snapshot() == CharacterState(CFG).snapshot()


def test_frontend_mirrors_backend_enums():
    """frontend/src/lib/types.ts must list exactly the backend's emotions and gestures."""
    import re

    from nami.config import REPO_ROOT
    from nami.expression.events import Emotion, Gesture

    ts = (REPO_ROOT / "frontend" / "src" / "lib" / "types.ts").read_text(encoding="utf-8")

    def arr(name: str) -> list[str]:
        body = re.search(rf"export const {name} = \[(.*?)\] as const", ts, re.DOTALL).group(1)
        return re.findall(r'"([a-z_]+)"', body)

    assert arr("EMOTIONS") == [e.value for e in Emotion]
    assert arr("GESTURES") == [g.value for g in Gesture]


def test_reply_schema_matches_enums():
    from nami.expression.events import Emotion, Gesture
    from nami.intelligence.providers.base import REPLY_SCHEMA

    props = REPLY_SCHEMA["properties"]
    assert set(props["emotion"]["enum"]) == {e.value for e in Emotion}
    assert set(props["gesture"]["enum"]) == {g.value for g in Gesture}


def test_new_gesture_rules():
    from nami.expression.events import classify_text

    assert classify_text("bruh. you did not just do that").gesture.value == "facepalm"
    assert classify_text("LET'S GOOO we won").gesture.value == "cheer"
    assert classify_text("oops my bad").gesture.value == "sheepish"
    assert classify_text("hmm let me think").gesture.value == "think"
    assert classify_text("told you, skill issue").emotion.value == "smug"
