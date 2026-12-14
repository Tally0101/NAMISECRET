// Publish a built installer as an update: uploads the installer to the website's R2 bucket
// under updates/, then writes updates/latest.json (what /api/updates answers from).
// Older installers stay in the bucket, so a bad release can be rolled back by re-publishing
// the previous version's manifest (Tauri never downgrades by itself; see docs/UPDATES.md).
//   node packaging/release-update.mjs <setup.exe> [--rollout 10] [--notes "text"] [--dry-run]
// Needs the .sig next to the .exe (built with TAURI_SIGNING_PRIVATE_KEY set), and for the
// upload CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID (wrangler reads them).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const BUCKET = process.env.NAMI_R2_BUCKET ?? "nami-installers";

export function manifestFor({ exe, version, signature, notes, rollout, now = new Date() }) {
  const file = basename(exe);
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(file)) throw new Error(`unsafe installer file name: ${file}`);
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`bad version ${version}`);
  if (!signature.trim()) throw new Error("empty signature");
  const r = Number(rollout ?? 100);
  if (!(r >= 0 && r <= 100)) throw new Error("rollout must be 0-100");
  return {
    version, notes: notes ?? "", pub_date: now.toISOString().replace(/\.\d{3}Z$/, "Z"), rollout: r,
    platforms: { "windows-x86_64": { file, signature: signature.trim() } },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const exe = args[0];
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  if (!exe || !existsSync(exe)) { console.error("usage: node packaging/release-update.mjs <setup.exe> [--rollout N] [--notes text] [--dry-run]"); process.exit(2); }
  const sig = `${exe}.sig`;
  if (!existsSync(sig)) { console.error(`${sig} is missing: build with TAURI_SIGNING_PRIVATE_KEY set`); process.exit(2); }
  const version = JSON.parse(readFileSync(join(root, "frontend/src-tauri/tauri.conf.json"), "utf8")).version;
  if (!basename(exe).includes(`_${version}_`)) { console.error(`${basename(exe)} isn't version ${version}`); process.exit(2); }
  const m = manifestFor({ exe, version, signature: readFileSync(sig, "utf8"), notes: opt("--notes"), rollout: opt("--rollout") });
  const tmp = join(mkdtempSync(join(tmpdir(), "nami-release-")), "latest.json");
  writeFileSync(tmp, JSON.stringify(m, null, 2));
  console.log(JSON.stringify(m, null, 2));
  if (args.includes("--dry-run")) process.exit(0);
  const put = (key, file, type) => execFileSync("npx", ["--yes", "wrangler@4", "r2", "object", "put", `${BUCKET}/${key}`, "--remote",
    "--file", file, "--content-type", type], { stdio: "inherit", cwd: join(root, "website"), shell: process.platform === "win32" });
  put(`updates/${basename(exe)}`, exe, "application/octet-stream");   // the installer first, then the manifest that points at it
  put("updates/latest.json", tmp, "application/json");
  console.log(`Published ${version} to ${m.rollout}% of installs.`);
}
