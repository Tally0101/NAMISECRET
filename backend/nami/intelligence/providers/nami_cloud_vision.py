"""NAMI plan brain for screen looks and game play: the same image + JSON requests as the NVIDIA
vision adapter, sent to the website's /api/ai/v1 with the player's licence key. The site checks
the plan, caps the pictures (small inline data: URLs only) and uses the plan's model.
"""

from __future__ import annotations

from ...gaming.policy import PolicyError
from .nami_cloud_provider import cloud_client
from .nvidia_vision import NvidiaLook, NvidiaPolicy


def _plan_message(msg: str) -> str:
    if "rate limit" in msg:
        return "the NAMI plan paused looks for now (allowance used up or too many requests)"
    if "key was rejected" in msg:
        return "licence key not recognised (check Settings → NAMI plan)"
    return msg.replace("NVIDIA", "NAMI plan")


class CloudPolicy(NvidiaPolicy):
    name = "nami-cloud"

    def __init__(self, license_key: str, cloud_url: str, client=None):
        super().__init__(license_key, "plan", client or cloud_client(license_key, cloud_url, "game"))

    async def decide(self, **kw):
        try:
            d = await super().decide(**kw)
        except PolicyError as e:
            raise PolicyError(_plan_message(str(e)), retryable=e.retryable) from e
        d.model = f"plan:{d.model}"  # the plan pays, so local spend tracking skips it
        return d


class CloudLook(NvidiaLook):
    name = "nami-cloud"

    def __init__(self, license_key: str, cloud_url: str, client=None):
        super().__init__(license_key, "plan", client or cloud_client(license_key, cloud_url, "screen"))

    async def look(self, system: str, text: str, image_url: str, schema: dict):
        from ...screen import ScreenError

        try:
            look = await super().look(system, text, image_url, schema)
        except ScreenError as e:
            raise ScreenError(_plan_message(str(e))) from e
        look.model = f"plan:{look.model}"
        return look
