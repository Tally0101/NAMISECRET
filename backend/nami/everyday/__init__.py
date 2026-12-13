"""Everyday helper features: reminders and alarms, the study/work buddy, music.

Kept in its own package (one router, one status object) so the chat endpoint
only needs two small hooks: `on_user_text()` before the model is asked, and the
lines from `describe()` in "Your room right now".
"""

from .service import Everyday, make_router

__all__ = ["Everyday", "make_router"]
