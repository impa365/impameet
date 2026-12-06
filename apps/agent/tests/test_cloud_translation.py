from __future__ import annotations

import json
from typing import Any

import httpx
import pytest
from pydantic import SecretStr

from meet_impar_agent import cloud_translation
from meet_impar_agent.cloud_translation import (
    AzureTranslator,
    GoogleTokenClient,
    GoogleTranslator,
)
from meet_impar_agent.config import PlatformSettings


class Tokens:
    def __init__(self, token: str | None = "token-123") -> None:  # noqa: S107
        self.value = token
        self.calls = 0

    async def token(self) -> str | None:
        self.calls += 1
        return self.value


def google_translation(text: str = "Hello", target: str = "en") -> httpx.Response:
    return httpx.Response(
        200,
        json={"data": {"translations": [{"translatedText": text}]}},
    )


def azure_translation(text: str = "Hello") -> httpx.Response:
    return httpx.Response(200, json=[{"translations": [{"text": text}]}])


async def test_google_translation_unescapes_and_caches(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(cloud_translation, "RETRY_DELAYS_S", (0, 0))
    calls: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(json.loads(request.content))
        return google_translation("Ol&#39;a")

    tts = GoogleTranslator(Tokens(), transport=httpx.MockTransport(handler))
    assert await tts.translate("  hello  ", "en") == "Ol'a"
    assert await tts.translate("hello", "en") == "Ol'a"
    assert len(calls) == 1
    assert calls[0] == {"q": "hello", "target": "en", "format": "text"}
    await tts.aclose()


async def test_google_translation_retries_and_handles_failures(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(cloud_translation, "RETRY_DELAYS_S", (0, 0))
    statuses = iter([503, 200])

    def handler(_: httpx.Request) -> httpx.Response:
        status = next(statuses)
        return google_translation() if status == 200 else httpx.Response(status)

    retry = GoogleTranslator(Tokens(), transport=httpx.MockTransport(handler))
    assert await retry.translate("hello", "en") == "Hello"
    await retry.aclose()

    async def broken(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("offline")

    offline = GoogleTranslator(Tokens(), transport=httpx.MockTransport(broken))
    assert await offline.translate("hello", "en") is None
    await offline.aclose()

    no_token = GoogleTranslator(Tokens(None), transport=httpx.MockTransport(handler))
    assert await no_token.translate("hello", "en") is None
    await no_token.aclose()


async def test_google_translation_rejects_bad_bodies(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(cloud_translation, "RETRY_DELAYS_S", (0, 0))

    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"data": {}})

    translator = GoogleTranslator(Tokens(), transport=httpx.MockTransport(handler))
    assert await translator.translate("hello", "en") is None
    assert await translator.translate("", "en") is None
    await translator.aclose()


async def test_azure_translation_and_cache() -> None:
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return azure_translation("Hola")

    translator = AzureTranslator(
        "azure-key-123", "brazilsouth", transport=httpx.MockTransport(handler)
    )
    assert await translator.translate("hello", "es") == "Hola"
    assert await translator.translate("hello", "es") == "Hola"
    assert len(calls) == 1
    assert calls[0].headers["Ocp-Apim-Subscription-Key"] == "azure-key-123"
    assert calls[0].headers["Ocp-Apim-Subscription-Region"] == "brazilsouth"
    assert calls[0].url.params["to"] == "es"
    await translator.aclose()


async def test_azure_translation_handles_failures() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(401)

    translator = AzureTranslator(
        "azure-key-123", "brazilsouth", transport=httpx.MockTransport(handler)
    )
    assert await translator.translate("hello", "es") is None
    await translator.aclose()


async def test_google_token_client_caches_and_fails_softly() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={"token": "google-token"})

    platform = PlatformSettings(
        url="http://platform:3000",  # type: ignore[arg-type]
        token=SecretStr("internal-token"),
    )
    client = GoogleTokenClient(platform, transport=httpx.MockTransport(handler))
    assert await client.token() == "google-token"
    assert await client.token() == "google-token"
    assert len(requests) == 1
    assert requests[0].headers["x-internal-token"] == "internal-token"
    await client.aclose()

    def denied(_: httpx.Request) -> httpx.Response:
        return httpx.Response(502, json={"error": "nope"})

    failed = GoogleTokenClient(platform, transport=httpx.MockTransport(denied))
    assert await failed.token() is None
    await failed.aclose()

    missing = GoogleTokenClient(None, transport=httpx.MockTransport(denied))
    assert await missing.token() is None
    await missing.aclose()
