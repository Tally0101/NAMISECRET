// Writes build/tauri.updater.conf.json, the extra Tauri config that turns the auto-updater on,
// but only when everything it needs is there; otherwise prints why and writes nothing, so
// demo builds, developer builds and the Steam build (NAMI_STEAM=1) have no updater.
//   node packaging/updater-config.mjs          → exit 0 either way; prints the file path or "off"
// Needs:
//   packaging/updater.pub          the PUBLIC key from `npx tauri signer generate` (safe to commit)
//   TAURI_SIGNING_PRIVATE_KEY      the private key (GitHub secret; Tauri signs the installer with it)
//   NAMI_UPDATE_URL                the website's update address, e.g. https://<domain>/api/updates
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "build", "tauri.updater.conf.json");

export function updaterConfig({ pubkey, url, steam, privateKey }) {
  if (steam) return { off: "Steam build (Steam updates it)" };
  if (!pubkey) return { off: "no packaging/updater.pub yet (see docs/UPDATES.md)" };
  if (!privateKey) return { off: "TAURI_SIGNING_PRIVATE_KEY isn't set (the installer couldn't be signed)" };
  if (!url) return { off: "NAMI_UPDATE_URL isn't set" };
  if (!/^https:\/\/[^\s/]+(\/\S*)?$/.test(url)) return { off: "NAMI_UPDATE_URL must be an https:// address" };
  return {
    config: {
      bundle: { createUpdaterArtifacts: true },
      plugins: {
        updater: {
          pubkey,
          endpoints: [`${url.replace(/\/+$/, "")}/{{target}}/{{arch}}/{{current_version}}`],
          windows: { installMode: "passive" },
        },
      },
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const pubPath = join(root, "packaging", "updater.pub");
  const pubkey = existsSync(pubPath) ? readFileSync(pubPath, "utf8").trim() : "";
  const r = updaterConfig({ pubkey, url: process.env.NAMI_UPDATE_URL ?? "", steam: process.env.NAMI_STEAM === "1",
                            privateKey: process.env.TAURI_SIGNING_PRIVATE_KEY ?? "" });
  rmSync(out, { force: true });
  if (r.off) {
    console.log(`Auto-updater off: ${r.off}`);
  } else {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(r.config, null, 2));
    console.log(out);
  }
}
