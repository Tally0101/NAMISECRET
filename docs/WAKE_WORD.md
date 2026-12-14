# "Hey Nami" wake word

Say "Hey Nami" and she turns to you and starts a call (free call or live voice, whichever the
call button uses). Off by default: Settings → "Hey Nami".

## How it works
- `backend/nami/voice/wake.py` reads the default microphone with `sounddevice` (PortAudio) in
  80 ms frames at 16 kHz and runs `livekit.wakeword.WakeWordModel` (onnxruntime, CPU) on each
  frame. It runs in the backend so it keeps working while the window is minimised or a game is
  in front.
- A score at or above the threshold fires once (then 2.5 s of quiet so one phrase can't fire
  twice). Sensitivity slider 0..1 maps to threshold 0.85..0.35 (default 0.5 → 0.6, a bit
  stricter than the library's 0.5 because a false wake-up mid-game is worse than repeating it).
- On a hit the backend pushes `{"type":"wake"}` on `GET /api/wake/events` (server-sent events);
  the app plays a short chime, looks at you and starts the call. Ignored while a call is running.
- Paused (microphone closed) while she talks, during a call (the app reports both through
  `POST /api/wake/pause`) and while the Discord bot sits in a voice channel.
- Audio stays in memory, is never written to disk and never leaves the PC. Only the event leaves
  the module. Settings and the debug panel show the CPU time measured on this PC.
- API: `GET /api/wake` status · `POST /api/wake {enabled?, sensitivity?}` · `POST /api/wake/pause
  {reason: speaking|call, on}` · `GET /api/wake/events`.

## Training the model (developer job, once per phrase)
Needs a CUDA GPU or an Apple-silicon Mac, `uv`, and a free LiveKit Cloud project (the trainer
makes its training speech with LiveKit Inference TTS). From the livekit-wakeword README (v2.1.4,
read 2026-12-14):

```bash
lk cloud auth && lk app env -w && set -a && source .env.local && set +a
uv tool install --python 3.13 "livekit-wakeword[train]"
mkdir hey-nami && cd hey-nami
livekit-wakeword setup --wakeword "hey nami" --eval
livekit-wakeword train --wakeword "hey nami" --type standard     # -> hey_nami.onnx (~7 MB)
livekit-wakeword eval  --wakeword "hey nami"
uvx --from "livekit-wakeword[listener]" livekit-wakeword listen hey_nami.onnx   # try it live
```

About 11 minutes on a data-center GPU, ~60 on an M4 Pro (their numbers, not measured here). Add
close-sounding names as hard negatives (`setup --hard-negative "hey mommy"` etc.) if it fires on
them. Copy `hey_nami.onnx` to `assets/wake/` and list it in docs/ASSETS.md. If the product name
changes, train the new name too.

## Still to do (needs the trained model and a real PC)
- Accuracy with recorded clips: 20 "hey nami" clips fire; an hour of game audio and podcasts
  fires less than once per 10 hours. Tests today use a fake model (tests/backend/test_wake.py).
- Manual check on Windows with a headset and with speakers, game audio playing.
- CPU on a weak laptop: read it off the debug panel; don't quote a number until measured.
- Before selling: confirm LiveKit Cloud's terms (and its TTS providers') allow commercial use of a
  model trained on that speech. The runtime, encoders and trained weights are Apache-2.0 per the
  package NOTICE; the speech-generation terms are not checked yet (docs/RESEARCH.md).
- Push-to-talk hotkey (Tauri global-shortcut) for players who don't want an open mic.
