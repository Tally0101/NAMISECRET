"""App updates: the shell reports a downloaded update, the banner asks to install, busy blocks it."""

from fastapi.testclient import TestClient

from nami.app_update import AppUpdate


def test_report_install_and_later():
    busy: list[str] = []
    u = AppUpdate(busy=lambda: list(busy))
    assert u.view()["available"] is None
    u.report("0.2.0", "Faster  rooms\nand fixes")
    v = u.view()
    assert v["available"] == {"version": "0.2.0", "notes": "Faster rooms and fixes"}
    assert v["install"] is False
    busy.append("the Minecraft run")
    try:
        u.request_install()
        raise AssertionError("installed during a Minecraft run")
    except RuntimeError as e:
        assert "Minecraft" in str(e)
    busy.clear()
    assert u.request_install()["install"] is True
    # something started after the click: the shell must not install
    busy.append("your game session")
    assert u.view()["install"] is False
    busy.clear()
    assert u.later()["install"] is False and u.view()["dismissed"] is True
    # a newer version shows the banner again
    assert u.report("0.2.1")["dismissed"] is False


def test_rejects_junk_versions():
    u = AppUpdate()
    for bad in ["", "latest", "1.2", "1.2.3; rm -rf", "<b>1.2.3</b>"]:
        try:
            u.report(bad)
            raise AssertionError(bad)
        except ValueError:
            pass
    assert u.report("1.2.3-beta.1")["available"]["version"] == "1.2.3-beta.1"


def test_api_flow(client: TestClient):
    assert client.get("/api/app-update").json()["available"] is None
    assert client.post("/api/app-update/install").status_code == 404
    assert client.post("/api/app-update/available", json={"version": "nope"}).status_code == 400
    r = client.post("/api/app-update/available", json={"version": "0.2.0", "notes": "New things"})
    assert r.status_code == 200 and r.json()["available"]["version"] == "0.2.0"
    assert client.post("/api/app-update/install").json()["install"] is True
    assert client.get("/api/app-update").json()["install"] is True
    assert client.post("/api/app-update/later").json()["install"] is False
