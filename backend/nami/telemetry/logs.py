"""A rotating log file on the player's PC: data/logs/nami.log, 5 files of 2 MB.

Nothing here leaves the PC by itself. Settings → "Copy diagnostics" copies the last lines
(scrubbed) so the player can paste them to support if they want to.
"""

from __future__ import annotations

import logging
import logging.handlers
from collections import deque
from pathlib import Path

from .scrub import scrub_text

LOG_NAME = "nami.log"
MAX_BYTES = 2 * 1024 * 1024
BACKUPS = 4          # nami.log + 4 old ones = 5 files
FORMAT = "%(asctime)s %(levelname)s %(name)s: %(message)s"


def setup_logging(data_dir: Path, level: int = logging.INFO) -> Path:
    """Console + rotating file. Safe to call twice (keeps one file handler)."""
    log_dir = Path(data_dir) / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    path = log_dir / LOG_NAME
    root = logging.getLogger()
    root.setLevel(level)
    if not any(isinstance(h, logging.StreamHandler) and not isinstance(h, logging.FileHandler)
               for h in root.handlers):
        root.addHandler(logging.StreamHandler())
    for h in list(root.handlers):
        if isinstance(h, logging.handlers.RotatingFileHandler):
            root.removeHandler(h)
            h.close()
    fh = logging.handlers.RotatingFileHandler(path, maxBytes=MAX_BYTES, backupCount=BACKUPS, encoding="utf-8")
    fh.setFormatter(logging.Formatter(FORMAT))
    root.addHandler(fh)
    for h in root.handlers:
        if h.formatter is None:
            h.setFormatter(logging.Formatter(FORMAT))
    return path


def tail(data_dir: Path, lines: int = 200) -> list[str]:
    """Last `lines` lines of the current log, scrubbed of user paths, e-mails and keys."""
    path = Path(data_dir) / "logs" / LOG_NAME
    try:
        with path.open(encoding="utf-8", errors="replace") as f:
            last = deque(f, maxlen=lines)
    except OSError:
        return []
    return [scrub_text(x.rstrip("\n"))[:1000] for x in last]
