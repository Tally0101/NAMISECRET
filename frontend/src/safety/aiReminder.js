/**
 * "Nami is an AI" reminder every 3 hours of continuous use (New York GBL Art. 47, California SB 243).
 * Pure: the app calls activity() on input and tick() once a minute; tests drive the clock.
 * A break longer than IDLE_RESET_MS starts a new session (the 3 hours count from there).
 */
export const REMIND_EVERY_MS = 3 * 60 * 60 * 1000;
export const IDLE_RESET_MS = 30 * 60 * 1000;
export class AiReminder {
    every;
    idleReset;
    sessionStart;
    lastActive;
    lastShown;
    constructor(now, every = REMIND_EVERY_MS, idleReset = IDLE_RESET_MS) {
        this.every = every;
        this.idleReset = idleReset;
        this.sessionStart = this.lastActive = this.lastShown = now;
    }
    /** The player did something (typed, clicked, talked, a call is live). */
    activity(now) {
        if (now - this.lastActive >= this.idleReset)
            this.sessionStart = this.lastShown = now;
        this.lastActive = now;
    }
    /** True when the reminder should show now (then it waits another 3 hours). */
    tick(now) {
        if (now - this.lastActive >= this.idleReset)
            return false; // away: nothing to remind
        if (now - this.lastShown < this.every)
            return false;
        this.lastShown = now;
        return true;
    }
    /** Minutes of continuous use so far (for the banner's wording). */
    minutes(now) {
        return Math.floor((now - this.sessionStart) / 60000);
    }
}
export const AI_BADGE_TITLE = "Nami is an AI character, not a real person. Her moods are simulated.";
