# Wake word model

`hey_nami.onnx` goes here: a LiveKit WakeWord "standard" model for the phrase "hey nami"
(Apache-2.0 runtime and encoders, github.com/livekit/livekit-wakeword). It is trained once by a
developer, not in the app: see docs/WAKE_WORD.md. Until it is here, Settings shows "Hey Nami"
as not available and nothing listens. `NAMI_WAKE_MODEL` in `.env` can point somewhere else.

Record where each model came from in docs/ASSETS.md before shipping it.
