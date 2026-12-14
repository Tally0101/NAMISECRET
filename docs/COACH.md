# Post-game coach (idea 8)

After you play with Nami watching, she gives a short, friendly recap: **two things you did well
and one tip**. Ask her for help and she gives **a hint first**, the full answer only if you ask
again. A **no-spoilers** switch keeps story games safe.

## How to use it
1. Press 🖥 and share the game window (screen watching needs a vision key: NVIDIA is free).
2. Play. She watches and reacts as usual (game reaction profiles, 🎮 menu).
3. Stop sharing (🖥 or the pink "watching · stop" pill). After a session of at least 90 seconds
   with a few things seen, a recap card appears and she says one line.
4. Switches: ✨ → 🎓 coach → "Recap after each game session" and "No spoilers".

Text chat: "how do I beat this boss?" gets one small hint. Asking again within 10 minutes, or
saying "just tell me", "still stuck", "full answer"… gets the full answer. Voice calls get the
same rule as a standing instruction (realtime voice has no per-turn hook).

## How it works
- `backend/nami/coach.py`: `Coach` collects the one-line "seen" notes from screen watching in game
  mode (max 60, repeats and "private stuff on screen" dropped), `HintLadder` decides hint vs full
  answer, `parse_recap` reads the model's `WIN/WIN/TIP/SAY` lines.
- `POST /api/coach/recap` asks the chat model once (cost recorded as `coach`, budget-checked).
  Offline (mock), over budget, a broken answer or a harsh one (grades, "terrible", "bad at"…) →
  a kind template recap instead. `GET /api/coach`, `POST /api/coach/settings`, `POST /api/coach/forget`.
- Prompt lines: `coach.standing_rules()` is in the "right now" situation (chat, voice, screen
  watching), so no-spoilers also shapes her live screen comments.
- Frontend: `src/coach/` (CoachCard, CoachTab, coachApi), wired in `ui/useNami.ts` (asks for a
  recap after a game-mode share stops) and the ✨ panel.

## Privacy
Notes live in RAM only and are deleted as soon as the recap is made, when recaps are switched off,
on "forget", or 15 minutes after sharing stops. Watch-party sessions never collect notes. Only the
two switches are saved (`data/coach.json`). Her spoken recap line is kept in the chat log like any
other line she says.

## Money (plan only, nothing built)
The ideas doc suggests longer coaching for paid plans. Nothing is locked: everyone gets the recap.

## Not verified
Real vision model + real game on Windows; how often a real model's recap trips the harsh-word
filter (then players see the template).
