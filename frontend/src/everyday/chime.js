/**
 * Reminder and alarm sounds, synthesised (no audio files, nothing to license).
 * A reminder plays one soft two-note chime; an alarm repeats a gentle
 * rising chime until it's stopped.
 */
export class Chime {
    ctx = null;
    loop = null;
    context() {
        this.ctx ??= new AudioContext();
        void this.ctx.resume();
        return this.ctx;
    }
    /** Browsers only allow audio after a click: call this from any click to unlock it early. */
    unlock() { try {
        this.context();
    }
    catch { /* no audio */ } }
    ding(notes = [880, 1318.5], gap = 0.18, vol = 0.25) {
        let ctx;
        try {
            ctx = this.context();
        }
        catch {
            return;
        }
        const t0 = ctx.currentTime + 0.02;
        notes.forEach((hz, i) => {
            const t = t0 + i * gap;
            for (const [mult, v] of [[1, 1], [2, 0.25], [3, 0.08]]) { // bell-ish partials
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.type = "sine";
                o.frequency.value = hz * mult;
                g.gain.setValueAtTime(0.0001, t);
                g.gain.linearRampToValueAtTime(vol * v, t + 0.01);
                g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
                o.connect(g).connect(ctx.destination);
                o.start(t);
                o.stop(t + 1.3);
            }
        });
    }
    /** Alarm: a soft rising chime every 4 s, getting a little louder, until stop(). */
    startAlarm() {
        this.stopAlarm();
        let n = 0;
        const ring = () => { this.ding([659.3, 880, 1046.5, 1318.5], 0.16, Math.min(0.45, 0.15 + n++ * 0.04)); };
        ring();
        this.loop = setInterval(ring, 4000);
    }
    stopAlarm() {
        if (this.loop)
            clearInterval(this.loop);
        this.loop = null;
    }
    get ringing() { return this.loop !== null; }
}
