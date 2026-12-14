/**
 * Finds the beat in music Tally plays from their own files, so Nami can dance
 * to it. Pure: feed it (time, bass energy) samples; it finds onsets, estimates
 * the tempo from the gaps between them, and says where in the beat we are.
 * Good enough for bopping along, not a DJ tool.
 */
export class BeatTracker {
    minBpm;
    maxBpm;
    avg = 0;
    lastOnset = -1;
    onsets = [];
    period = 0.6; // seconds per beat (100 BPM until we know better)
    anchor = 0; // a time that falls on a beat
    confidence = 0;
    constructor(minBpm = 70, maxBpm = 180) {
        this.minBpm = minBpm;
        this.maxBpm = maxBpm;
    }
    /** One sample: `t` seconds, `energy` = low-frequency loudness (any scale). */
    feed(t, energy) {
        // slow running average; an onset is a jump well above it
        this.avg = this.avg === 0 ? energy : this.avg * 0.92 + energy * 0.08;
        if (energy > this.avg * 1.35 && energy > 0.02 && t - this.lastOnset > 0.22) {
            this.lastOnset = t;
            this.onsets.push(t);
            if (this.onsets.length > 32)
                this.onsets.shift();
            this.estimate(t);
        }
    }
    fold(dt) {
        const lo = 60 / this.maxBpm, hi = 60 / this.minBpm;
        while (dt < lo)
            dt *= 2;
        while (dt > hi)
            dt /= 2;
        return dt;
    }
    estimate(t) {
        if (this.onsets.length < 5)
            return;
        const gaps = [];
        for (let i = 1; i < this.onsets.length; i++) {
            const d = this.onsets[i] - this.onsets[i - 1];
            if (d > 0.15 && d < 2.5)
                gaps.push(this.fold(d));
        }
        if (gaps.length < 4)
            return;
        // histogram in 1 BPM bins with a little spread
        const votes = new Map();
        for (const g of gaps) {
            const b = Math.round(60 / g);
            for (const [o, w] of [[0, 1], [-1, 0.7], [1, 0.7], [-2, 0.4], [2, 0.4], [-3, 0.2], [3, 0.2]])
                votes.set(b + o, (votes.get(b + o) ?? 0) + w);
        }
        let best = 0, bestVotes = 0;
        for (const [b, v] of votes)
            if (v > bestVotes) {
                best = b;
                bestVotes = v;
            }
        if (!best)
            return;
        // average the gaps that voted for it (bins are coarse; the mean is closer to the real tempo)
        const near = gaps.filter((g) => Math.abs(60 / g - best) <= 5);
        const target = near.length ? near.reduce((a, b) => a + b, 0) / near.length : 60 / best;
        this.period = this.confidence > 0.3 ? this.period * 0.8 + target * 0.2 : target;
        this.confidence = Math.min(1, near.length / gaps.length);
        // pull the beat grid toward this onset (half way, so one stray hit doesn't yank it)
        const off = ((t - this.anchor) / this.period) % 1;
        const err = off > 0.5 ? off - 1 : off;
        this.anchor += err * this.period * 0.5;
    }
    /** Where we are at time `t`. Confidence fades if the music goes quiet (no onsets for 4 s). */
    at(t) {
        const quiet = this.lastOnset < 0 ? 1 : Math.min(1, Math.max(0, (t - this.lastOnset - 2) / 2));
        const x = (t - this.anchor) / this.period;
        return { phase: ((x % 1) + 1) % 1, beat: Math.max(0, Math.floor(x)), bpm: Math.round(60 / this.period),
            confidence: this.confidence * (1 - quiet) };
    }
}
