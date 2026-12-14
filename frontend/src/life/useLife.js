/**
 * Her life on screen: mood on her face and body, holiday decorations in the room,
 * and her daily routine when nobody's talking to her. Polls /api/life once a minute.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { lifeApi } from "./lifeApi";
import { IDLE_BEFORE_ROUTINE_MS, routineMove } from "./routine";
const POLL_MS = 60_000;
/** `activity` changes whenever something happens (a message, a call phase, a game): it resets the idle timer. */
export function useLife(stage, busy, activity) {
    const [life, setLife] = useState(null);
    const lastActive = useRef(Date.now());
    const lastBlock = useRef("");
    const moving = useRef(false);
    useEffect(() => { lastActive.current = Date.now(); }, [activity, busy]);
    const refresh = useCallback(async () => {
        try {
            const s = await lifeApi.status();
            setLife(s);
            return s;
        }
        catch {
            return null;
        } // backend restarting or older: try again next minute
    }, []);
    const tick = useCallback(async () => {
        const s = await refresh();
        const st = stage.current;
        if (!s || !st)
            return;
        st.director.setMood(s.mood.id);
        st.setDecorations(s.decor, s.story?.props ?? []);
        // routine: only after a quiet spell, and only once per time block (she won't fight you if you move her)
        const key = `${s.routine.start}-${s.routine.activity}-${st.currentRoom}`;
        if (busy || moving.current || Date.now() - lastActive.current < IDLE_BEFORE_ROUTINE_MS || key === lastBlock.current)
            return;
        try {
            const where = await lifeApi.scene();
            if (where.walking || where.playing)
                return;
            const a = routineMove(s.routine, where);
            if (!a) {
                lastBlock.current = key;
                return;
            }
            moving.current = true;
            const res = await st.perform(a).catch((e) => ({ ok: false, detail: String(e) }));
            api.scene({ event: { type: a.type, target: a.target, ok: res.ok, detail: `daily routine (${s.routine.label}): ${res.detail}` } }).catch(() => { });
            // stand-then-walk takes two ticks; anything else is done for this block
            if (a.type !== "stand" || !res.ok)
                lastBlock.current = key;
        }
        catch { /* try next tick */ }
        finally {
            moving.current = false;
        }
    }, [busy, refresh, stage]);
    useEffect(() => {
        void tick();
        const id = window.setInterval(() => void tick(), POLL_MS);
        return () => window.clearInterval(id);
    }, [tick]);
    return { life, setLife, refresh };
}
