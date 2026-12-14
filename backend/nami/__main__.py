"""Entry point: `python -m nami` (from backend/)."""

import logging

import uvicorn

from .app import create_app
from .config import load_settings
from .telemetry.logs import setup_logging


def main() -> None:
    settings = load_settings()
    # console + data/logs/nami.log (5 x 2 MB); Settings -> Copy diagnostics reads it
    log_file = setup_logging(settings.data_dir, logging.INFO)
    app = create_app(settings)
    keys = ", ".join(p for p in settings.available_providers if p != "mock") or "none (offline mode)"
    print(f"\n  NAMI backend on http://{settings.host}:{settings.port}  |  providers with keys: {keys}"
          f"\n  log file: {log_file}\n")
    # log_config=None: uvicorn's own logs go through the handlers above (into the log file too)
    uvicorn.run(app, host=settings.host, port=settings.port, log_level="info", log_config=None)


if __name__ == "__main__":
    main()
