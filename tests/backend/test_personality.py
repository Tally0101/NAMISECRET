import pytest

from nami.config import REPO_ROOT
from nami.personality import build_instructions, load_personality
from nami.personality.loader import PersonalityError, parse_personality


def test_shipped_personality_loads():
    p = load_personality(REPO_ROOT / "config" / "nami_personality.md")
    assert p.name == "Nami"
    assert p.version
    for section in ("Identity", "Voice and style", "Interests", "Relationship and boundaries"):
        assert section in p.sections
    assert len(p.fingerprint) == 12


def test_requires_name_and_identity():
    with pytest.raises(PersonalityError):
        parse_personality("---\nversion: 1\n---\n## Identity\nx")
    with pytest.raises(PersonalityError):
        parse_personality("---\nname: X\n---\n## Style\nx")


def test_windows_line_endings():
    p = parse_personality("---\r\nname: X\r\n---\r\n## Identity\r\nhello\r\n")
    assert p.sections["Identity"] == "hello"


def test_instructions_are_model_independent_and_include_mode():
    p = load_personality(REPO_ROOT / "config" / "nami_personality.md")
    voice = build_instructions(p, mode="voice", mood="hyped")
    text = build_instructions(p, mode="text", memories=["User's name is Sam (user-provided)"])
    assert p.body in voice and p.body in text
    assert "live voice call" in voice and "hyped" in voice
    assert "JSON" in text and "Sam" in text


def test_personality_forbids_guilt_mechanics():
    p = load_personality(REPO_ROOT / "config" / "nami_personality.md")
    rules = p.sections["Relationship and boundaries"].lower()
    assert "guilt" in rules and "threaten to leave" in rules
