/**
 * Pure translation of OpenAI Realtime server events into app actions.
 * Event names verified against the openai SDK type definitions (Dec 2026).
 */
import type { CallPhase } from "../lib/types";

export type RtAction =
  | { kind: "connected" }
  | { kind: "phase"; phase: CallPhase }
  | { kind: "interrupted" }
  | { kind: "latency"; ms: number }
  | { kind: "userTranscript"; text: string }
  | { kind: "assistantDelta"; delta: string }
  | { kind: "assistantDone"; text: string }
  | { kind: "usage"; usage: Record<string, unknown> }
  | { kind: "toolCall"; callId: string; name: string; args: Record<string, unknown> }
  | { kind: "error"; message: string };

interface ServerEvent {
  type?: string;
  [k: string]: unknown;
}

export class RealtimeEventTracker {
  private turnEndedAt: number | null = null;
  speaking = false;
  responding = false;

  /** Call when the user sends a text message in-call (latency starts now). */
  markUserTurnEnd(now: number) {
    this.turnEndedAt = now;
  }

  handle(evt: ServerEvent, now: number): RtAction[] {
    const out: RtAction[] = [];
    switch (evt.type) {
      case "session.created":
        out.push({ kind: "connected" }, { kind: "phase", phase: "listening" });
        break;
      case "input_audio_buffer.speech_started":
        if (this.speaking || this.responding) out.push({ kind: "interrupted" });
        this.turnEndedAt = null;
        out.push({ kind: "phase", phase: "listening" });
        break;
      case "input_audio_buffer.speech_stopped":
        this.turnEndedAt = now;
        out.push({ kind: "phase", phase: "thinking" });
        break;
      case "response.created":
        this.responding = true;
        break;
      case "output_audio_buffer.started":
        this.speaking = true;
        if (this.turnEndedAt !== null) {
          out.push({ kind: "latency", ms: Math.round(now - this.turnEndedAt) });
          this.turnEndedAt = null;
        }
        out.push({ kind: "phase", phase: "speaking" });
        break;
      case "output_audio_buffer.stopped":
      case "output_audio_buffer.cleared":
        this.speaking = false;
        out.push({ kind: "phase", phase: "listening" });
        break;
      case "response.output_audio_transcript.delta":
        if (typeof evt.delta === "string") out.push({ kind: "assistantDelta", delta: evt.delta });
        break;
      case "response.output_audio_transcript.done":
        if (typeof evt.transcript === "string" && evt.transcript.trim())
          out.push({ kind: "assistantDone", text: evt.transcript.trim() });
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (typeof evt.transcript === "string" && evt.transcript.trim())
          out.push({ kind: "userTranscript", text: evt.transcript.trim() });
        break;
      case "response.done": {
        this.responding = false;
        const resp = evt.response as { usage?: Record<string, unknown>; output?: unknown[] } | undefined;
        if (resp?.usage) out.push({ kind: "usage", usage: resp.usage });
        // Function calls (walk_to / camera / tour) arrive as output items of the finished response.
        for (const item of resp?.output ?? []) {
          const it = item as { type?: string; call_id?: string; name?: string; arguments?: string };
          if (it.type !== "function_call" || !it.call_id || !it.name) continue;
          let args: Record<string, unknown> = {};
          try { args = JSON.parse(it.arguments || "{}"); } catch { /* bad JSON: empty args, validated later */ }
          out.push({ kind: "toolCall", callId: it.call_id, name: it.name, args });
        }
        break;
      }
      case "error": {
        const err = evt.error as { message?: string } | undefined;
        out.push({ kind: "error", message: err?.message ?? "Realtime error" });
        break;
      }
    }
    return out;
  }
}
