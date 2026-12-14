/**
 * 👗 panel: her wardrobe, moves, room decorating and pet (features 11, 12, 14, 15), and
 * 🧰 Share: the Creator Workshop's .namipack import/export (idea 10, WorkshopTab.tsx).
 * Everything here is free today; the tier badges only show what would be free,
 * seasonal or earned once a shop exists (no payments are built).
 */
import { useEffect, useState } from "react";
import type { Stage, DecorUi } from "../avatar/stage";
import { LOOKS, lookById, outfitLabel, type OutfitChoice } from "../avatar/outfits";
import { MOVE_LABELS, MOVE_NAMES } from "../avatar/moves";
import { DECOR, decorDef } from "../avatar/decor";
import { cleanPetName, PET_KINDS, savePet, savedPet, type PetConfig, type PetKind } from "../avatar/pets";
import { api } from "../lib/api";
import { WorkshopTab } from "./WorkshopTab";

type Tab = "outfits" | "moves" | "decor" | "pet" | "share";
type Notice = (kind: string, detail: string, fallback: string) => void;

const TIER: Record<string, string> = { free: "free", seasonal: "seasonal", earned: "earned" };

export function StylePanel(props: { stage: Stage | null; notice: Notice; onDecorating: (on: boolean) => void }) {
  const [tab, setTab] = useState<Tab>("outfits");
  return (
    <div className="style-panel">
      <div className="tabs" role="tablist">
        {([["outfits", "👗 Outfits"], ["moves", "💃 Moves"], ["decor", "🛋 Decorate"], ["pet", "🐾 Pet"], ["share", "🧰 Share"]] as [Tab, string][]).map(([t, label]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>{label}</button>
        ))}
      </div>
      {tab === "outfits" && <Outfits {...props} />}
      {tab === "moves" && <Moves stage={props.stage} />}
      {tab === "decor" && <Decorate {...props} />}
      {tab === "pet" && <PetTab {...props} />}
      {tab === "share" && <WorkshopTab />}
    </div>
  );
}

function Outfits({ stage, notice }: { stage: Stage | null; notice: Notice }) {
  const [current, setCurrent] = useState<OutfitChoice | null>(stage?.outfit ?? null);
  const [files, setFiles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { api.avatars().then((r) => setFiles(r.outfits ?? [])).catch(() => {}); }, []);
  const wear = async (o: OutfitChoice) => {
    if (!stage || busy) return;
    setBusy(true); setMsg("");
    const r = await stage.wearOutfit(o);
    setBusy(false);
    if (!r.ok) { setMsg(r.detail); return; }
    setCurrent(o);
    const look = o.kind === "look" ? lookById(o.id) : null;
    notice("new outfit", `Tally just changed your outfit to "${outfitLabel(o)}" (${look?.describe ?? "a whole new outfit"}). You did a little twirl`,
      "ooh, how do I look? I kind of love this one");
  };
  const isOn = (o: OutfitChoice) => current?.kind === o.kind && current.id === o.id;
  return (
    <div>
      <p className="hint">Pick an outfit and she twirls into it. Colours change in memory only; her model file is never edited.</p>
      <div className="swatch-grid">
        {LOOKS.map((l) => (
          <button key={l.id} className={`swatch ${isOn({ kind: "look", id: l.id }) ? "on" : ""}`} disabled={busy}
            onClick={() => void wear({ kind: "look", id: l.id })} title={l.describe}>
            <i style={{ background: l.swatch }} />
            <span>{l.name}</span>
            <small className={`tier tier-${l.tier}`}>{TIER[l.tier]}</small>
          </button>
        ))}
      </div>
      <h3>Outfit files</h3>
      {files.length ? (
        <div className="swatch-grid">
          {files.map((f) => (
            <button key={f} className={`swatch ${isOn({ kind: "file", id: f }) ? "on" : ""}`} disabled={busy} onClick={() => void wear({ kind: "file", id: f })}>
              <i className="file">👗</i><span>{outfitLabel({ kind: "file", id: f })}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="hint">For whole new outfits, export your VRoid model once per outfit and put the files in <code>assets/avatars/outfits/</code>. Only use clothing you made or that allows selling if NAMI will be sold.</p>
      )}
      {msg && <p className="hint warn">{msg}</p>}
    </div>
  );
}

function Moves({ stage }: { stage: Stage | null }) {
  const [msg, setMsg] = useState("");
  const play = async (name: string) => {
    if (!stage) return;
    const r = await stage.perform({ type: "move", target: name });
    api.scene({ event: { type: "move", target: name, ok: r.ok, detail: r.detail } }).catch(() => {});
    setMsg(r.ok ? "" : r.detail);
  };
  return (
    <div>
      <p className="hint">Ask her to dance in chat or on a call, or press a move. She also jumps for joy when she wins Neon Rally and sulks (briefly, playfully) when she loses.</p>
      <div className="move-grid">
        {MOVE_NAMES.filter((m) => m !== "pet").map((m) => (
          <button key={m} className="pill-btn ghost" onClick={() => void play(m)}>{MOVE_LABELS[m] ?? m}</button>
        ))}
      </div>
      <p className="hint">Hand-made versions: put <code>dance.vrma</code>, <code>victory.vrma</code>… in <code>assets/animations/</code> and they replace the built-in moves.</p>
      {msg && <p className="hint warn">{msg}</p>}
    </div>
  );
}

function Decorate({ stage, notice, onDecorating }: { stage: Stage | null; notice: Notice; onDecorating: (on: boolean) => void }) {
  const [ui, setUi] = useState<DecorUi>({ editing: stage?.decorating ?? false, placing: null, selected: null, message: "" });
  useEffect(() => {
    if (!stage) return;
    stage.onDecorUi = setUi;
    return () => { stage.onDecorUi = () => {}; };
  }, [stage]);
  if (!stage) return null;
  const start = () => { stage.startDecorating(); onDecorating(true); };
  const done = () => {
    const added = stage.stopDecorating();
    onDecorating(false);
    if (added.length) {
      const names = [...new Set(added)].map((k) => decorDef(k)?.name.toLowerCase() ?? k);
      notice("new things in your room", `Tally just added ${names.join(", ")} to your room. Notice them`, "ooh, new stuff! it's so cute in here now");
    }
  };
  if (!ui.editing) {
    return (
      <div>
        <p className="hint">Place furniture in this room: click an item, then click the floor. Nothing can block where she walks. She can sit on beanbags and floor cushions, and her pet naps in a pet bed.</p>
        <button className="pill-btn" onClick={start}>Start decorating</button>
        <p className="hint">{stage.decor.items.length} item{stage.decor.items.length === 1 ? "" : "s"} in this room.</p>
      </div>
    );
  }
  return (
    <div>
      <div className="decor-grid">
        {DECOR.map((d) => (
          <button key={d.id} className={`swatch ${ui.placing === d.id ? "on" : ""}`} onClick={() => stage.decorPick(ui.placing === d.id ? null : d.id)}>
            <i className="file">{d.emoji}</i><span>{d.name}</span><small className={`tier tier-${d.tier}`}>{TIER[d.tier]}</small>
          </button>
        ))}
      </div>
      <p className="hint decor-msg">{ui.message || " "}</p>
      <div className="row">
        <button className="pill-btn ghost" onClick={() => stage.decorRotate()} disabled={!ui.placing && !ui.selected}>↻ turn</button>
        <button className="pill-btn ghost" onClick={() => stage.decorRemove()} disabled={!ui.selected}>remove</button>
        <button className="pill-btn ghost" onClick={() => stage.decorClear()}>clear room</button>
        <button className="pill-btn" onClick={done}>done</button>
      </div>
    </div>
  );
}

function PetTab({ stage, notice }: { stage: Stage | null; notice: Notice }) {
  const saved = savedPet();
  const [kind, setKind] = useState<PetKind | "none">(saved?.kind ?? "none");
  const [color, setColor] = useState(saved?.color ?? "orange");
  const [name, setName] = useState(saved?.name ?? "Mochi");
  const [msg, setMsg] = useState("");
  const kindDef = PET_KINDS.find((k) => k.id === kind);
  const apply = () => {
    if (!stage) return;
    if (kind === "none") {
      savePet(null); stage.setPet(null);
      setMsg("No pet in the room now.");
      return;
    }
    const cfg: PetConfig = { kind, name: cleanPetName(name), color: kindDef?.colors.some((c) => c.id === color) ? color : kindDef!.colors[0].id };
    const before = savedPet();
    savePet(cfg); stage.setPet(cfg); setName(cfg.name);
    setMsg(`${cfg.name} is in the room.`);
    const what = cfg.kind === "cat" ? "cat" : "little robot";
    if (!before || before.kind !== cfg.kind) notice("new pet", `A ${what} named ${cfg.name} just joined you in your room`, `hi ${cfg.name}! welcome home, little one`);
    else if (before.name !== cfg.name) notice("pet renamed", `Tally renamed your ${what} to ${cfg.name}`, `${cfg.name}... yeah, that suits you`);
  };
  const pet = async () => {
    if (!stage) return;
    const r = await stage.perform({ type: "pet", target: "none" });
    api.scene({ event: { type: "pet", target: "none", ok: r.ok, detail: r.detail } }).catch(() => {});
    setMsg(r.ok ? "" : r.detail);
  };
  return (
    <div>
      <p className="hint">A pet lives in her room: it wanders, naps, follows her around and comes over to be petted. Pets never get hungry, sick or sad, even if you're away for a long time.</p>
      <div className="row">
        {PET_KINDS.map((k) => (
          <button key={k.id} className={`pill-btn ${kind === k.id ? "" : "ghost"}`} onClick={() => { setKind(k.id); setColor(k.colors[0].id); }}>{k.emoji} {k.name}</button>
        ))}
        <button className={`pill-btn ${kind === "none" ? "" : "ghost"}`} onClick={() => setKind("none")}>no pet</button>
      </div>
      {kindDef && (
        <>
          <div className="row">
            {kindDef.colors.map((c) => (
              <button key={c.id} className={`swatch small ${color === c.id ? "on" : ""}`} onClick={() => setColor(c.id)} title={c.name}>
                <i style={{ background: c.hex }} /><span>{c.name}</span>
              </button>
            ))}
          </div>
          <label className="field">Name <input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} /></label>
        </>
      )}
      <div className="row">
        <button className="pill-btn" onClick={apply}>save</button>
        {stage?.pet && <button className="pill-btn ghost" onClick={() => void pet()}>🐾 ask her to pet {stage.pet.name}</button>}
      </div>
      {msg && <p className="hint">{msg}</p>}
    </div>
  );
}
