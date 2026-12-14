/**
 * Reminders that ring in Nami's voice, the study buddy timer, and music in her
 * room. One hook so App.tsx only needs a button and a drawer.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { everydayApi } from "./api";
import { Chime } from "./chime";
import { LINES, OFF, pause as pauseF, pick, resume as resumeF, startFocus, tick } from "./focus";
import { MusicPlayer } from "./music";
import { stationById } from "./stations";
const FOCUS_KEY = "nami.focus";
const POLL_MS = 5000;
function ringLine(r) {
    const hm = r.due_local.slice(11);
    if (r.kind === "alarm") {
        return r.text === "wake up"
            ? pick([`good morning! it's ${hm}, time to wake up. come on, sleepyhead`,
                `wakey wakey! it's ${hm}. I'm not stopping until you're up`])
            : `alarm! it's ${hm}: ${r.text}`;
    }
    return pick([`hey! it's ${hm}, you wanted me to remind you: ${r.text}`,
        `reminder time! ${r.text}. you asked me to tell you at ${hm}`,
        `psst, ${r.text}! that's your ${hm} reminder`]);
}
function notify(title, body) {
    try {
        if (typeof Notification === "undefined")
            return;
        if (Notification.permission === "granted")
            new Notification(title, { body, tag: `nami-${body}` });
    }
    catch { /* not supported here */ }
}
export function askNotifications() {
    try {
        if (typeof Notification !== "undefined" && Notification.permission === "default")
            void Notification.requestPermission();
    }
    catch { /* ignore */ }
}
export function useEveryday(d) {
    const deps = useRef(d);
    deps.current = d;
    const chime = useRef(new Chime());
    const handled = useRef(new Set());
    // ---- reminders ----------------------------------------------------------------
    const [upcoming, setUpcoming] = useState([]);
    const [ringing, setRinging] = useState([]);
    const [remError, setRemError] = useState(null);
    const apply = useCallback((v) => {
        setUpcoming(v.upcoming.filter((r) => r.status === "pending"));
        setRinging(v.ringing);
        for (const r of v.ringing) {
            if (handled.current.has(r.id))
                continue;
            handled.current.add(r.id);
            everydayApi.seen(r.id).catch(() => { });
            notify(r.kind === "alarm" ? "⏰ Nami" : "Nami", r.text);
            if (r.kind === "alarm")
                chime.current.startAlarm();
            else
                chime.current.ding();
            const st = deps.current.stage.current;
            st?.director.playGesture("wave", { force: true });
            setTimeout(() => deps.current.say(ringLine(r), { emotion: "excited", intensity: 0.7, gesture: "wave" }), 900);
        }
        if (!v.ringing.some((r) => r.kind === "alarm"))
            chime.current.stopAlarm();
    }, []);
    const refresh = useCallback(async () => {
        try {
            apply(await everydayApi.reminders());
            setRemError(null);
        }
        catch (e) {
            setRemError(e.message);
        }
    }, [apply]);
    useEffect(() => {
        void refresh();
        const id = setInterval(() => void refresh(), POLL_MS);
        const vis = () => { if (!document.hidden)
            void refresh(); };
        document.addEventListener("visibilitychange", vis);
        return () => { clearInterval(id); document.removeEventListener("visibilitychange", vis); chime.current.stopAlarm(); };
    }, [refresh]);
    const finish = useCallback(async (id, action, min = 5) => {
        try {
            apply(await everydayApi.finish(id, action, min));
            handled.current.delete(id); // a snoozed one may ring again
            if (action === "snooze")
                deps.current.say(pick([`okay, ${min} more minutes. I'll be back`, `fiiine, snoozing for ${min}`]));
        }
        catch (e) {
            setRemError(e.message);
        }
    }, [apply]);
    const addReminder = useCallback(async (r) => {
        chime.current.unlock();
        askNotifications();
        try {
            const v = await everydayApi.addReminder(r);
            apply(v);
            setRemError(null);
            return v.reminder;
        }
        catch (e) {
            setRemError(e.message);
            return null;
        }
    }, [apply]);
    // ---- music ----------------------------------------------------------------------
    const player = useRef(null);
    const [now, setNow] = useState(null);
    const [vocal, setVocalState] = useState(() => {
        const v = localStorage.getItem("nami.vocal");
        return v === "off" || v === "sing" ? v : "hum";
    });
    const [lyric, setLyric] = useState(null);
    const [volume, setVolumeState] = useState(0.5);
    const [musicError, setMusicError] = useState(null);
    const getPlayer = () => {
        if (!player.current) {
            player.current = new MusicPlayer();
            player.current.volume = volume;
            player.current.onEnded = () => { setNow(null); deps.current.stage.current?.setDance(null); everydayApi.music({ playing: false }).catch(() => { }); };
        }
        return player.current;
    };
    const startDance = useCallback(() => {
        const p = player.current, st = deps.current.stage.current;
        if (!p || !st)
            return;
        st.setDance(() => {
            const c = p.clock();
            st.hum = p.humLevel();
            st.sing = p.singMouth();
            return { phase: c.phase, beat: c.beat, energy: c.confidence };
        });
    }, []);
    const report = (n, v) => everydayApi.music(n ? { playing: true, title: n.title, source: n.source, bpm: n.bpm,
        humming: v === "hum" && n.source === "station", singing: v === "sing" && n.source === "station" }
        : { playing: false }).catch(() => { });
    const playStation = useCallback((st) => {
        setMusicError(null);
        try {
            const p = getPlayer();
            p.vocal = vocal;
            p.playStation(st);
            setNow({ ...p.now });
            startDance();
            report(p.now, vocal);
        }
        catch (e) {
            setMusicError(e.message);
        }
    }, [vocal, startDance]);
    const playFile = useCallback(async (f) => {
        setMusicError(null);
        try {
            const p = getPlayer();
            await p.playFile(f);
            setNow({ ...p.now });
            startDance();
            report(p.now, "off");
        }
        catch (e) {
            setMusicError(`couldn't play that file: ${e.message}`);
        }
    }, [startDance]);
    const stopMusic = useCallback(() => {
        player.current?.stop();
        setNow(null);
        deps.current.stage.current?.setDance(null);
        report(null, "off");
    }, []);
    /** Off / hum / sing (sing = her own lyrics on the radio; song files never get words). */
    const setVocal = (v) => {
        setVocalState(v);
        localStorage.setItem("nami.vocal", v);
        if (player.current)
            player.current.vocal = v;
        if (player.current?.now)
            report(player.current.now, v);
    };
    // the words on screen follow her voice
    useEffect(() => {
        if (!now || now.source !== "station" || vocal !== "sing") {
            setLyric(null);
            return;
        }
        let last = "";
        const id = setInterval(() => {
            const l = player.current?.lyric() ?? null;
            const key = l ? `${l.line}:${l.index}:${l.words.map((w) => w.text).join("")}` : "";
            if (key !== last) {
                last = key;
                setLyric(l);
            }
        }, 80);
        return () => { clearInterval(id); setLyric(null); };
    }, [now, vocal]);
    const setVolume = (v) => { setVolumeState(v); player.current?.setVolume(v); };
    // keep the shown BPM fresh for files (the beat tracker learns it)
    useEffect(() => {
        if (!now || now.source !== "file")
            return;
        const id = setInterval(() => {
            const n = player.current?.now;
            if (n && n.bpm !== now.bpm) {
                setNow({ ...n });
                report(n, "off");
            }
        }, 3000);
        return () => clearInterval(id);
    }, [now]);
    useEffect(() => () => { player.current?.dispose(); }, []);
    // ---- study buddy ---------------------------------------------------------------
    const [focus, setFocus] = useState(() => {
        try {
            return { ...OFF, ...JSON.parse(localStorage.getItem(FOCUS_KEY) ?? "null") };
        }
        catch {
            return OFF;
        }
    });
    const focusRef = useRef(focus);
    focusRef.current = focus;
    const [stats, setStats] = useState(null);
    const [focusMusic, setFocusMusic] = useState(() => localStorage.getItem("nami.focusMusic") ?? "cozy-rain");
    const [, setTick] = useState(0);
    const saveFocus = (s) => {
        setFocus(s);
        focusRef.current = s;
        localStorage.setItem(FOCUS_KEY, JSON.stringify(s));
    };
    const reportFocus = (s, completed) => everydayApi.setFocus({
        phase: s.phase === "done" ? "off" : s.phase, ends_at: s.phase === "off" || s.phase === "done" ? null : s.endsAt / 1000,
        task: s.task, nudge: s.nudge, round: s.round, rounds: s.plan.rounds, completed_minutes: completed,
    }).then((r) => setStats(r.stats)).catch(() => { });
    useEffect(() => { everydayApi.focus().then((r) => setStats(r.stats)).catch(() => { }); }, []);
    /** Her line for a moment: an AI line when a model is set up, else a canned one. */
    const speakMoment = useCallback(async (kind, detail, fallback) => {
        let line = fallback;
        if (!deps.current.offline) {
            try {
                const m = await api.gameMoment({ game: "room", kind, detail, session_id: deps.current.sessionId });
                if (m.line)
                    line = m.line;
            }
            catch { /* offline or over budget: canned line */ }
        }
        deps.current.say(line, { emotion: "happy", intensity: 0.6, gesture: kind.includes("break") || kind.includes("done") ? "wave" : "nod" });
    }, []);
    const onFocusEvent = useCallback((e, s) => {
        chime.current.ding(e.type === "focus_start" ? [659.3, 523.3] : [523.3, 659.3, 784]);
        const what = s.task ? ` on ${s.task}` : "";
        if (e.type === "break_start") {
            notify("Nami", `Break time! ${e.minutes} minutes.`);
            reportFocus(s, e.focusedMin);
            void speakMoment("focus break", `Tally just finished focus round ${e.round} of ${s.plan.rounds}${what} (${Math.round(e.focusedMin)} minutes). Now a ${e.minutes}-minute break. Cheer them on and suggest a quick stretch or water, one short line.`, pick(LINES.break));
        }
        else if (e.type === "focus_start") {
            notify("Nami", `Round ${e.round}: back to focus.`);
            reportFocus(s);
            void speakMoment("focus again", `The break is over; Tally starts focus round ${e.round} of ${s.plan.rounds}${what}. One short encouraging line, then you go quiet.`, pick(LINES.back, { n: e.round }));
        }
        else {
            notify("Nami", "Focus session done!");
            reportFocus(s, e.focusedMin);
            const total = Math.round((e.rounds - 1) * s.plan.work + e.focusedMin);
            void speakMoment("focus done", `Tally finished the whole focus session${what}: ${e.rounds} rounds. Celebrate, one or two short lines.`, pick(LINES.done, { m: total }));
            void deps.current.runAction({ type: "stand", target: "none" }).catch(() => { });
            if (player.current?.now?.source === "station" && player.current.now.stationId === focusMusic)
                stopMusic();
        }
    }, [speakMoment, focusMusic, stopMusic]);
    // she sits still and leans over her desk while Tally focuses (break: back to normal)
    useEffect(() => { deps.current.stage.current?.setStudy(focus.phase === "focus" && focus.pausedLeft === null); }, [focus.phase, focus.pausedLeft]);
    useEffect(() => {
        const id = setInterval(() => {
            const s = focusRef.current;
            if (s.phase === "off" || s.phase === "done")
                return;
            const r = tick(s, Date.now());
            if (r.event) {
                saveFocus(r.state);
                onFocusEvent(r.event, r.state);
            }
            setTick((x) => x + 1);
        }, 1000);
        return () => clearInterval(id);
    }, [onFocusEvent]);
    const start = useCallback((plan, task, nudge) => {
        chime.current.unlock();
        askNotifications();
        const s = startFocus(plan, Date.now(), task, nudge);
        saveFocus(s);
        reportFocus(s);
        void deps.current.runAction({ type: "sit", target: "chair" }).catch(() => { }); // she studies at her desk
        deps.current.say(pick(LINES.start), { emotion: "happy", intensity: 0.5, gesture: "nod" });
        const st = stationById(focusMusic);
        if (st && !player.current?.now)
            playStation(st);
    }, [focusMusic, playStation]);
    const skip = () => { const r = tick(focusRef.current, Date.now(), true); saveFocus(r.state); if (r.event)
        onFocusEvent(r.event, r.state); };
    const pauseFocus = () => saveFocus(pauseF(focusRef.current, Date.now()));
    const resumeFocus = () => saveFocus(resumeF(focusRef.current, Date.now()));
    const stopFocus = () => {
        const s = focusRef.current;
        const done = s.phase === "focus" ? (Date.now() - s.startedAt) / 60000 : 0;
        saveFocus(OFF);
        reportFocus(OFF, done >= 1 ? Math.round(done * 10) / 10 : undefined);
        if (player.current?.now?.stationId === focusMusic)
            stopMusic();
    };
    const chooseFocusMusic = (id) => { setFocusMusic(id); localStorage.setItem("nami.focusMusic", id); };
    return {
        upcoming, ringing, remError, finish, addReminder, refreshReminders: refresh,
        now, vocal, setVocal, lyric, volume, setVolume, playStation, playFile, stopMusic, musicError,
        focus, stats, start, skip, pauseFocus, resumeFocus, stopFocus, focusMusic, chooseFocusMusic,
    };
}
