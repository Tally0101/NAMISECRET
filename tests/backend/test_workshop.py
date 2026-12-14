"""Creator Workshop: .namipack export/import, file safety checks and VRM licence checks."""

from __future__ import annotations

import hashlib
import io
import json
import struct
import zipfile

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers import MockProvider
from nami.workshop import PackError, check_path, inspect, read_pack


def glb(gltf: dict, tail: bytes = b"\0" * 64) -> bytes:
    js = json.dumps(gltf).encode()
    js += b" " * (-len(js) % 4)
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(tail), 0x004E4942) + tail
    return b"glTF" + struct.pack("<II", 2, 12 + len(body)) + body


SHAREABLE = glb({"asset": {"version": "2.0"}, "extensions": {"VRMC_vrm": {"meta": {
    "name": "Hoodie", "authors": ["maker"], "avatarPermission": "everyone", "commercialUsage": "personalProfit",
    "allowRedistribution": True, "modification": "allowModification", "creditNotation": "required",
    "licenseUrl": "https://vrm.dev/licenses/1.0/"}}}})
PERSONAL = glb({"asset": {"version": "2.0"}, "extensions": {"VRM": {"meta": {
    "title": "Mine", "author": "me", "allowedUserName": "OnlyAuthor", "commercialUssageName": "Disallow",
    "licenseName": "Redistribution_Prohibited"}}}})
VRMA = glb({"asset": {"version": "2.0"}, "extensionsUsed": ["VRMC_vrm_animation"],
            "extensions": {"VRMC_vrm_animation": {"specVersion": "1.0"}}})
FBX = b"Kaydara FBX Binary  \x00" + b"\0" * 40
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 20


def pack(items, files, *, manifest_extra=None, hashes=None, extra_entries=()) -> bytes:
    m = {"nami_pack": 1, "title": "Cosy pack", "creator": "Maker", "licence": {"id": "CC-BY-4.0"},
         "made_by_creator": True, "items": items,
         "files": hashes if hashes is not None else {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}}
    m.update(manifest_extra or {})
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("manifest.json", json.dumps(m))
        for k, v in files.items():
            zf.writestr(k, v)
        for info, data in extra_entries:
            zf.writestr(info, data)
    return buf.getvalue()


@pytest.fixture
def ws_settings(settings, tmp_path):
    for d in ("avatars", "animations", "rooms"):
        (tmp_path / d).mkdir()
    return settings.model_copy(update={"avatars_dir": tmp_path / "avatars", "animations_dir": tmp_path / "animations",
                                       "rooms_dir": tmp_path / "rooms"})


def client(s):
    return TestClient(create_app(s, provider=MockProvider(seed=1)))


def test_paths_must_stay_inside_the_pack():
    assert check_path("outfits/a.vrm") == "outfits/a.vrm"
    for bad in ("../evil.vrm", "/etc/x.png", "C:/x.png", "a\\b.png", "a/./b.png", "run.exe", "page.html",
                "script.js", "a/b/c/d.png", ""):
        with pytest.raises(PackError):
            check_path(bad)


def test_unsafe_packs_are_refused():
    item = [{"type": "outfit", "name": "Hoodie", "file": "outfits/hoodie.vrm"}]
    good = {"outfits/hoodie.vrm": SHAREABLE}
    assert read_pack(pack(item, good))[0].title == "Cosy pack"
    cases = {
        "not a zip": b"hello",
        "no manifest": (lambda: (b := io.BytesIO(), zipfile.ZipFile(b, "w").close(), b.getvalue())[2])(),
        "checksum": pack(item, good, hashes={"outfits/hoodie.vrm": "0" * 64}),
        "stray file": pack(item, {**good, "extra.png": PNG}),
        "fake vrm": pack(item, {"outfits/hoodie.vrm": b"MZ\x90\x00 this is an exe"}),
        "not made by creator": pack(item, good, manifest_extra={"made_by_creator": False}),
        "unknown licence": pack(item, good, manifest_extra={"licence": {"id": "all-rights-mine"}}),
        "executable": pack(item, {**good}, extra_entries=[("tools/run.exe", b"MZ")]),
    }
    link = zipfile.ZipInfo("outfits/link.png")
    link.external_attr = (0o120777) << 16
    cases["symlink"] = pack(item, good, extra_entries=[(link, "/etc/passwd")])
    for why, blob in cases.items():
        with pytest.raises(PackError):
            read_pack(blob)
            print("not refused:", why)


def test_zip_bomb_is_refused():
    big = b"\0" * 5_000_000
    items = [{"type": "room_model", "name": "Cave", "file": "rooms/cave/room.fbx", "textures": ["rooms/cave/t.png"]}]
    blob = pack(items, {"rooms/cave/room.fbx": FBX, "rooms/cave/t.png": PNG + big})
    blob = blob  # stored uncompressed by default: fine
    buf = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(blob)) as src, zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as dst:
        for i in src.infolist():
            dst.writestr(i.filename, src.read(i.filename))
    with pytest.raises(PackError, match="zip bomb"):
        read_pack(buf.getvalue())


def test_personal_models_and_web_links_are_blocked_per_item():
    linked = glb({"asset": {"version": "2.0"}, "buffers": [{"uri": "https://example.com/x.bin"}],
                  "extensions": {"VRMC_vrm": {"meta": {"avatarPermission": "everyone", "allowRedistribution": True}}}})
    items = [{"type": "outfit", "name": "Mine", "file": "outfits/mine.vrm"},
             {"type": "outfit", "name": "Linked", "file": "outfits/linked.vrm"},
             {"type": "move", "name": "dance", "file": "moves/dance.vrma"},
             {"type": "move", "name": "wave", "file": "moves/wave.vrma"},
             {"type": "companion", "name": "Real", "profile": {"name": "Real", "based_on_real_person": True,
                                                               "real_person_consent": True}}]
    report = inspect(pack(items, {"outfits/mine.vrm": PERSONAL, "outfits/linked.vrm": linked,
                                  "moves/dance.vrma": VRMA, "moves/wave.vrma": SHAREABLE}))
    ok = [i["ok"] for i in report["items"]]
    assert ok == [False, False, True, False, False]
    assert "can't be shared" in report["items"][0]["problems"][0]
    assert "web links" in report["items"][1]["problems"][0]
    assert "VRM Animation" in report["items"][3]["problems"][0]
    assert "real people" in report["items"][4]["problems"][0]


def test_export_then_import_round_trip(ws_settings, tmp_path):
    s = ws_settings
    (s.avatars_dir / "outfits").mkdir()
    (s.avatars_dir / "outfits" / "hoodie.vrm").write_bytes(SHAREABLE)
    (s.avatars_dir / "outfits" / "personal.vrm").write_bytes(PERSONAL)
    (s.animations_dir / "dance.vrma").write_bytes(VRMA)
    (s.rooms_dir / "cave").mkdir()
    (s.rooms_dir / "cave" / "room.fbx").write_bytes(FBX)
    (s.rooms_dir / "cave" / "rock.png").write_bytes(PNG)
    c = client(s)
    c.put("/api/decor/neon", json={"items": [{"id": "a1", "kind": "plant", "x": 1, "z": 1, "rot": 0}]})
    comp = c.post("/api/companions", json={"name": "Kiko", "tagline": "loves racing games"}).json()["companion"]

    share = c.get("/api/workshop").json()["shareable"]
    assert {o["ref"]: o["ok"] for o in share["outfit"]} == {"hoodie.vrm": True, "personal.vrm": False}

    base = {"title": "Kiko's cave", "creator": "Maker", "licence": {"id": "CC-BY-4.0"}}
    items = [{"type": "outfit", "ref": "hoodie.vrm"}, {"type": "move", "ref": "dance"},
             {"type": "room_layout", "ref": "neon"}, {"type": "room_model", "ref": "cave"},
             {"type": "companion", "ref": comp["id"]}]
    assert c.post("/api/workshop/export", json={**base, "items": items}).status_code == 400   # not ticked
    r = c.post("/api/workshop/export", json={**base, "items": [{"type": "outfit", "ref": "personal.vrm"}],
                                             "made_by_me": True})
    assert r.status_code == 400 and "can't be shared" in r.json()["detail"]["message"]
    r = c.post("/api/workshop/export", json={**base, "items": items, "made_by_me": True})
    assert r.status_code == 200 and "kiko-s-cave.namipack" in r.headers["content-disposition"]
    blob = r.content

    # a friend's fresh NAMI
    friend = s.model_copy(update={k: tmp_path / "friend" / k for k in ("data_dir", "avatars_dir", "animations_dir", "rooms_dir")})
    for d in ("avatars_dir", "animations_dir", "rooms_dir"):
        getattr(friend, d).mkdir(parents=True)
    f = client(friend)
    rep = f.post("/api/workshop/inspect", content=blob).json()
    assert rep["title"] == "Kiko's cave" and all(i["ok"] for i in rep["items"])
    assert not (friend.avatars_dir / "outfits").exists()          # inspecting installs nothing
    done = f.post("/api/workshop/install", json={"token": rep["token"], "items": [0, 1, 2, 3, 4]}).json()
    assert len(done["installed"]) == 5 and not done["skipped"] and "Maker" in done["credit"]
    assert (friend.avatars_dir / "outfits" / "hoodie.vrm").read_bytes() == SHAREABLE
    assert (friend.animations_dir / "dance.vrma").is_file()
    assert (friend.rooms_dir / "cave" / "room.fbx").is_file() and (friend.rooms_dir / "cave" / "rock.png").is_file()
    assert f.get("/api/decor").json()["rooms"]["neon"][0]["kind"] == "plant"
    assert [x["name"] for x in f.get("/api/companions").json()["companions"]] == ["Kiko"]
    assert f.post("/api/workshop/install", json={"token": rep["token"], "items": [0]}).status_code == 400  # used up

    # installing the same pack again: moves/layouts need 'replace', outfits get a new name
    rep2 = f.post("/api/workshop/inspect", content=blob).json()
    again = f.post("/api/workshop/install", json={"token": rep2["token"], "items": [0, 1, 2]}).json()
    assert [i["index"] for i in again["installed"]] == [0] and again["installed"][0]["file"] == "hoodie-2.vrm"
    assert {s["index"] for s in again["skipped"]} == {1, 2}

    # uninstall removes exactly what the first pack added
    pid = f.get("/api/workshop").json()["installed"][0]["id"]
    assert f.delete(f"/api/workshop/installed/{pid}").status_code == 200
    assert not (friend.animations_dir / "dance.vrma").exists() and not (friend.rooms_dir / "cave").exists()
    assert (friend.avatars_dir / "outfits" / "hoodie-2.vrm").is_file()   # the second install stays
    assert f.get("/api/companions").json()["companions"] == []


def test_companion_with_personal_model_exports_without_it(ws_settings):
    s = ws_settings
    c = client(s)
    comp = c.post("/api/companions", json={"name": "Rin"}).json()["companion"]
    c.post(f"/api/companions/{comp['id']}/avatar?confirm=true", content=PERSONAL)
    body = {"title": "Rin", "creator": "Maker", "licence": {"id": "NAMI-share"}, "made_by_me": True}
    r = c.post("/api/workshop/export", json={**body, "items": [{"type": "companion", "ref": comp["id"], "with_avatar": True}]})
    assert r.status_code == 400 and "Share without the model" in r.json()["detail"]["message"]
    r = c.post("/api/workshop/export", json={**body, "items": [{"type": "companion", "ref": comp["id"]}]})
    assert r.status_code == 200
    names = zipfile.ZipFile(io.BytesIO(r.content)).namelist()
    assert names == ["manifest.json"]                                  # profile only, never the model
