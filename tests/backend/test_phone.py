import time
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from nami.app import create_app
from nami.intelligence.providers import MockProvider
from nami.phone import PhoneHub, client_allowed, continuity_note, host_allowed


class Clock:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


@pytest.mark.parametrize("host,ok", [
    ("192.168.1.20", True), ("10.0.0.5", True), ("172.16.3.4", True), ("127.0.0.1", True),
    ("100.101.102.103", True), ("fe80::1", True), ("::ffff:192.168.0.9", True), ("fd12::1", True),
    ("8.8.8.8", False), ("1.1.1.1", False), ("2606:4700::1111", False), ("testclient", False),
    (None, False), ("0.0.0.0", False),
])
def test_only_home_network_clients(host, ok):
    assert client_allowed(host) is ok


@pytest.mark.parametrize("host,ok", [
    ("192.168.1.5:8766", True), ("[fe80::1]:8766", True), ("gaming-pc:8766", True), ("gaming-pc.local", True),
    ("pc.tail1234.ts.net:8766", True), ("localhost:8766", True), ("evil.example.com", False),
    ("rebind.attacker.net:8766", False), ("", False), (None, False), ("a b", False),
])
def test_host_header_rebinding_guard(host, ok):
    assert host_allowed(host) is ok


def phone_client_host(app, host_header):
    return TestClient(app.state.phone_app(), client=("192.168.1.20", 50000), base_url=f"http://{host_header}")


def test_phone_refuses_rebound_domain(app):
    assert phone_client_host(app, "evil.example.com").get("/").status_code == 403
    assert phone_client_host(app, "192.168.1.5:8766").get("/").status_code != 403


def test_pairing_code_rules(tmp_path):
    clock = Clock()
    hub = PhoneHub(tmp_path, clock=clock)
    with pytest.raises(ValueError, match="No pairing code"):
        hub.pair("123456", "p")
    code = hub.new_code()["code"]
    wrong = "000000" if code != "000000" else "111111"
    for _ in range(4):
        with pytest.raises(ValueError, match="doesn't match"):
            hub.pair(wrong, "p")
    with pytest.raises(ValueError, match="Too many"):
        hub.pair(wrong, "p")
    assert hub.code_info() is None  # burned after 5 wrong tries

    code = hub.new_code()["code"]
    clock.t += 301
    with pytest.raises(ValueError, match="No pairing code"):
        hub.pair(code, "p")

    code = hub.new_code()["code"]
    device, token = hub.pair(code, "Tally's phone")
    assert hub.code_info() is None  # one use
    assert hub.verify(token)["id"] == device["id"]
    assert hub.verify(token + "x") is None and hub.verify(None) is None
    stored = (tmp_path / "devices.json").read_text()
    assert token not in stored and "token_sha256" in stored
    assert "token_sha256" not in str(hub.public_devices())
    assert hub.remove(device["id"]) and hub.verify(token) is None


def test_continuity_note():
    now = time.time()
    T = lambda s, r, x, ago: SimpleNamespace(session_id=s, role=r, text=x, created_at=now - ago)
    turns = [T("pc1", "user", "old", 50_000), T("phone-ab", "user", "on the bus!", 60),
             T("phone-ab", "assistant", "safe trip", 50), T("pc2", "user", "here now", 1)]
    note = continuity_note(turns, "pc2", now=now, user="Tally")
    assert "Tally (by text from their phone): on the bus!" in note and "You (by text" in note
    assert "old" not in note and "here now" not in note
    assert continuity_note(turns[3:], "pc2", now=now) is None


@pytest.fixture
def app(settings):
    return create_app(settings, provider=MockProvider(seed=1))


def phone_client(app, host="192.168.1.20"):
    return TestClient(app.state.phone_app(), client=(host, 50000), base_url="http://192.168.1.5:8766")


def test_phone_flow(client, minter):
    pc, app = client, client.app
    hub = app.state.phone_hub
    phone = phone_client(app)

    assert phone.get("/phone-api/me").status_code == 401
    assert phone.post("/phone-api/chat", json={"text": "hi"}).status_code == 401
    assert phone.post("/phone-api/pair", json={"code": "123456"}).status_code == 400

    code = hub.new_code()["code"]
    r = phone.post("/phone-api/pair", json={"code": code, "name": "pixel"})
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    assert r.json()["companion"]["name"] == "Nami"
    auth = {"authorization": f"Bearer {token}"}

    r = phone.post("/phone-api/chat", json={"text": "hey from the bus"}, headers=auth)
    assert r.status_code == 200, r.text
    assert r.json()["reply"]
    hist = phone.get("/phone-api/history", headers=auth).json()["turns"]
    assert [t["role"] for t in hist] == ["user", "assistant"]

    # back at the PC, a call knows what was texted
    pc.post("/api/realtime/session", json={"session_id": "desk"})
    prompt = minter.calls[-1]["session"]["instructions"]
    assert "(by text from their phone): hey from the bus" in prompt

    # headers: locked down, no CORS
    r = phone.get("/phone-api/me", headers={**auth, "origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
    assert phone.post("/phone-api/chat", json={"text": "x"},
                      headers={**auth, "origin": "https://evil.example"}).status_code == 403

    # PC removes the phone: its token stops working at once
    dev = pc.get("/api/phone").json()["devices"][0]
    assert "token_sha256" not in dev
    assert pc.delete(f"/api/phone/devices/{dev['id']}").status_code == 200
    assert phone.get("/phone-api/me", headers=auth).status_code == 401


def test_phone_refuses_internet_clients(app):
    phone = phone_client(app, host="8.8.8.8")
    assert phone.get("/").status_code == 403
    assert phone.post("/phone-api/pair", json={"code": "123456"}).status_code == 403


def test_phone_server_exposes_nothing_else(app):
    phone = phone_client(app)
    for path in ("/api/config", "/api/memories", "/api/phone", "/api/companions", "/docs", "/openapi.json"):
        assert phone.get(path).status_code == 404, path
    assert phone.post("/api/realtime/session", json={}).status_code in (404, 405)


def test_phone_chat_rate_limit(app):
    hub = app.state.phone_hub
    phone = phone_client(app)
    token = phone.post("/phone-api/pair", json={"code": hub.new_code()["code"]}).json()["token"]
    auth = {"authorization": f"Bearer {token}"}
    codes = [phone.post("/phone-api/chat", json={"text": f"m{i}"}, headers=auth).status_code for i in range(21)]
    assert codes[:20] == [200] * 20 and codes[20] == 429


def test_pc_controls_start_real_server(settings):
    s = settings.model_copy(update={"phone_port": 0})
    app = create_app(s, provider=MockProvider(seed=1))
    with TestClient(app) as pc:
        assert pc.get("/api/phone").json()["running"] is False
        assert pc.post("/api/phone/pair").status_code == 409
        v = pc.post("/api/phone/enable", json={"enabled": True}).json()
        assert v["enabled"] is True and v["running"] is True, v
        v = pc.post("/api/phone/pair").json()
        assert len(v["pairing"]["code"]) == 6
        v = pc.post("/api/phone/enable", json={"enabled": False}).json()
        assert v["running"] is False and v["pairing"] is None


def test_phone_page_served_when_built(settings, tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "phone.html").write_text("<html>phone</html>")
    (dist / "assets" / "phone-x.js").write_text("1")
    app = create_app(settings.model_copy(update={"frontend_dist": dist}), provider=MockProvider())
    phone = phone_client(app)
    assert "phone" in phone.get("/").text
    assert phone.get("/assets/phone-x.js").status_code == 200
    assert phone.get("/assets/..%2Fphone.html").status_code == 404
