import json

from test_companions import VRM0_AUTHOR_ONLY, glb

from nami.avatar_release import check, main, sha256_file, template


def vrm1(**meta) -> dict:
    base = {"name": "Nami", "authors": ["tally"], "avatarPermission": "onlySeparatelyLicensedPerson",
            "commercialUsage": "corporation", "allowRedistribution": False,
            "modification": "prohibited", "creditNotation": "required",
            "otherLicenseUrl": "https://nami.example/terms"}
    base.update(meta)
    return {"asset": {"version": "2.0"}, "extensions": {"VRMC_vrm": {"meta": base}}}


def write(tmp_path, gltf, parts=None):
    path = tmp_path / "nami-official.vrm"
    path.write_bytes(glb(gltf))
    if parts is not None:
        if parts.get("sha256") == "AUTO":
            parts["sha256"] = sha256_file(path)
        (tmp_path / "nami-official.parts.json").write_text(json.dumps(parts))
    return path


GOOD_PARTS = {"sha256": "AUTO", "author": "tally", "parts": [
    {"part": "hair", "source": "vroid-preset", "commercial_ok": True},
    {"part": "skirt texture", "source": "self-made", "commercial_ok": True},
    {"part": "hoodie", "source": "purchased", "url": "https://booth.pm/en/items/1", "commercial_ok": True},
]}


def test_good_model_ships(tmp_path):
    v = check(write(tmp_path, vrm1(), json.loads(json.dumps(GOOD_PARTS))))
    assert v.ok, v.problems
    assert any("bought item" in n for n in v.notes)


def test_current_personal_model_is_blocked(tmp_path):
    # what "ryoko 2" has today: only the author, personal non-profit
    v = check(write(tmp_path, vrm1(avatarPermission="onlyAuthor", commercialUsage="personalNonProfit"),
                    json.loads(json.dumps(GOOD_PARTS))))
    assert not v.ok
    assert any("only the author" in p for p in v.problems)
    assert any("non-profit" in p for p in v.problems)


def test_licensed_only_needs_url(tmp_path):
    v = check(write(tmp_path, vrm1(otherLicenseUrl=None), json.loads(json.dumps(GOOD_PARTS))))
    assert any("licence URL" in p for p in v.problems)


def test_vrm0_author_only_blocked(tmp_path):
    v = check(write(tmp_path, VRM0_AUTHOR_ONLY, json.loads(json.dumps(GOOD_PARTS))))
    assert not v.ok and any("VRM 0.x" in n for n in v.notes)


def test_parts_list_required_and_tied_to_export(tmp_path):
    path = write(tmp_path, vrm1())
    assert any("No parts list" in p for p in check(path).problems)
    parts = json.loads(json.dumps(GOOD_PARTS))
    parts["sha256"] = "0" * 64
    v = check(write(tmp_path, vrm1(), parts))
    assert any("different export" in p for p in v.problems)


def test_unconfirmed_or_unsourced_parts_block(tmp_path):
    parts = {"sha256": "AUTO", "parts": [
        {"part": "hair", "source": "vroid-preset", "commercial_ok": False},
        {"part": "coat", "source": "purchased", "commercial_ok": True},
        {"part": "eyes", "source": "found online", "commercial_ok": True},
    ]}
    v = check(write(tmp_path, vrm1(), parts))
    joined = " ".join(v.problems)
    assert "hair: not confirmed" in joined and "coat: a purchased part needs" in joined
    assert "eyes: source must be" in joined


def test_not_a_vrm(tmp_path):
    p = tmp_path / "nami-official.vrm"
    p.write_bytes(b"hello")
    assert not check(p).ok


def test_template_then_cli(tmp_path, capsys):
    path = write(tmp_path, vrm1())
    assert main(["--template", str(path)]) == 0
    t = json.loads((tmp_path / "nami-official.parts.json").read_text())
    assert t["sha256"] == sha256_file(path) and t["author"] == "tally"
    assert all(p["commercial_ok"] is False for p in t["parts"])  # never pre-approved
    assert main([str(path)]) == 1  # template answers aren't confirmed yet
    for p in t["parts"]:
        p["commercial_ok"] = True
    (tmp_path / "nami-official.parts.json").write_text(json.dumps(t))
    assert main([str(path)]) == 0
    assert "can ship" in capsys.readouterr().out
    assert main(["--template", str(path)]) == 1  # never overwrites answers
    assert template(path)["model"] == "nami-official.vrm"
