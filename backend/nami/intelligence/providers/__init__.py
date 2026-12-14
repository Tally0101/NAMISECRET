from .base import ChatMessage, ChatProvider, ChatResult, ProviderError, Usage
from .mock_provider import MockProvider


def make_provider(name: str, settings) -> ChatProvider:
    """Build a provider adapter by name. Vendor SDKs are imported lazily."""
    if name == "anthropic":
        if not settings.anthropic_api_key:
            raise ProviderError("anthropic", "ANTHROPIC_API_KEY is not set")
        from .anthropic_provider import AnthropicProvider

        return AnthropicProvider(settings.anthropic_api_key, settings.anthropic_model,
                                 settings.anthropic_effort)
    if name == "openai":
        if not settings.openai_api_key:
            raise ProviderError("openai", "OPENAI_API_KEY is not set")
        from .openai_provider import OpenAIProvider

        return OpenAIProvider(settings.openai_api_key, settings.openai_chat_model)
    if name == "nvidia":
        if not settings.nvidia_api_key:
            raise ProviderError("nvidia", "NVIDIA_API_KEY is not set")
        from .nvidia_provider import NvidiaProvider

        return NvidiaProvider(settings.nvidia_api_key, settings.nvidia_chat_model,
                              settings.nvidia_reasoning_effort)
    if name == "nami-cloud":
        if not settings.nami_license_key:
            raise ProviderError("nami-cloud", "no NAMI plan licence key entered")
        if not settings.cloud_url:
            raise ProviderError("nami-cloud", "the NAMI website address (NAMI_CLOUD_URL) isn't set")
        from .nami_cloud_provider import NamiCloudProvider

        return NamiCloudProvider(settings.nami_license_key, settings.cloud_url,
                                 fallback=lambda: free_brain(settings))
    if name == "local":  # offline: a model on this PC (Ollama / llama.cpp), no key
        from .local_provider import LocalProvider

        return LocalProvider(settings.local_url, settings.local_model, settings.local_api, settings.local_ctx)
    if name == "mock":
        return MockProvider()
    raise ProviderError(name, "unknown provider")


def free_brain(settings) -> ChatProvider | None:
    """Who answers when the plan's allowance runs out: the player's own key, else the offline
    brain (it errors politely if no local model is running). Never another paid plan call."""
    for name in ("openai", "anthropic", "nvidia"):
        if name in settings.available_providers:
            return make_provider(name, settings)
    return make_provider("local", settings)


__all__ = [
    "ChatMessage", "ChatProvider", "ChatResult", "MockProvider", "ProviderError", "Usage",
    "free_brain", "make_provider",
]
