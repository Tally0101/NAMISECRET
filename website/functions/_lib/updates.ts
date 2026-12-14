// App updates for the desktop shell's updater (tauri-plugin-updater, "dynamic" response format).
// CI uploads the installer, its .sig and updates/latest.json to the INSTALLERS R2 bucket
// (scripts in packaging/release-update.mjs); this decides what a given install gets.

export interface ReleaseManifest {
  version: string;
  notes?: string;
  pub_date?: string;
  /** Percent of installs offered this version (staged rollout). Default 100. */
  rollout?: number;
  /** "<target>-<arch>" (e.g. "windows-x86_64") → installer file in R2 (under updates/) + its signature. */
  platforms: Record<string, { file: string; signature: string }>;
}

export interface UpdateOffer { version: string; notes: string; pub_date?: string; url: string; signature: string }

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** -1 / 0 / 1. A pre-release sorts before its release (0.2.0-beta.1 < 0.2.0). Null = not a version. */
export function compareVersions(a: string, b: string): number | null {
  const x = SEMVER.exec(a.trim()), y = SEMVER.exec(b.trim());
  if (!x || !y) return null;
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i]);
    if (d) return Math.sign(d);
  }
  if (x[4] === y[4]) return 0;
  if (!x[4]) return 1;
  if (!y[4]) return -1;
  return x[4] < y[4] ? -1 : 1;
}

/** 0..99 from the install id (FNV-1a), so the same install always lands in the same bucket. */
export function rolloutBucket(installId: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < installId.length; i++) {
    h ^= installId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % 100;
}

/** Safe R2 file names only (no paths). */
export const FILE_RE = /^[A-Za-z0-9._-]{1,120}$/;

/** The update this install should get, or null (→ HTTP 204, "nothing new"). */
export function offerFor(m: ReleaseManifest | null, target: string, arch: string, current: string,
                         installId: string | null, siteUrl: string): UpdateOffer | null {
  if (!m) return null;
  const cmp = compareVersions(m.version, current);
  if (cmp === null || cmp <= 0) return null;   // never offers a downgrade (Tauri wouldn't take one either)
  const p = m.platforms?.[`${target}-${arch}`];
  if (!p || !FILE_RE.test(p.file) || !p.signature) return null;
  const rollout = Math.max(0, Math.min(100, m.rollout ?? 100));
  if (rollout < 100 && (!installId || rolloutBucket(installId) >= rollout)) return null;
  return {
    version: m.version,
    notes: m.notes ?? "",
    ...(m.pub_date ? { pub_date: m.pub_date } : {}),
    url: `${siteUrl.replace(/\/+$/, "")}/api/updates/file/${encodeURIComponent(p.file)}`,
    signature: p.signature,
  };
}
