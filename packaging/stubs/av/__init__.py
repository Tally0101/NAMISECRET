"""Stand-in for PyAV in the packaged app.

faster-whisper imports `av` at load time but only uses it to decode audio *files*. NAMI hands it
raw samples it decoded itself (backend/nami/voice/stt.py), so PyAV is never called. The real PyAV
wheels bundle an FFmpeg built with GPL encoders (x264, x265), which must not ship inside the paid
app (docs/LICENSING.md), so the build removes PyAV and puts this stub in its place.
"""


def open(*_args, **_kwargs):  # noqa: A001 - mirrors av.open
    raise RuntimeError("Audio-file decoding isn't included in this build of NAMI.")
