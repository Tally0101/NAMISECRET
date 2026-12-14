import { describe, expect, it, vi } from "vitest";
import { CharacterStore } from "./characterStore";
describe("CharacterStore", () => {
    it("applies valid actions and notifies with the changed keys", () => {
        const s = new CharacterStore();
        const fn = vi.fn();
        s.subscribe(fn);
        const r = s.dispatch({ type: "set_mood", mood: "playful" });
        expect(r).toEqual({ ok: true, changed: ["mood"] });
        expect(s.state.mood).toBe("playful");
        expect(fn).toHaveBeenCalledOnce();
        s.dispatch({ type: "set_mood", mood: "playful" }); // no change, no notify
        expect(fn).toHaveBeenCalledOnce();
    });
    it("rejects unknown values without changing state", () => {
        const s = new CharacterStore();
        const before = { ...s.state };
        expect(s.dispatch({ type: "set_mood", mood: "furious" }).ok).toBe(false);
        expect(s.dispatch({ type: "set_energy", value: 3 }).ok).toBe(false);
        expect(s.dispatch({ type: "change_outfit", outfit: "../../etc/passwd" }).ok).toBe(false);
        expect(s.dispatch({ type: "rm -rf" }).ok).toBe(false);
        expect(s.dispatch(null).ok).toBe(false);
        expect(s.state).toEqual(before);
        expect(s.log.at(-1)?.ok).toBe(false);
    });
    it("keeps the scene consistent", () => {
        const s = new CharacterStore();
        expect(s.dispatch({ type: "move_to", location: "window", posture: "lying_down" }).ok).toBe(false);
        s.dispatch({ type: "start_activity", activity: "sleeping" });
        expect(s.state).toMatchObject({ location: "bed", posture: "lying_down", music_playing: null });
        expect(s.dispatch({ type: "play_music", track: "lofi" }).ok).toBe(false); // asleep
        expect(s.dispatch({ type: "set_gaming_mode", on: true }).ok).toBe(false);
        s.dispatch({ type: "start_activity", activity: "gaming" });
        expect(s.state).toMatchObject({ location: "desk", posture: "sitting", gaming_mode: true });
        expect(s.dispatch({ type: "move_to", location: "bed" }).ok).toBe(false); // gaming at desk
        s.dispatch({ type: "set_gaming_mode", on: false });
        expect(s.state).toMatchObject({ gaming_mode: false, activity: "chatting" });
    });
    it("needs a track before listening to music, and stopping music ends it", () => {
        const s = new CharacterStore();
        expect(s.dispatch({ type: "start_activity", activity: "listening_to_music" }).ok).toBe(false);
        s.dispatch({ type: "play_music", track: "  night drive  " });
        expect(s.state.music_playing).toBe("night drive");
        s.dispatch({ type: "start_activity", activity: "listening_to_music" });
        s.dispatch({ type: "stop_music" });
        expect(s.state).toMatchObject({ music_playing: null, activity: "chatting" });
    });
    it("doesn't change outfits or fall asleep mid-sentence", () => {
        const s = new CharacterStore();
        s.dispatch({ type: "set_phase", phase: "speaking" });
        expect(s.dispatch({ type: "change_outfit", outfit: "hoodie" }).ok).toBe(false);
        expect(s.dispatch({ type: "start_activity", activity: "sleeping" }).ok).toBe(false);
    });
    it("loads saved state field by field, skipping bad values", () => {
        const s = new CharacterStore();
        s.dispatch({ type: "load", world: { mood: "sleepy", location: "window", posture: "lying_down", outfit: "BAD ID", energy: 0.2 } });
        expect(s.state).toMatchObject({ mood: "sleepy", location: "window", posture: "standing", outfit: "default", energy: 0.2 });
        expect(Object.keys(s.persistent())).toContain("conversation_mode");
        expect(Object.keys(s.persistent())).not.toContain("phase");
    });
});
