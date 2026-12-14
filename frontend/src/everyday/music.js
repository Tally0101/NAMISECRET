/**
 * Music in Nami's room: the built-in stations (composed live by stations.ts,
 * played by the small synths below) or a song file Tally picks from their PC
 * (played locally, never uploaded). Gives the avatar a beat clock to dance to
 * and a hum level for her mouth when she hums along. In sing mode she sings
 * her own lyrics (lyrics.ts) with a small formant voice synth.
 *
 * Light on purpose (a few oscillators at a time, no samples, no reverb
 * convolver) so it runs next to the 3D view on integrated graphics.
 */
import { BeatTracker } from "./beat";
import { composeBar, midiToHz } from "./stations";
import { FORMANTS, lineAt, mouthFor, vocalBar } from "./lyrics";
const LOOKAHEAD = 0.12; // seconds of notes scheduled ahead
const TICK_MS = 30;
export class MusicPlayer {
    ctx = null;
    master;
    music;
    humBus;
    echo;
    noise;
    texture = null;
    timer = null;
    station = null;
    seed = 1;
    startAt = 0;
    nextStep = 0; // absolute 16th-note counter
    nextTime = 0;
    humNotes = [];
    sung = [];
    lastVoxEnd = 0;
    lastVoxHz = 0;
    audio = null;
    fileSrc = null;
    analyser = null;
    bins = null;
    tracker = null;
    fileUrl = null;
    now = null;
    vocal = "hum";
    get humming() { return this.vocal !== "off"; }
    volume = 0.6;
    onEnded = () => { };
    init() {
        if (this.ctx)
            return this.ctx;
        const ctx = new AudioContext();
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = this.volume;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        this.master.connect(comp).connect(ctx.destination);
        this.music = ctx.createGain();
        this.music.connect(this.master);
        this.humBus = ctx.createGain();
        this.humBus.gain.value = 0.5;
        this.humBus.connect(this.master);
        // one cheap feedback echo for pads and keys
        this.echo = ctx.createDelay(1);
        const fb = ctx.createGain();
        fb.gain.value = 0.28;
        const wet = ctx.createGain();
        wet.gain.value = 0.25;
        const tone = ctx.createBiquadFilter();
        tone.type = "lowpass";
        tone.frequency.value = 2200;
        this.echo.connect(tone).connect(fb).connect(this.echo);
        tone.connect(wet).connect(this.music);
        // two seconds of white noise for drums, vinyl and rain
        this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < d.length; i++)
            d[i] = Math.random() * 2 - 1;
        return ctx;
    }
    setVolume(v) {
        this.volume = Math.max(0, Math.min(1, v));
        if (this.ctx)
            this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
    /** Play a built-in station (call from a click: browsers need a user gesture to start audio). */
    playStation(st) {
        this.stop();
        const ctx = this.init();
        void ctx.resume();
        this.station = st;
        this.seed = 1 + Math.floor(Math.random() * 1000);
        this.startAt = ctx.currentTime + 0.4; // after the stop() fade
        this.nextStep = 0;
        this.nextTime = this.startAt;
        this.echo.delayTime.value = (60 / st.bpm) * 0.75;
        this.startTexture(st.texture);
        this.timer = setInterval(() => this.schedule(), TICK_MS);
        this.schedule();
        this.now = { title: st.name, source: "station", bpm: st.bpm, stationId: st.id };
    }
    /** Play a song file from Tally's PC (stays on this PC). */
    async playFile(file) {
        this.stop();
        const ctx = this.init();
        void ctx.resume();
        this.fileUrl = URL.createObjectURL(file);
        const el = new Audio(this.fileUrl);
        el.onended = () => { this.stop(); this.onEnded(); };
        this.audio = el;
        this.fileSrc = ctx.createMediaElementSource(el);
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.analyser.smoothingTimeConstant = 0.2;
        this.bins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
        this.fileSrc.connect(this.analyser);
        this.fileSrc.connect(this.music);
        this.tracker = new BeatTracker();
        await el.play();
        this.now = { title: file.name.replace(/\.[^.]+$/, "").slice(0, 80), source: "file", bpm: 0 };
    }
    get playing() { return this.now !== null; }
    stop() {
        if (this.timer)
            clearInterval(this.timer);
        this.timer = null;
        this.station = null;
        this.texture?.stop();
        this.texture = null;
        this.humNotes = [];
        this.sung = [];
        if (this.audio) {
            this.audio.onended = null;
            this.audio.pause();
            this.audio.src = "";
        }
        this.audio = null;
        this.fileSrc?.disconnect();
        this.fileSrc = null;
        this.analyser = null;
        this.tracker = null;
        if (this.fileUrl)
            URL.revokeObjectURL(this.fileUrl);
        this.fileUrl = null;
        this.now = null;
        // let notes already scheduled ring out quietly instead of cutting mid-note
        if (this.ctx) {
            const g = this.music.gain;
            g.cancelScheduledValues(this.ctx.currentTime);
            g.setValueAtTime(g.value, this.ctx.currentTime);
            g.linearRampToValueAtTime(0, this.ctx.currentTime + 0.3);
            g.setValueAtTime(1, this.ctx.currentTime + 0.35);
        }
    }
    dispose() {
        this.stop();
        void this.ctx?.close();
        this.ctx = null;
    }
    /** Where the beat is right now (for dancing) and how sure we are (0..1). */
    clock() {
        const ctx = this.ctx;
        if (!ctx || !this.now)
            return { phase: 0, beat: 0, confidence: 0, bpm: 0 };
        if (this.station) {
            const x = Math.max(0, (ctx.currentTime - this.startAt) * this.station.bpm / 60);
            return { phase: x % 1, beat: Math.floor(x), confidence: 1, bpm: this.station.bpm };
        }
        if (this.analyser && this.bins && this.tracker && this.audio) {
            this.analyser.getByteFrequencyData(this.bins);
            // bass band: roughly 40-180 Hz
            const hzPerBin = ctx.sampleRate / this.analyser.fftSize;
            const lo = Math.max(1, Math.floor(40 / hzPerBin)), hi = Math.ceil(180 / hzPerBin);
            let sum = 0;
            for (let i = lo; i <= hi; i++)
                sum += this.bins[i];
            const t = this.audio.currentTime;
            this.tracker.feed(t, sum / ((hi - lo + 1) * 255));
            const b = this.tracker.at(t);
            if (this.now && b.confidence > 0.3)
                this.now.bpm = b.bpm;
            return b;
        }
        return { phase: 0, beat: 0, confidence: 0, bpm: 0 };
    }
    /** 0..1: how much she's humming right now (drives a small round mouth). */
    humLevel() {
        const ctx = this.ctx;
        if (!ctx || !this.humming)
            return 0;
        const t = ctx.currentTime;
        this.humNotes = this.humNotes.filter((h) => h.off > t - 0.2);
        return this.humNotes.some((h) => t >= h.on && t <= h.off) ? 1 : 0;
    }
    /** Sing mode: the mouth shape for the syllable she's on (null = not singing right now). */
    singMouth() {
        const n = this.current();
        if (!n)
            return null;
        const t = this.ctx.currentTime;
        // close a little at the very start (consonant) and let the held note relax
        const into = (t - n.on) / Math.max(0.05, n.off - n.on);
        const level = n.v.syl.onset !== "none" && t - n.on < 0.04 ? 0.35 : into > 0.85 ? 0.7 : 1;
        return mouthFor(n.v.syl.vowel, level);
    }
    /** Sing mode: the lyric line she's on and which syllable (null between lines). */
    lyric() {
        const ctx = this.ctx;
        if (!ctx || this.vocal !== "sing")
            return null;
        const t = ctx.currentTime;
        this.sung = this.sung.filter((s) => s.off > t - 1.5);
        const cur = this.current();
        if (cur)
            return { words: cur.words, index: cur.v.index, line: cur.v.line };
        // keep the line up through short gaps between syllables
        const past = this.sung.filter((s) => s.on <= t && t - s.off < 0.9).pop();
        return past ? { words: past.words, index: past.v.index, line: past.v.line } : null;
    }
    current() {
        const ctx = this.ctx;
        if (!ctx || this.vocal !== "sing")
            return null;
        const t = ctx.currentTime;
        return this.sung.find((s) => t >= s.on && t <= s.off) ?? null;
    }
    // ---- station playback --------------------------------------------------------
    schedule() {
        const ctx = this.ctx, st = this.station;
        if (!ctx || !st)
            return;
        const stepDur = 60 / st.bpm / 4;
        while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
            const bar = Math.floor(this.nextStep / 16), step = this.nextStep % 16;
            if (step === 0) {
                this.pendingBar = composeBar(st, bar, this.seed);
                this.pendingVox = this.vocal === "sing" ? vocalBar(st, bar, this.seed) : [];
            }
            const swing = step % 2 === 1 ? st.swing * stepDur : 0;
            for (const e of this.pendingBar)
                if (e.step === step)
                    this.play(e, this.nextTime + swing, stepDur, st);
            for (const v of this.pendingVox)
                if (v.step === step)
                    this.sing(v, this.nextTime + swing, v.len * stepDur, st, bar);
            this.nextStep++;
            this.nextTime += stepDur;
        }
    }
    pendingBar = [];
    pendingVox = [];
    play(e, t, stepDur, st) {
        const ctx = this.ctx;
        const dur = e.len * stepDur;
        switch (e.inst) {
            case "kick": {
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.frequency.setValueAtTime(st.drums === "chip" ? 160 : 120, t);
                o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
                g.gain.setValueAtTime(e.vel, t);
                g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
                o.connect(g).connect(this.music);
                o.start(t);
                o.stop(t + 0.32);
                break;
            }
            case "snare":
            case "hat": {
                const src = ctx.createBufferSource();
                src.buffer = this.noise;
                const f = ctx.createBiquadFilter();
                f.type = e.inst === "hat" ? "highpass" : "bandpass";
                f.frequency.value = e.inst === "hat" ? 7000 : st.drums === "lofi" ? 1400 : 1900;
                const g = ctx.createGain();
                const len = e.inst === "hat" ? 0.04 : st.drums === "synthwave" ? 0.22 : 0.14;
                g.gain.setValueAtTime(e.vel * (e.inst === "hat" ? 0.5 : 0.8), t);
                g.gain.exponentialRampToValueAtTime(0.001, t + len);
                src.connect(f).connect(g).connect(this.music);
                if (e.inst === "snare" && st.drums === "synthwave")
                    g.connect(this.echo);
                src.start(t, Math.random() * 1.5);
                src.stop(t + len + 0.02);
                break;
            }
            case "bass":
                this.tone(st.bassWave, e.note, t, dur, e.vel * 0.45, 500, 0.01, false);
                break;
            case "keys":
                this.tone(st.drums === "chip" ? "square" : "triangle", e.note, t, dur, e.vel * 0.22, st.drums === "chip" ? 3000 : 1800, 0.01, true);
                break;
            case "pad":
                this.tone("sawtooth", e.note, t, dur, e.vel * 0.12, 1100, 0.4, true, 6);
                break;
            case "lead": {
                // while she sings, the lead steps back so the words come through
                const under = e.hum && this.vocal === "sing" ? 0.35 : 1;
                this.tone(st.leadWave, e.note, t, dur, under * e.vel * (st.leadWave === "sine" ? 0.35 : 0.16), st.leadWave === "square" ? 2600 : 2000, 0.02, true);
                if (e.hum && this.vocal === "hum")
                    this.hum(e.note, t, dur);
                break;
            }
        }
    }
    tone(wave, note, t, dur, vel, cutoff, attack, echo, detune = 0) {
        const ctx = this.ctx;
        const g = ctx.createGain();
        const f = ctx.createBiquadFilter();
        f.type = "lowpass";
        f.frequency.value = cutoff;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vel, t + attack);
        g.gain.setTargetAtTime(0.0001, t + Math.max(attack, dur * 0.6), dur * 0.25 + 0.05);
        f.connect(g).connect(this.music);
        if (echo)
            g.connect(this.echo);
        const oscs = detune ? [-detune, detune] : [0];
        for (const d of oscs) {
            const o = ctx.createOscillator();
            o.type = wave;
            o.frequency.value = midiToHz(note);
            o.detune.value = d;
            o.connect(f);
            o.start(t);
            o.stop(t + dur + 0.6);
        }
    }
    /** Nami's hum: a soft "mm/oo" voice (buzz through two vowel formants) with a little vibrato. */
    hum(note, t, dur) {
        const ctx = this.ctx;
        while (note > 79)
            note -= 12; // into her range
        while (note < 57)
            note += 12;
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = midiToHz(note);
        const vib = ctx.createOscillator();
        vib.frequency.value = 5.3;
        const vibAmt = ctx.createGain();
        vibAmt.gain.value = midiToHz(note) * 0.012;
        vib.connect(vibAmt).connect(o.frequency);
        const f1 = ctx.createBiquadFilter();
        f1.type = "bandpass";
        f1.frequency.value = 330;
        f1.Q.value = 6;
        const f2 = ctx.createBiquadFilter();
        f2.type = "bandpass";
        f2.frequency.value = 850;
        f2.Q.value = 8;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 1400;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.5, t + 0.07);
        g.gain.setTargetAtTime(0.0001, t + dur * 0.8, 0.08);
        o.connect(f1).connect(lp);
        o.connect(f2).connect(lp);
        lp.connect(g).connect(this.humBus);
        o.start(t);
        vib.start(t);
        o.stop(t + dur + 0.4);
        vib.stop(t + dur + 0.4);
        this.humNotes.push({ on: t, off: t + dur * 0.9 });
    }
    /**
     * Nami's singing voice: a buzz (two slightly detuned saws) through three
     * vowel formants, a breath of noise, a consonant at the start of each
     * syllable, a little slide from the last note and vibrato on held notes.
     * It sounds like a cute vocal synth, not a recorded singer.
     */
    sing(v, t, dur, st, bar) {
        const ctx = this.ctx;
        const hz = midiToHz(v.note);
        const [f1, f2, f3] = FORMANTS[v.syl.vowel];
        const cons = v.syl.onset === "hiss" ? 0.06 : v.syl.onset === "stop" ? 0.025 : 0;
        const t0 = t + cons; // vowel starts after the consonant
        const end = t + dur * 0.92;
        const out = ctx.createGain();
        out.gain.setValueAtTime(0.0001, t);
        out.gain.setValueAtTime(0.0001, t0);
        out.gain.linearRampToValueAtTime(0.55, t0 + (v.syl.onset === "nasal" ? 0.05 : 0.03));
        out.gain.setTargetAtTime(0.4, t0 + 0.08, 0.2);
        out.gain.setTargetAtTime(0.0001, Math.max(t0 + 0.05, end - 0.04), 0.035);
        out.connect(this.humBus);
        if (dur > 0.35)
            out.connect(this.echo);
        // source: buzz, sliding in from the previous note when they touch
        const oscs = [0, 7].map((cents) => {
            const o = ctx.createOscillator();
            o.type = "sawtooth";
            o.detune.value = cents;
            const from = this.lastVoxHz && t - this.lastVoxEnd < 0.12 ? this.lastVoxHz : hz;
            o.frequency.setValueAtTime(from, t0);
            o.frequency.exponentialRampToValueAtTime(hz, t0 + 0.045);
            return o;
        });
        // delayed vibrato on held notes
        const vib = ctx.createOscillator();
        vib.frequency.value = 5.6;
        const vibAmt = ctx.createGain();
        vibAmt.gain.setValueAtTime(0, t0);
        if (dur > 0.3)
            vibAmt.gain.linearRampToValueAtTime(hz * 0.014, t0 + Math.min(0.5, dur * 0.6));
        vib.connect(vibAmt);
        const mix = ctx.createGain();
        mix.gain.value = 0.5;
        for (const o of oscs) {
            vibAmt.connect(o.frequency);
            o.connect(mix);
        }
        // vowel: three formant bands; a glide ("l", "w", "r") slides F2 in
        const vowel = ctx.createGain();
        [[f1, 1, 7], [f2, 0.45, 10], [f3, 0.18, 12]].forEach(([f, g, q], i) => {
            const bp = ctx.createBiquadFilter();
            bp.type = "bandpass";
            bp.Q.value = q;
            if (i === 1 && v.syl.onset === "glide") {
                bp.frequency.setValueAtTime(f * 0.6, t0);
                bp.frequency.exponentialRampToValueAtTime(f, t0 + 0.08);
            }
            else
                bp.frequency.value = f;
            const gg = ctx.createGain();
            gg.gain.value = g;
            mix.connect(bp).connect(gg).connect(vowel);
        });
        // "m"/"n": start muffled and open up
        const lip = ctx.createBiquadFilter();
        lip.type = "lowpass";
        lip.frequency.setValueAtTime(v.syl.onset === "nasal" ? 450 : 5000, t0);
        if (v.syl.onset === "nasal")
            lip.frequency.exponentialRampToValueAtTime(5000, t0 + 0.07);
        vowel.connect(lip).connect(out);
        // breath + consonant noise
        const n = ctx.createBufferSource();
        n.buffer = this.noise;
        const nf = ctx.createBiquadFilter();
        nf.type = "highpass";
        nf.frequency.value = v.syl.onset === "hiss" ? 4500 : 3000;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t);
        if (cons) {
            ng.gain.linearRampToValueAtTime(v.syl.onset === "hiss" ? 0.12 : 0.18, t + 0.008);
            ng.gain.exponentialRampToValueAtTime(0.004, t0);
        }
        ng.gain.setValueAtTime(0.004, t0 + 0.01); // a little air under the voice
        ng.gain.setTargetAtTime(0.0001, end, 0.03);
        n.connect(nf).connect(ng).connect(this.humBus);
        const stopAt = end + 0.3;
        for (const o of oscs) {
            o.start(t0);
            o.stop(stopAt);
        }
        vib.start(t0);
        vib.stop(stopAt);
        n.start(t, Math.random() * 1.5);
        n.stop(stopAt);
        this.lastVoxEnd = end;
        this.lastVoxHz = hz;
        this.sung.push({ on: t, off: end, v, words: lineAt(st, bar) ?? [v.syl] });
    }
    startTexture(kind) {
        if (kind === "none")
            return;
        const ctx = this.ctx;
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.loop = true;
        const f = ctx.createBiquadFilter();
        const g = ctx.createGain();
        if (kind === "rain") {
            f.type = "lowpass";
            f.frequency.value = 1200;
            g.gain.value = 0.06;
        }
        else {
            f.type = "highpass";
            f.frequency.value = 3000;
            g.gain.value = 0.012;
        } // vinyl hiss
        src.connect(f).connect(g).connect(this.music);
        src.start();
        this.texture = src;
    }
}
