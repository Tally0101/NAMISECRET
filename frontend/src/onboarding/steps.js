export const ONBOARDED_KEY = "nami.onboarded";
/** Bump when the welcome changes enough that everyone should see it again. */
export const ONBOARDING_VERSION = 1;
export const STEPS = ["hello", "name", "voice", "brain", "tour", "done"];
export function nextStep(s) {
    return STEPS[Math.min(STEPS.indexOf(s) + 1, STEPS.length - 1)];
}
export function prevStep(s) {
    return STEPS[Math.max(STEPS.indexOf(s) - 1, 0)];
}
/**
 * Show the welcome by itself only to new players: never finished or skipped it, and NAMI
 * doesn't already know them (an existing profile means they set NAMI up by hand).
 */
export function shouldAutoOpen(config, storage) {
    if (!config)
        return false; // wait until the backend answers (no flash on an offline start)
    const done = Number(storage.getItem(ONBOARDED_KEY) ?? 0);
    if (done >= ONBOARDING_VERSION)
        return false;
    return !config.personality?.user_profile_loaded;
}
/** What's already set up, in words, or null when Nami has no AI yet (offline replies only). */
export function brainSummary(config) {
    if (!config || config.chat_provider === "mock")
        return null;
    const names = {
        nvidia: "free NVIDIA brain", openai: "your OpenAI key", anthropic: "your Anthropic key", "nami-cloud": "your NAMI plan",
    };
    const brain = names[config.chat_provider] ?? config.chat_provider;
    return config.realtime_available ? `${brain}, with live voice calls` : brain;
}
/** Light check before sending a pasted key, so typos get a friendly hint. Not a gate: the backend decides. */
export function keyHint(provider, key) {
    const k = key.trim();
    if (!k)
        return null;
    if (/\s/.test(k))
        return "Keys have no spaces. Copy it again with the copy button on the site.";
    if (provider === "nvidia" && !k.startsWith("nvapi-"))
        return "NVIDIA keys usually start with nvapi-.";
    if (provider === "anthropic" && !k.startsWith("sk-ant-"))
        return "Anthropic keys usually start with sk-ant-.";
    if (provider === "openai" && (!k.startsWith("sk-") || k.startsWith("sk-ant-")))
        return "OpenAI keys usually start with sk-.";
    return null;
}
/** A NAMI licence key from the website: NAMI-XXXX-XXXX-XXXX-XXXX (spaces and case forgiven). */
export function looksLikeLicence(key) {
    return /^NAMI(-[A-Z0-9]{4}){4}$/.test(key.trim().toUpperCase().replace(/\s+/g, ""));
}
/** Friendly words for the buttons we know, matched on their tooltip (emoji can change, e.g. the mood face). */
const KNOWN = [
    { match: /^Discord/i, heading: "Discord", text: "Bring me into a Discord voice call with your friends. I tell everyone I'm an AI when I join." },
    { match: /^Mute/i, heading: "Mute", text: "Mutes your microphone during a call. M does it too." },
    { match: /^Camera/i, heading: "Camera", text: "Off. NAMI never uses your camera in this version." },
    { match: /share a window|stop sharing/i, heading: "Watch together", text: "Share one window or your screen and I'll watch along and react. You pick what I see, and the 🖥 pill up top stops it any time." },
    { match: /voice call|end call/i, heading: "Call me", text: "Start a voice call and just talk. Talk over me if you want to cut in. It lights up once I have a brain." },
    { match: /^Stop Nami talking/i, heading: "Hush", text: "Stops me mid-sentence. Esc works too." },
    { match: /Neon Rally|games? (she|nami) watches|game menu/i, heading: "Games", text: "Games to play with me, and how I react when I watch you play." },
    { match: /^Play together/i, heading: "Play together", text: "Minecraft with me as a real player, or let me play a console game while you watch." },
    { match: /on your game/i, heading: "On your game", text: "Puts me in a see-through window on top of your game, so I can hang out while you play." },
    { match: /^Reminders/i, heading: "Helper", text: "Reminders and alarms, a study buddy timer, and music." },
    { match: /^Text chat/i, heading: "Text chat", text: "Type to me instead of talking. I can read my replies out loud." },
    { match: /^Mini-games|clips|co-host/i, heading: "Play & share", text: "Mini-games, clips of funny moments, watch parties, stream co-host and trophies." },
    { match: /^Nami's life/i, heading: "My life", text: "My mood, our friendship level and my diary. The face changes with how I feel." },
    { match: /^Memory/i, heading: "Memory", text: "What I remember about you. You can read, fix or delete any of it." },
    { match: /^Outfits/i, heading: "Style", text: "Outfits, dance moves, decorating my room, and my pet." },
    { match: /^Companions/i, heading: "Companions", text: "Make your own character with their own look, voice and personality." },
    { match: /^Phone/i, heading: "Phone", text: "Text me from your phone when you're away from the PC (home Wi-Fi only)." },
    { match: /^Settings/i, heading: "Settings", text: "My brain, my voice, your mic and speakers, my look and room. This welcome tour lives here too." },
];
/** Turn the buttons on screen into tour stops, in toolbar order. Greyed-out buttons are skipped, except the call button (it waits for a brain). */
export function tourStops(buttons) {
    const out = [];
    buttons.forEach((b, index) => {
        if (!b.title.trim())
            return;
        const known = KNOWN.find((k) => k.match.test(b.title));
        if (b.disabled && known?.heading !== "Call me")
            return;
        out.push(known
            ? { index, label: b.label, heading: known.heading, text: known.text }
            : { index, label: b.label, heading: b.label, text: b.title });
    });
    return out;
}
