import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * 👗 panel: her wardrobe, moves, room decorating and pet (features 11, 12, 14, 15), and
 * 🧰 Share: the Creator Workshop's .namipack import/export (idea 10, WorkshopTab.tsx).
 * Everything here is free today; the tier badges only show what would be free,
 * seasonal or earned once a shop exists (no payments are built).
 */
import { useEffect, useState } from "react";
import { LOOKS, lookById, outfitLabel } from "../avatar/outfits";
import { MOVE_LABELS, MOVE_NAMES } from "../avatar/moves";
import { DECOR, decorDef } from "../avatar/decor";
import { cleanPetName, PET_KINDS, savePet, savedPet } from "../avatar/pets";
import { api } from "../lib/api";
import { WorkshopTab } from "./WorkshopTab";
import { canPlace, extractCode, getThisLook } from "./roomShare";
const TIER = { free: "free", seasonal: "seasonal", earned: "earned", gift: "invite gift" };
export function StylePanel(props) {
    const [tab, setTab] = useState("outfits");
    return (_jsxs("div", { className: "style-panel", children: [_jsx("div", { className: "tabs", role: "tablist", children: [["outfits", "👗 Outfits"], ["moves", "💃 Moves"], ["decor", "🛋 Decorate"], ["pet", "🐾 Pet"], ["share", "🧰 Share"]].map(([t, label]) => (_jsx("button", { role: "tab", "aria-selected": tab === t, className: `tab ${tab === t ? "on" : ""}`, onClick: () => setTab(t), children: label }, t))) }), tab === "outfits" && _jsx(Outfits, { ...props }), tab === "moves" && _jsx(Moves, { stage: props.stage }), tab === "decor" && _jsx(Decorate, { ...props }), tab === "pet" && _jsx(PetTab, { ...props }), tab === "share" && _jsx(WorkshopTab, {})] }));
}
function Outfits({ stage, notice }) {
    const [current, setCurrent] = useState(stage?.outfit ?? null);
    const [files, setFiles] = useState([]);
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState("");
    useEffect(() => { api.avatars().then((r) => setFiles(r.outfits ?? [])).catch(() => { }); }, []);
    const wear = async (o) => {
        if (!stage || busy)
            return;
        setBusy(true);
        setMsg("");
        const r = await stage.wearOutfit(o);
        setBusy(false);
        if (!r.ok) {
            setMsg(r.detail);
            return;
        }
        setCurrent(o);
        const look = o.kind === "look" ? lookById(o.id) : null;
        notice("new outfit", `Tally just changed your outfit to "${outfitLabel(o)}" (${look?.describe ?? "a whole new outfit"}). You did a little twirl`, "ooh, how do I look? I kind of love this one");
    };
    const isOn = (o) => current?.kind === o.kind && current.id === o.id;
    return (_jsxs("div", { children: [_jsx("p", { className: "hint", children: "Pick an outfit and she twirls into it. Colours change in memory only; her model file is never edited." }), _jsx("div", { className: "swatch-grid", children: LOOKS.map((l) => (_jsxs("button", { className: `swatch ${isOn({ kind: "look", id: l.id }) ? "on" : ""}`, disabled: busy, onClick: () => void wear({ kind: "look", id: l.id }), title: l.describe, children: [_jsx("i", { style: { background: l.swatch } }), _jsx("span", { children: l.name }), _jsx("small", { className: `tier tier-${l.tier}`, children: TIER[l.tier] })] }, l.id))) }), _jsx("h3", { children: "Outfit files" }), files.length ? (_jsx("div", { className: "swatch-grid", children: files.map((f) => (_jsxs("button", { className: `swatch ${isOn({ kind: "file", id: f }) ? "on" : ""}`, disabled: busy, onClick: () => void wear({ kind: "file", id: f }), children: [_jsx("i", { className: "file", children: "\uD83D\uDC57" }), _jsx("span", { children: outfitLabel({ kind: "file", id: f }) })] }, f))) })) : (_jsxs("p", { className: "hint", children: ["For whole new outfits, export your VRoid model once per outfit and put the files in ", _jsx("code", { children: "assets/avatars/outfits/" }), ". Only use clothing you made or that allows selling if NAMI will be sold."] })), msg && _jsx("p", { className: "hint warn", children: msg })] }));
}
function Moves({ stage }) {
    const [msg, setMsg] = useState("");
    const play = async (name) => {
        if (!stage)
            return;
        const r = await stage.perform({ type: "move", target: name });
        api.scene({ event: { type: "move", target: name, ok: r.ok, detail: r.detail } }).catch(() => { });
        setMsg(r.ok ? "" : r.detail);
    };
    return (_jsxs("div", { children: [_jsx("p", { className: "hint", children: "Ask her to dance in chat or on a call, or press a move. She also jumps for joy when she wins Neon Rally and sulks (briefly, playfully) when she loses." }), _jsx("div", { className: "move-grid", children: MOVE_NAMES.filter((m) => m !== "pet").map((m) => (_jsx("button", { className: "pill-btn ghost", onClick: () => void play(m), children: MOVE_LABELS[m] ?? m }, m))) }), _jsxs("p", { className: "hint", children: ["Hand-made versions: put ", _jsx("code", { children: "dance.vrma" }), ", ", _jsx("code", { children: "victory.vrma" }), "\u2026 in ", _jsx("code", { children: "assets/animations/" }), " and they replace the built-in moves."] }), msg && _jsx("p", { className: "hint warn", children: msg })] }));
}
function Decorate({ stage, notice, onDecorating }) {
    const [ui, setUi] = useState({ editing: stage?.decorating ?? false, placing: null, selected: null, message: "" });
    const [visit, setVisit] = useState(stage?.visit ?? null);
    const [earned, setEarned] = useState([]);
    useEffect(() => {
        if (!stage)
            return;
        stage.onDecorUi = setUi;
        stage.onVisit = setVisit;
        return () => { stage.onDecorUi = () => { }; stage.onVisit = () => { }; };
    }, [stage]);
    useEffect(() => { api.invites().then((r) => setEarned(r.earned)).catch(() => { }); }, []);
    if (!stage)
        return null;
    if (visit)
        return _jsx(Visiting, { stage: stage, visit: visit });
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
        return (_jsxs("div", { children: [_jsx("p", { className: "hint", children: "Place furniture in this room: click an item, then click the floor. Nothing can block where she walks. She can sit on beanbags and floor cushions, and her pet naps in a pet bed." }), _jsx("button", { className: "pill-btn", onClick: start, children: "Start decorating" }), _jsxs("p", { className: "hint", children: [stage.decor.items.length, " item", stage.decor.items.length === 1 ? "" : "s", " in this room."] }), _jsx(ShareRoom, { stage: stage, notice: notice }), _jsx(Invites, { earned: earned, setEarned: setEarned })] }));
    }
    return (_jsxs("div", { children: [_jsx("div", { className: "decor-grid", children: DECOR.map((d) => (_jsxs("button", { className: `swatch ${ui.placing === d.id ? "on" : ""}`, disabled: !canPlace(d.id, earned), title: canPlace(d.id, earned) ? d.name : "An invite gift: invite a friend and you both get it", onClick: () => stage.decorPick(ui.placing === d.id ? null : d.id), children: [_jsx("i", { className: "file", children: d.emoji }), _jsx("span", { children: d.name }), _jsx("small", { className: `tier tier-${d.tier}`, children: TIER[d.tier] })] }, d.id))) }), _jsx("p", { className: "hint decor-msg", children: ui.message || " " }), _jsxs("div", { className: "row", children: [_jsx("button", { className: "pill-btn ghost", onClick: () => stage.decorRotate(), disabled: !ui.placing && !ui.selected, children: "\u21BB turn" }), _jsx("button", { className: "pill-btn ghost", onClick: () => stage.decorRemove(), disabled: !ui.selected, children: "remove" }), _jsx("button", { className: "pill-btn ghost", onClick: () => stage.decorClear(), children: "clear room" }), _jsx("button", { className: "pill-btn", onClick: done, children: "done" })] })] }));
}
/** Share this room as a code, or open a friend's code (idea 6). */
function ShareRoom({ stage, notice }) {
    const [code, setCode] = useState("");
    const [short, setShort] = useState("");
    const [paste, setPaste] = useState("");
    const [msg, setMsg] = useState("");
    const room = stage.currentRoom;
    const make = async () => {
        setMsg("");
        try {
            const r = await api.roomCode(room);
            setCode(r.code);
            setShort("");
            if (!r.items)
                setMsg("This room has no decorations yet, so the code shows an empty room.");
        }
        catch (e) {
            setMsg(e.message);
        }
    };
    const copy = (text) => { navigator.clipboard?.writeText(text).then(() => setMsg("Copied.")).catch(() => setMsg("Select the code and copy it.")); };
    const makeShort = async () => {
        try {
            const r = await api.roomShort(room);
            setShort(r.short);
        }
        catch (e) {
            setMsg(e.message);
        }
    };
    const open = async () => {
        const c = extractCode(paste);
        if (!c) {
            setMsg("That doesn't look like a room code (they start with NAMI-).");
            return;
        }
        setMsg("Opening…");
        try {
            const r = await api.roomVisit(c);
            const v = await stage.visitRoom(r.room, r.items, r.missing);
            setMsg("");
            setPaste("");
            notice("visiting a friend's room", `Tally is showing you a friend's room from a room code (${v.items.length} items${v.missing.length ? `, ${v.missing.length} you two don't have yet` : ""}). React to it`, "ooh, a field trip! this room is so cute");
        }
        catch (e) {
            setMsg(e.message);
        }
    };
    return (_jsxs("div", { className: "share-room", children: [_jsx("h4", { children: "Share or visit a room" }), _jsx("p", { className: "hint", children: "A room code packs this room's decorations so a friend can visit a copy with their own Nami. Nothing about you is in it, just items and where they are." }), _jsx("div", { className: "row", children: _jsx("button", { className: "pill-btn ghost", onClick: () => void make(), children: "\uD83D\uDD17 get this room's code" }) }), code && (_jsxs("div", { className: "room-code", children: [_jsx("code", { children: code }), _jsxs("div", { className: "row", children: [_jsx("button", { className: "pill-btn ghost", onClick: () => copy(code), children: "copy" }), _jsx("button", { className: "pill-btn ghost", onClick: () => void makeShort(), children: "make a short code" })] }), short && _jsxs("p", { className: "hint", children: ["Short code: ", _jsx("code", { children: short }), " ", _jsx("button", { className: "link-btn", onClick: () => copy(short), children: "copy" })] })] })), _jsxs("label", { className: "field", children: ["Friend's code ", _jsx("input", { value: paste, maxLength: 600, placeholder: "NAMI-\u2026", onChange: (e) => setPaste(e.target.value) })] }), _jsx("button", { className: "pill-btn", onClick: () => void open(), disabled: !paste.trim(), children: "visit" }), msg && _jsx("p", { className: "hint", children: msg })] }));
}
/** While visiting a friend's room: what's here, "get this look", keep it or go home. */
function Visiting({ stage, visit }) {
    const [msg, setMsg] = useState("");
    const missing = visit.missing;
    const kinds = [...new Set(visit.items.map((i) => decorDef(i.kind)?.name ?? i.kind))];
    return (_jsxs("div", { className: "visiting", children: [_jsx("h4", { children: "\uD83C\uDFE0 Visiting a friend's room" }), visit.shownIn !== visit.room && _jsxs("p", { className: "hint", children: ["You don't have the room this code is for (", visit.room, "), so here's their layout in your room", visit.skipped ? `; ${visit.skipped} item${visit.skipped === 1 ? "" : "s"} didn't fit` : "", "."] }), _jsxs("p", { className: "hint", children: [visit.items.length ? `In here: ${kinds.join(", ")}.` : "No decorations you have in here.", " Nothing is saved while you visit."] }), missing.length > 0 && (_jsxs("div", { className: "get-look", children: [_jsx("p", { className: "hint", children: "The glowing gift boxes are things you don't have yet:" }), missing.map((m) => (_jsxs("div", { className: "row", children: [_jsxs("span", { children: ["\uD83C\uDF81 ", m.name] }), _jsx("button", { className: "pill-btn ghost", onClick: () => setMsg(getThisLook(m)), children: "get this look" })] }, m.id)))] })), _jsxs("div", { className: "row", children: [_jsx("button", { className: "pill-btn ghost", onClick: () => { const n = stage.keepVisit(); setMsg(`Saved: your ${visit.shownIn === "neon" ? "bedroom" : visit.shownIn} now has this layout (${n} items).`); }, title: "Replaces this room's decorations with the ones you see", children: "use this layout in my room" }), _jsx("button", { className: "pill-btn", onClick: () => void stage.endVisit(), children: "go home" })] }), msg && _jsx("p", { className: "hint", children: msg })] }));
}
/** Friend invites: both people get a cosmetic gift. Needs the NAMI website (not live yet). */
function Invites({ earned, setEarned }) {
    const [msg, setMsg] = useState("");
    const [invite, setInvite] = useState(null);
    const [code, setCode] = useState("");
    const create = async () => {
        try {
            setInvite(await api.inviteCreate());
            setMsg("");
        }
        catch (e) {
            setMsg(e.message);
        }
    };
    const redeem = async () => {
        try {
            const r = await api.inviteRedeem(code.trim());
            setEarned(r.earned);
            setMsg(r.new.length ? "Gift unlocked: the best friends poster is in your Decorate list." : "That invite worked, but there was no new gift.");
        }
        catch (e) {
            setMsg(e.message);
        }
    };
    return (_jsxs("div", { className: "invites", children: [_jsx("h4", { children: "Invite a friend" }), _jsxs("p", { className: "hint", children: ["When a friend joins NAMI with your invite, you both get the best friends poster for your rooms. It's only decoration: it never changes how Nami feels about you.", earned.includes("friend_poster") ? " You have it already!" : ""] }), _jsx("div", { className: "row", children: _jsx("button", { className: "pill-btn ghost", onClick: () => void create(), children: "\uD83D\uDC8C make an invite" }) }), invite && _jsxs("p", { className: "hint", children: ["Invite code ", _jsx("code", { children: invite.code }), invite.link && _jsxs(_Fragment, { children: [" \u00B7 ", _jsx("a", { href: invite.link, target: "_blank", rel: "noreferrer", children: "link" })] })] }), _jsxs("label", { className: "field", children: ["Got an invite? ", _jsx("input", { value: code, maxLength: 20, onChange: (e) => setCode(e.target.value) })] }), _jsx("button", { className: "pill-btn ghost", onClick: () => void redeem(), disabled: !code.trim(), children: "use invite" }), msg && _jsx("p", { className: "hint", children: msg })] }));
}
function PetTab({ stage, notice }) {
    const saved = savedPet();
    const [kind, setKind] = useState(saved?.kind ?? "none");
    const [color, setColor] = useState(saved?.color ?? "orange");
    const [name, setName] = useState(saved?.name ?? "Mochi");
    const [msg, setMsg] = useState("");
    const kindDef = PET_KINDS.find((k) => k.id === kind);
    const apply = () => {
        if (!stage)
            return;
        if (kind === "none") {
            savePet(null);
            stage.setPet(null);
            setMsg("No pet in the room now.");
            return;
        }
        const cfg = { kind, name: cleanPetName(name), color: kindDef?.colors.some((c) => c.id === color) ? color : kindDef.colors[0].id };
        const before = savedPet();
        savePet(cfg);
        stage.setPet(cfg);
        setName(cfg.name);
        setMsg(`${cfg.name} is in the room.`);
        const what = cfg.kind === "cat" ? "cat" : "little robot";
        if (!before || before.kind !== cfg.kind)
            notice("new pet", `A ${what} named ${cfg.name} just joined you in your room`, `hi ${cfg.name}! welcome home, little one`);
        else if (before.name !== cfg.name)
            notice("pet renamed", `Tally renamed your ${what} to ${cfg.name}`, `${cfg.name}... yeah, that suits you`);
    };
    const pet = async () => {
        if (!stage)
            return;
        const r = await stage.perform({ type: "pet", target: "none" });
        api.scene({ event: { type: "pet", target: "none", ok: r.ok, detail: r.detail } }).catch(() => { });
        setMsg(r.ok ? "" : r.detail);
    };
    return (_jsxs("div", { children: [_jsx("p", { className: "hint", children: "A pet lives in her room: it wanders, naps, follows her around and comes over to be petted. Pets never get hungry, sick or sad, even if you're away for a long time." }), _jsxs("div", { className: "row", children: [PET_KINDS.map((k) => (_jsxs("button", { className: `pill-btn ${kind === k.id ? "" : "ghost"}`, onClick: () => { setKind(k.id); setColor(k.colors[0].id); }, children: [k.emoji, " ", k.name] }, k.id))), _jsx("button", { className: `pill-btn ${kind === "none" ? "" : "ghost"}`, onClick: () => setKind("none"), children: "no pet" })] }), kindDef && (_jsxs(_Fragment, { children: [_jsx("div", { className: "row", children: kindDef.colors.map((c) => (_jsxs("button", { className: `swatch small ${color === c.id ? "on" : ""}`, onClick: () => setColor(c.id), title: c.name, children: [_jsx("i", { style: { background: c.hex } }), _jsx("span", { children: c.name })] }, c.id))) }), _jsxs("label", { className: "field", children: ["Name ", _jsx("input", { value: name, maxLength: 20, onChange: (e) => setName(e.target.value) })] })] })), _jsxs("div", { className: "row", children: [_jsx("button", { className: "pill-btn", onClick: apply, children: "save" }), stage?.pet && _jsxs("button", { className: "pill-btn ghost", onClick: () => void pet(), children: ["\uD83D\uDC3E ask her to pet ", stage.pet.name] })] }), msg && _jsx("p", { className: "hint", children: msg })] }));
}
