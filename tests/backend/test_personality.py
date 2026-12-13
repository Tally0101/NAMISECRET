import hashlib
import json
import os
import shutil
import subprocess
import time
from pathlib import Path

import pytest

from nami.config import REPO_ROOT
from nami.personality import CoreCache, build_instructions, load_core, read_voice_config
from nami.personality.core import PERSONAL_FILES
from nami.personality.loader import PersonalityError, parse_personality

SHIPPED = REPO_ROOT / "nami_core"
SHARED_FILES = ("identity.md", "personality.md", "behavior.md", "dialogue_examples.json",
                "preferences.json", "character_state.json", "voice_config.json")


def test_requires_name_and_identity():
    with pytest.raises(PersonalityError):
        parse_personality("---\nversion: 1\n---\n## Identity\nx")
    with pytest.raises(PersonalityError):
        parse_personality("---\nname: X\n---\n## Style\nx")


def test_windows_line_endings():
    p = parse_personality("---\r\nname: X\r\n---\r\n## Identity\r\nhello\r\n")
    assert p.sections["Identity"] == "hello"


def test_core_loads_with_example_profile(core_dir: Path):
    core = load_core(core_dir)
    p = core.personality
    assert p.name == "Nami" and p.version == "2.2.0"
    for section in ("Identity", "Personality parameters", "Relationship dynamic", "Communication style",
                    "Voice conversation behavior", "Memory protocol", "Things to avoid",
                    "Conversational examples", "Your user", "Established shared memories"):
        assert section in p.sections, section
    assert "romantic roleplay dynamic with your user, Sam." in p.body
    assert "Humor: 95/100" in p.body and "Silent Hill" in p.body
    assert "{" not in p.body.replace("{}", "")  # every placeholder filled
    assert len(p.fingerprint) == 12


def test_core_without_personal_files(core_dir: Path):
    for name in PERSONAL_FILES:
        (core_dir / name).unlink(missing_ok=True)
    core = load_core(core_dir)
    assert not core.has_personal
    assert "your user, the user." in core.personality.body
    assert "Your user" not in core.personality.sections
    assert "Established shared memories" not in core.personality.sections


def test_boundaries_forbid_guilt_and_manipulation(core_dir: Path):
    rel = load_core(core_dir).personality.sections["Relationship dynamic"].lower()
    for word in ("jealousy", "guilt", "abandonment threats", "real-world relationships"):
        assert word in rel


def test_memories_are_recalled_not_invented(core_dir: Path):
    mem = load_core(core_dir).personality.sections["Established shared memories"]
    assert "Never invent memories" in mem


# Private names and details are checked by hash so the names themselves never appear in the repo.
_PRIVATE_NAME_HASHES = {'2732a22be6f27634fd4d2af843eac57e3b63c460d01456a511be6dc0c58a2221', '8c981f6306a145c823762db9bda42f78b36d6e0b10d51097922c8b0235aa1911', '9f2608067816e38c85edfb0c3985feff32def8b5dc17bb522ffc2e877e9b386b', '95bc2c6ce62f968619f10d59ab48ef7e7aff5e8f608263a0e3eb72b8abd9272e', 'c376fd2986b3920eaf8783174e7520050041f13a4aef400c6933e472bd0e0fc2', '9710f77ae88663ec4c2181934bb1d5553c0d89e0c1add39aa66df722b9128102'}


def _has_hashed_marker(text: str) -> bool:
    words = [w.strip(".,;:!?'\"()[]{}").lower().removesuffix("'s") for w in text.split()]
    grams = {" ".join(words[i:i + n]) for n in (1, 2, 3) for i in range(len(words) - n + 1)}
    return any(hashlib.sha256(g.encode()).hexdigest() in _PRIVATE_NAME_HASHES for g in grams)


def test_shared_core_files_hold_no_personal_details():
    """The tracked files must stay shareable: the user's details live only in
    the git-ignored personal files and are filled in at load time."""
    for name in SHARED_FILES + tuple(f"{n.removesuffix('.json')}.example.json" for n in PERSONAL_FILES):
        text = (SHIPPED / name).read_text(encoding="utf-8")
        assert not _has_hashed_marker(text), f"a private detail was found in {name}"


@pytest.mark.skipif(shutil.which("git") is None or not (REPO_ROOT / ".git").exists(), reason="needs git checkout")
def test_personal_files_are_git_ignored():
    for name in PERSONAL_FILES:
        r = subprocess.run(["git", "-c", "safe.directory=*", "check-ignore", "-q", f"nami_core/{name}"],
                           cwd=REPO_ROOT, check=False)
        assert r.returncode == 0, f"nami_core/{name} is not git-ignored"


def test_invalid_core_files_are_rejected(core_dir: Path):
    prefs = json.loads((core_dir / "preferences.json").read_text())
    prefs["personality_parameters"]["humor"] = 150
    (core_dir / "preferences.json").write_text(json.dumps(prefs))
    with pytest.raises(PersonalityError, match="preferences.json"):
        load_core(core_dir)


def test_unknown_placeholder_is_rejected(core_dir: Path):
    path = core_dir / "behavior.md"
    path.write_text(path.read_text() + "\n\n## Extra\nHi {mystery_field}\n")
    with pytest.raises(PersonalityError, match="mystery_field"):
        load_core(core_dir)


def test_core_cache_reloads_on_edit_and_keeps_last_good(core_dir: Path):
    cache = CoreCache(core_dir)
    assert "Sam" in cache.get().personality.body
    prof = json.loads((core_dir / "user_profile.json").read_text())
    prof["name"] = "Alex"
    path = core_dir / "user_profile.json"
    path.write_text(json.dumps(prof))
    os.utime(path, ns=(time.time_ns() + 10**9,) * 2)
    assert "your user, Alex." in cache.get().personality.body
    path.write_text("{ broken")
    os.utime(path, ns=(time.time_ns() + 2 * 10**9,) * 2)
    assert "your user, Alex." in cache.get().personality.body  # last good kept


def test_voice_config(core_dir: Path):
    vc = read_voice_config(core_dir)
    assert vc.voice and vc.turn_detection in ("semantic_vad", "server_vad")


def test_instructions_are_model_independent_and_include_mode(core_dir: Path):
    p = load_core(core_dir).personality
    voice = build_instructions(p, mode="voice", mood="hyped")
    text = build_instructions(p, mode="text", memories=["User's dog is called Pixel (user-provided)"])
    assert p.body in voice and p.body in text
    assert "live voice call" in voice and "hyped" in voice
    assert "JSON" in text and "Pixel" in text
