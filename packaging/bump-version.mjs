// Set the app version everywhere it lives, in one go:
//   node packaging/bump-version.mjs 0.2.0
// (tauri.conf.json is what the updater compares; the others keep the backend and UI in step.)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const v = process.argv[2] ?? "";
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(v)) {
  console.error("usage: node packaging/bump-version.mjs <x.y.z>");
  process.exit(2);
}
const edit = (rel, re, to) => {
  const p = join(root, rel);
  const s = readFileSync(p, "utf8");
  if (!re.test(s)) throw new Error(`no version found in ${rel}`);
  writeFileSync(p, s.replace(re, to));
  console.log(`${rel} → ${v}`);
};
edit("frontend/src-tauri/tauri.conf.json", /("version":\s*")[^"]+(")/, `$1${v}$2`);
edit("frontend/package.json", /("version":\s*")[^"]+(")/, `$1${v}$2`);
edit("frontend/src-tauri/Cargo.toml", /^(version\s*=\s*")[^"]+(")/m, `$1${v}$2`);
edit("backend/pyproject.toml", /^(version\s*=\s*")[^"]+(")/m, `$1${v}$2`);
console.log("Also run `cargo check` in frontend/src-tauri and `uv lock` in backend to refresh the lock files.");
