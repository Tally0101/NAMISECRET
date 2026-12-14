"""Safety must-haves for a companion chatbot (docs/SAFETY_PROTOCOL.md, ADR-041).

- crisis.py: self-harm detection (local phrases + optional OpenAI moderation) and the fixed,
  never-generated crisis reply with helplines. Counts referrals per month; never stores text.
- disclosure.py: "I'm an AI" notices at the start of a conversation and every 3 hours.
- age.py: the 18+ gate. Stores only age_ok / refused, never a birth date.
"""

from .age import AgeGate
from .crisis import CRISIS_REPLY, CRISIS_SPOKEN, CrisisCheck, SafetyLedger, local_signal
from .disclosure import AI_NOTICE, AI_REMINDER, DisclosureClock

__all__ = [
    "AI_NOTICE", "AI_REMINDER", "AgeGate", "CRISIS_REPLY", "CRISIS_SPOKEN", "CrisisCheck",
    "DisclosureClock", "SafetyLedger", "local_signal",
]
