import { describe, expect, it } from "vitest";
import { RealtimeEventTracker } from "./realtimeEvents";
describe("RealtimeEventTracker", () => {
    it("runs a normal turn: listen -> think -> speak with measured latency", () => {
        const t = new RealtimeEventTracker();
        expect(t.handle({ type: "session.created" }, 0)).toContainEqual({ kind: "phase", phase: "listening" });
        t.handle({ type: "input_audio_buffer.speech_started" }, 100);
        expect(t.handle({ type: "input_audio_buffer.speech_stopped" }, 1000))
            .toEqual([{ kind: "phase", phase: "thinking" }]);
        t.handle({ type: "response.created" }, 1100);
        const a = t.handle({ type: "output_audio_buffer.started" }, 1850);
        expect(a).toContainEqual({ kind: "latency", ms: 850 });
        expect(a).toContainEqual({ kind: "phase", phase: "speaking" });
        expect(t.handle({ type: "response.output_audio_transcript.done", transcript: " hah, nice " }, 2000))
            .toEqual([{ kind: "assistantDone", text: "hah, nice" }]);
        const done = t.handle({ type: "response.done", response: { usage: { output_tokens: 5 } } }, 2100);
        expect(done).toEqual([{ kind: "usage", usage: { output_tokens: 5 } }]);
        expect(t.handle({ type: "output_audio_buffer.stopped" }, 3000))
            .toEqual([{ kind: "phase", phase: "listening" }]);
    });
    it("flags an interruption when the user talks over Nami", () => {
        const t = new RealtimeEventTracker();
        t.handle({ type: "output_audio_buffer.started" }, 0);
        expect(t.handle({ type: "input_audio_buffer.speech_started" }, 500))
            .toContainEqual({ kind: "interrupted" });
        expect(t.handle({ type: "output_audio_buffer.cleared" }, 520))
            .toEqual([{ kind: "phase", phase: "listening" }]);
    });
    it("does not flag interruption when Nami is silent", () => {
        const t = new RealtimeEventTracker();
        expect(t.handle({ type: "input_audio_buffer.speech_started" }, 0))
            .not.toContainEqual({ kind: "interrupted" });
    });
    it("ignores malformed and unknown events", () => {
        const t = new RealtimeEventTracker();
        expect(t.handle({ type: "response.output_audio_transcript.delta", delta: 5 }, 0)).toEqual([]);
        expect(t.handle({ type: "something.new" }, 0)).toEqual([]);
        expect(t.handle({}, 0)).toEqual([]);
        expect(t.handle({ type: "error" }, 0)).toEqual([{ kind: "error", message: "Realtime error" }]);
    });
});
describe("tool calls", () => {
    it("emits room tool calls from response.done", () => {
        const t = new RealtimeEventTracker();
        const out = t.handle({
            type: "response.done",
            response: { output: [
                    { type: "message" },
                    { type: "function_call", call_id: "c1", name: "walk_to", arguments: '{"place":"desk"}' },
                    { type: "function_call", call_id: "c2", name: "tour", arguments: "not json" },
                ] },
        }, 0);
        expect(out).toEqual([
            { kind: "toolCall", callId: "c1", name: "walk_to", args: { place: "desk" } },
            { kind: "toolCall", callId: "c2", name: "tour", args: {} },
        ]);
    });
});
