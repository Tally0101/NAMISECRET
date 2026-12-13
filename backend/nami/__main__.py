"""Entry point: `python -m nami` (from backend/)."""

import logging

import uvicorn

from .app import create_app
from .config import load_settings


def main() -> None:
    logging.basicConfig(level=logging.INFO)
    settings = load_settings()
    app = create_app(settings)
    keys = ", ".join(p for p in settings.available_providers if p != "mock") or "none (offline mode)"
    print(f"\n  NAMI backend on http://{settings.host}:{settings.port}  |  providers with keys: {keys}\n")
    uvicorn.run(app, host=settings.host, port=settings.port, log_level="info")


if __name__ == "__main__":
    main()
