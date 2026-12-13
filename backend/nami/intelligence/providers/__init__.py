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
        from .nami_cloud_provider import NamiCloudProvider

        return NamiCloudProvider(settings.nami_license_key, settings.nami_cloud_url)
    if name == "mock":
        return MockProvider()
    raise ProviderError(name, "unknown provider")


__all__ = [
    "ChatMessage", "ChatProvider", "ChatResult", "MockProvider", "ProviderError", "Usage",
    "make_provider",
]
