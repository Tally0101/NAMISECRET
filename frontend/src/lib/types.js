// Shared types. Emotion/Gesture mirror backend/nami/expression/events.py.
export const EMOTIONS = [
    "neutral", "happy", "laughing", "excited", "affectionate", "curious",
    "thinking", "confused", "surprised", "embarrassed", "frustrated", "sad",
    "playful", "amused", "sleepy", "focused", "annoyed", "concerned", "smug",
];
export const GESTURES = [
    "none", "nod", "head_tilt", "head_shake", "laugh", "lean_in", "shrug", "wave",
    "facepalm", "eye_roll", "smirk", "explain", "sheepish", "think", "cheer", "recoil",
    "dance", "victory", "sulk", "spin", "bow",
];
/** Validate an untrusted expression object (defence in depth; backend validates too). */
export function toExpression(raw) {
    const r = (raw && typeof raw === "object" ? raw : {});
    const emotion = EMOTIONS.includes(r.emotion) ? r.emotion : "neutral";
    const gesture = GESTURES.includes(r.gesture) ? r.gesture : "none";
    const n = typeof r.intensity === "number" && isFinite(r.intensity) ? r.intensity : 0.5;
    return { emotion, gesture, intensity: Math.min(1, Math.max(0, n)), source: String(r.source ?? "") };
}
