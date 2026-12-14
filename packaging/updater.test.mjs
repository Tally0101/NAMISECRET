// node --test packaging/updater.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { manifestFor } from "./release-update.mjs";
import { updaterConfig } from "./updater-config.mjs";

test("updater stays off until key, private key and URL are all there", () => {
  const all = { pubkey: "PUB", privateKey: "PRIV", url: "https://nami.example/api/updates/", steam: false };
  assert.match(updaterConfig({ ...all, pubkey: "" }).off, /updater.pub/);
  assert.match(updaterConfig({ ...all, privateKey: "" }).off, /TAURI_SIGNING_PRIVATE_KEY/);
  assert.match(updaterConfig({ ...all, url: "" }).off, /NAMI_UPDATE_URL/);
  assert.match(updaterConfig({ ...all, url: "http://nami.example" }).off, /https/);
  assert.match(updaterConfig({ ...all, steam: true }).off, /Steam/);
  const c = updaterConfig(all).config;
  assert.equal(c.bundle.createUpdaterArtifacts, true);
  assert.deepEqual(c.plugins.updater.endpoints, ["https://nami.example/api/updates/{{target}}/{{arch}}/{{current_version}}"]);
  assert.equal(c.plugins.updater.windows.installMode, "passive");
  assert.equal(c.plugins.updater.pubkey, "PUB");
});

test("release manifest", () => {
  const m = manifestFor({ exe: "/x/NAMI_0.2.0_x64-setup.exe", version: "0.2.0", signature: "c2ln\n", notes: "hi", rollout: "10",
                          now: new Date("2027-01-10T12:00:00.123Z") });
  assert.deepEqual(m, { version: "0.2.0", notes: "hi", pub_date: "2027-01-10T12:00:00Z", rollout: 10,
    platforms: { "windows-x86_64": { file: "NAMI_0.2.0_x64-setup.exe", signature: "c2ln" } } });
  assert.equal(manifestFor({ exe: "a.exe", version: "0.2.0", signature: "s" }).rollout, 100);
  assert.throws(() => manifestFor({ exe: "a b.exe", version: "0.2.0", signature: "s" }));
  assert.throws(() => manifestFor({ exe: "a.exe", version: "v2", signature: "s" }));
  assert.throws(() => manifestFor({ exe: "a.exe", version: "0.2.0", signature: " " }));
  assert.throws(() => manifestFor({ exe: "a.exe", version: "0.2.0", signature: "s", rollout: 150 }));
});
