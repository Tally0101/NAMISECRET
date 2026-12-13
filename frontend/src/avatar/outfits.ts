/**
 * Outfit wardrobe (feature 11). Two kinds of outfit:
 *  - looks: colour sets applied to the clothing materials of the loaded VRM at
 *    runtime (in memory only; the .vrm file is never changed). VRoid names
 *    clothing materials "..._Onepiece_..._CLOTH", "..._Tops_..._CLOTH", etc.
 *  - files: whole VRM models in assets/avatars/outfits/*.vrm (one VRoid export
 *    per outfit). Picking one swaps the model.
 * Each look says whether it would be free, seasonal or earned once a shop exists;
 * nothing is locked today.
 */
import * as THREE from "three";

export type ClothPart = "dress" | "top" | "bottom" | "shoes" | "accessory";
export interface Look {
  id: string;
  name: string;
  /** What she's told she's wearing. */
  describe: string;
  /** Colour multiplied into each clothing part (missing = unchanged). */
  tint: Partial<Record<ClothPart, string>>;
  tier: "free" | "seasonal" | "earned";
  swatch: string;
}

export const LOOKS: Look[] = [
  { id: "original", name: "Original", describe: "your usual outfit", tint: {}, tier: "free", swatch: "#b7a8ff" },
  { id: "midnight", name: "Midnight", describe: "your outfit in deep midnight blue", tier: "free", swatch: "#3a2c6e",
    tint: { dress: "#4a3a8e", bottom: "#4a3a8e", top: "#c8bcff" } },
  { id: "sakura", name: "Sakura", describe: "your outfit in soft cherry-blossom pink", tier: "free", swatch: "#ffb3d1",
    tint: { dress: "#ffb6d5", bottom: "#ffb6d5", top: "#fff2f8" } },
  { id: "mint", name: "Mint", describe: "your outfit in fresh mint green", tier: "free", swatch: "#9fe8cf",
    tint: { dress: "#a6f0d6", bottom: "#a6f0d6", top: "#f2fffa" } },
  { id: "gothic", name: "Gothic", describe: "an all-black gothic version of your outfit", tier: "earned", swatch: "#2a2030",
    tint: { dress: "#3a2d44", bottom: "#3a2d44", top: "#6a5a78", shoes: "#3a3a3a" } },
  { id: "arcade", name: "Arcade neon", describe: "your outfit in electric cyan and hot pink", tier: "earned", swatch: "#39d0ff",
    tint: { dress: "#4fd6ff", bottom: "#4fd6ff", top: "#ff8ae0" } },
  { id: "holiday", name: "Holiday", describe: "a festive red and white holiday version of your outfit", tier: "seasonal", swatch: "#c8283c",
    tint: { dress: "#d8303f", bottom: "#d8303f", top: "#ffffff", shoes: "#3c8a4a" } },
];

const PART_RE: [ClothPart, RegExp][] = [
  ["dress", /onepiece|dress/i], ["top", /tops?_|shirt|jacket|coat/i], ["bottom", /bottoms?_|skirt|pants|shorts/i],
  ["shoes", /shoes?|boots|socks/i], ["accessory", /accessor/i],
];

/** Which clothing part a material is (null = not clothing: skin, hair, face, eyes). */
export function clothPart(materialName: string): ClothPart | null {
  if (!/cloth/i.test(materialName)) return null;
  for (const [part, re] of PART_RE) if (re.test(materialName)) return part;
  return "accessory";
}

interface Tintable { name: string; uniforms?: Record<string, { value: unknown }>; color?: THREE.Color; userData: Record<string, unknown> }

/** Apply a look to a model in memory. Returns how many materials it changed. */
export function applyLook(root: THREE.Object3D, look: Look): number {
  let n = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as unknown as Tintable[]) {
      const part = clothPart(m.name);
      if (!part) continue;
      const lit = m.uniforms?.litFactor?.value as THREE.Color | undefined;
      const shade = m.uniforms?.shadeColorFactor?.value as THREE.Color | undefined;
      const base = lit ?? m.color;
      if (!base) continue;
      // remember the model's own colours the first time, so looks never stack
      const ud = m.userData;
      ud.namiLit ??= base.getHex();
      if (shade) ud.namiShade ??= shade.getHex();
      const tint = new THREE.Color(look.tint[part] ?? "#ffffff");
      base.setHex(ud.namiLit as number).multiply(tint);
      if (shade) shade.setHex(ud.namiShade as number).multiply(tint);
      n++;
    }
  });
  return n;
}

export const lookById = (id: string) => LOOKS.find((l) => l.id === id);

/** What she's wearing: a look on her own model, or a whole outfit file. */
export interface OutfitChoice { kind: "look" | "file"; id: string }
const KEY = "nami.outfit";
export function savedOutfit(): OutfitChoice {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    if (v && (v.kind === "look" || v.kind === "file") && typeof v.id === "string") return v;
  } catch { /* none saved */ }
  return { kind: "look", id: "original" };
}
export function saveOutfit(o: OutfitChoice) {
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* private mode */ }
}

/** Short name for the prompt / UI, e.g. "Sakura" or "Summer (outfit file)". */
export function outfitLabel(o: OutfitChoice): string {
  if (o.kind === "look") return lookById(o.id)?.name ?? "Original";
  return o.id.replace(/\.vrm$/i, "").replace(/[-_]/g, " ");
}
