"""Nami's life between conversations: moods, daily routine, diary, friendship, birthdays."""

from .api import life_router
from .service import Life

__all__ = ["Life", "life_router"]
