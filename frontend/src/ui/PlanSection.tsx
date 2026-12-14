/**
 * Settings → NAMI plan: enter the licence key from the website to use the Plus / Gamer
 * cloud brain. The backend keeps the key; this screen only ever sees its last four characters.
 */
import { useEffect, useState } from "react";
import { call, post } from "../lib/api";

export interface PlanStatus {
  ok: boolean; error?: string; tier?: string | null; status?: string | null;
  messages_used?: number | null; messages_cap?: number | null; renews_at?: string | null; owns_app?: boolean | null;
  period?: string | null; allowance_used_pct?: number | null; today_used_pct?: number | null;
  chat_messages_left?: number | null; voice_minutes_left?: number | null; resets_on?: string | null;
  warning?: "none" | "low" | "out" | null;
}
export interface LicenseView { set: boolean; key_hint: string | null; cloud_url: string | null; active_brain: boolean; plan?: PlanStatus }

const TIER_NAMES: Record<string, string> = { free: "Free", plus: "Plus", gamer: "Gamer" };

export function planSummary(v: LicenseView | null): string {
  if (!v) return "Checking…";
  if (!v.set && !v.cloud_url) return "NAMI plans are coming soon. For now Nami uses the free offline brain or your own AI key.";
  if (!v.set) return "No plan. NAMI uses your own AI key or the free mode.";
  const p = v.plan;
  if (!p?.ok) return `Key ${v.key_hint}: ${p?.error ?? "couldn't check the plan"}`;
  const name = TIER_NAMES[p.tier ?? ""] ?? "No active plan";
  const state = p.status && p.status !== "active" ? ` (${p.status})` : "";
  if (p.chat_messages_left != null && p.tier && p.tier !== "free") {
    // left, not used, and never in dollars: what the player can still do
    return `${name}${state} · about ${p.chat_messages_left} messages left this month` +
      ` · up to ${p.voice_minutes_left ?? 0} voice minutes today` + (p.resets_on ? ` · resets ${p.resets_on}` : "");
  }
  const used = p.messages_cap ? ` · ${p.messages_used ?? 0} of ${p.messages_cap} messages this month` : "";
  return `${name}${state}${used}`;
}

/** The running-low / used-up note, or null. Shown in Settings, and once in the chat per month. */
export function planWarning(p: PlanStatus | undefined | null): string | null {
  if (!p?.ok || !p.tier || p.tier === "free") return null;
  if (p.warning === "out")
    return `Your plan's AI allowance is used up for this month. Nami switches to the free brain until ${p.resets_on ?? "it resets"}.`;
  if (p.warning === "low")
    return `Your plan is running low (${p.allowance_used_pct ?? 80}% used this month). When it runs out, Nami switches to the free brain until ${p.resets_on ?? "it resets"}.`;
  return null;
}

/** Warn in the chat once per month and level: returns the localStorage mark to store, or null. */
export function warnMark(p: PlanStatus | undefined | null, last: string | null): string | null {
  if (!planWarning(p)) return null;
  const mark = `${p?.period ?? ""}:${p?.warning}`;
  return mark === last ? null : mark;
}

export function PlanSection(props: { onChanged?: () => void }) {
  const [view, setView] = useState<LicenseView | null>(null);
  const [key, setKey] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { call<LicenseView>("/api/license").then(setView).catch(() => {}); }, []);

  const save = async () => {
    setErr(null);
    try { setView(await post<LicenseView>("/api/license", { key })); setKey(""); props.onChanged?.(); }
    catch (e) { setErr((e as Error).message); }
  };
  const remove = async () => {
    try { setView(await call<LicenseView>("/api/license", { method: "DELETE" })); props.onChanged?.(); }
    catch (e) { setErr((e as Error).message); }
  };

  return (
    <section>
      <h3>NAMI plan</h3>
      <p className="hint">{planSummary(view)}</p>
      {planWarning(view?.plan) && <p className="hint warn">{planWarning(view?.plan)}</p>}
      {view && !view.set && !view.cloud_url ? null : view?.set ? (
        <button className="pill-btn" onClick={remove}>Remove key from this PC</button>
      ) : (
        <>
          <input value={key} placeholder="NAMI-XXXX-XXXX-XXXX-XXXX" onChange={(e) => setKey(e.target.value)} />
          <button className="pill-btn" disabled={!key.trim()} onClick={save}>Use this key</button>
        </>
      )}
      {err && <p className="hint">{err}</p>}
      <p className="hint">Plus and Gamer give Nami a cloud brain without your own AI key. Your key is
        on the page you saw after buying, and on <code>{view?.cloud_url ?? "the NAMI website"}</code>/account.</p>
    </section>
  );
}
