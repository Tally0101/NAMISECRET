/**
 * 👗 panel: her wardrobe, moves, room decorating and pet (features 11, 12, 14, 15), and
 * 🧰 Share: the Creator Workshop's .namipack import/export (idea 10, WorkshopTab.tsx).
 * Everything here is free today; the tier badges only show what would be free,
 * seasonal or earned once a shop exists (no payments are built).
 */
import { useEffect, useState } from "react";
import type { Stage, DecorUi, VisitState } from "../avatar/stage";
import { LOOKS, lookById, outfitLabel, type OutfitChoice } from "../avatar/outfits";
import { MOVE_LABELS, MOVE_NAMES } from "../avatar/moves";
import { DECOR, decorDef } from "../avatar/decor";
import { cleanPetName, PET_KINDS, savePet, savedPet, type PetConfig, type PetKind } from "../avatar/pets";
import { api, type MissingItem } from "../lib/api";
import { WorkshopTab } from "./WorkshopTab";
import { ModsTab } from "./ModsTab";
import { t as tr, useLang } from "../i18n";
import { canPlace, extractCode, getThisLook } from "./roomShare";

type Tab = "outfits" | "moves" | "decor" | "pet" | "share" | "mods";
type Notice = (kind: string, detail: string, fallback: string) => void;

const TIER: Record<string, string> = { free: "free", seasonal: "seasonal", earned: "earned", gift: "invite gift" };

export function StylePanel(props: { stage: Stage | null; notice: Notice; onDecorating: (on: boolean) => void }) {
  const [tab, setTab] = useState<Tab>("outfits");
  useLang();
  return (
    <div className="style-panel">
      <div className="tabs" role="tablist">
        {(["outfits", "moves", "decor", "pet", "share", "mods"] as Tab[]).map((id) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`tab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>{tr(`style.${id}`)}</button>
        ))}
      </div>
      {tab === "outfits" && <Outfits {...props} />}
      {tab === "moves" && <Moves stage={props.stage} />}
      {tab === "decor" && <Decorate {...props} />}
      {tab === "pet" && <PetTab {...props} />}
      {tab === "share" && <WorkshopTab />}
      {tab === "mods" && <ModsTab />}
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
  const [visit, setVisit] = useState<VisitState | null>(stage?.visit ?? null);
  const [earned, setEarned] = useState<string[]>([]);
  useEffect(() => {
    if (!stage) return;
    stage.onDecorUi = setUi;
    stage.onVisit = setVisit;
    return () => { stage.onDecorUi = () => {}; stage.onVisit = () => {}; };
  }, [stage]);
  useEffect(() => { api.invites().then((r) => setEarned(r.earned)).catch(() => {}); }, []);
  if (!stage) return null;
  if (visit) return <Visiting stage={stage} visit={visit} />;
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
        <ShareRoom stage={stage} notice={notice} />
        <Invites earned={earned} setEarned={setEarned} />
      </div>
    );
  }
  return (
    <div>
      <div className="decor-grid">
        {DECOR.map((d) => (
          <button key={d.id} className={`swatch ${ui.placing === d.id ? "on" : ""}`} disabled={!canPlace(d.id, earned)}
            title={canPlace(d.id, earned) ? d.name : "An invite gift: invite a friend and you both get it"}
            onClick={() => stage.decorPick(ui.placing === d.id ? null : d.id)}>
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

/** Share this room as a code, or open a friend's code (idea 6). */
function ShareRoom({ stage, notice }: { stage: Stage; notice: Notice }) {
  const [code, setCode] = useState("");
  const [short, setShort] = useState("");
  const [paste, setPaste] = useState("");
  const [msg, setMsg] = useState("");
  const room = stage.currentRoom;
  const make = async () => {
    setMsg("");
    try {
      const r = await api.roomCode(room);
      setCode(r.code); setShort("");
      if (!r.items) setMsg("This room has no decorations yet, so the code shows an empty room.");
    } catch (e) { setMsg((e as Error).message); }
  };
  const copy = (text: string) => { navigator.clipboard?.writeText(text).then(() => setMsg("Copied.")).catch(() => setMsg("Select the code and copy it.")); };
  const makeShort = async () => {
    try { const r = await api.roomShort(room); setShort(r.short); } catch (e) { setMsg((e as Error).message); }
  };
  const open = async () => {
    const c = extractCode(paste);
    if (!c) { setMsg("That doesn't look like a room code (they start with NAMI-)."); return; }
    setMsg("Opening…");
    try {
      const r = await api.roomVisit(c);
      const v = await stage.visitRoom(r.room, r.items, r.missing);
      setMsg(""); setPaste("");
      notice("visiting a friend's room", `Tally is showing you a friend's room from a room code (${v.items.length} items${v.missing.length ? `, ${v.missing.length} you two don't have yet` : ""}). React to it`, "ooh, a field trip! this room is so cute");
    } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="share-room">
      <h4>Share or visit a room</h4>
      <p className="hint">A room code packs this room's decorations so a friend can visit a copy with their own Nami. Nothing about you is in it, just items and where they are.</p>
      <div className="row">
        <button className="pill-btn ghost" onClick={() => void make()}>🔗 get this room's code</button>
      </div>
      {code && (
        <div className="room-code">
          <code>{code}</code>
          <div className="row">
            <button className="pill-btn ghost" onClick={() => copy(code)}>copy</button>
            <button className="pill-btn ghost" onClick={() => void makeShort()}>make a short code</button>
          </div>
          {short && <p className="hint">Short code: <code>{short}</code> <button className="link-btn" onClick={() => copy(short)}>copy</button></p>}
        </div>
      )}
      <label className="field">Friend's code <input value={paste} maxLength={600} placeholder="NAMI-…" onChange={(e) => setPaste(e.target.value)} /></label>
      <button className="pill-btn" onClick={() => void open()} disabled={!paste.trim()}>visit</button>
      {msg && <p className="hint">{msg}</p>}
    </div>
  );
}

/** While visiting a friend's room: what's here, "get this look", keep it or go home. */
function Visiting({ stage, visit }: { stage: Stage; visit: VisitState }) {
  const [msg, setMsg] = useState("");
  const missing = visit.missing as MissingItem[];
  const kinds = [...new Set(visit.items.map((i) => decorDef(i.kind)?.name ?? i.kind))];
  return (
    <div className="visiting">
      <h4>🏠 Visiting a friend's room</h4>
      {visit.shownIn !== visit.room && <p className="hint">You don't have the room this code is for ({visit.room}), so here's their layout in your room{visit.skipped ? `; ${visit.skipped} item${visit.skipped === 1 ? "" : "s"} didn't fit` : ""}.</p>}
      <p className="hint">{visit.items.length ? `In here: ${kinds.join(", ")}.` : "No decorations you have in here."} Nothing is saved while you visit.</p>
      {missing.length > 0 && (
        <div className="get-look">
          <p className="hint">The glowing gift boxes are things you don't have yet:</p>
          {missing.map((m) => (
            <div key={m.id} className="row">
              <span>🎁 {m.name}</span>
              <button className="pill-btn ghost" onClick={() => setMsg(getThisLook(m))}>get this look</button>
            </div>
          ))}
        </div>
      )}
      <div className="row">
        <button className="pill-btn ghost" onClick={() => { const n = stage.keepVisit(); setMsg(`Saved: your ${visit.shownIn === "neon" ? "bedroom" : visit.shownIn} now has this layout (${n} items).`); }}
          title="Replaces this room's decorations with the ones you see">use this layout in my room</button>
        <button className="pill-btn" onClick={() => void stage.endVisit()}>go home</button>
      </div>
      {msg && <p className="hint">{msg}</p>}
    </div>
  );
}

/** Friend invites: both people get a cosmetic gift. Needs the NAMI website (not live yet). */
function Invites({ earned, setEarned }: { earned: string[]; setEarned: (e: string[]) => void }) {
  const [msg, setMsg] = useState("");
  const [invite, setInvite] = useState<{ code: string; link: string } | null>(null);
  const [code, setCode] = useState("");
  const create = async () => {
    try { setInvite(await api.inviteCreate()); setMsg(""); } catch (e) { setMsg((e as Error).message); }
  };
  const redeem = async () => {
    try {
      const r = await api.inviteRedeem(code.trim());
      setEarned(r.earned);
      setMsg(r.new.length ? "Gift unlocked: the best friends poster is in your Decorate list." : "That invite worked, but there was no new gift.");
    } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <div className="invites">
      <h4>Invite a friend</h4>
      <p className="hint">When a friend joins NAMI with your invite, you both get the best friends poster for your rooms. It's only decoration: it never changes how Nami feels about you.
        {earned.includes("friend_poster") ? " You have it already!" : ""}</p>
      <div className="row">
        <button className="pill-btn ghost" onClick={() => void create()}>💌 make an invite</button>
      </div>
      {invite && <p className="hint">Invite code <code>{invite.code}</code>{invite.link && <> · <a href={invite.link} target="_blank" rel="noreferrer">link</a></>}</p>}
      <label className="field">Got an invite? <input value={code} maxLength={20} onChange={(e) => setCode(e.target.value)} /></label>
      <button className="pill-btn ghost" onClick={() => void redeem()} disabled={!code.trim()}>use invite</button>
      {msg && <p className="hint">{msg}</p>}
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
