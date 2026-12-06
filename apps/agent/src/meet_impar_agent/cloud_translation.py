"""Text translation through Google Cloud Translation or Azure Translator.

The room's engine decides the provider; both return one finished sentence at a time. Google
uses a short-lived OAuth token minted by the platform (the service account never reaches the
worker); Azure uses the subscription key and region.
"""

from __future__ import annotations

import asyncio
import html
import logging
from typing import Any, Protocol

import httpx

from .config import PlatformSettings

logger = logging.getLogger("meet_impar_agent.cloud_translation")

GOOGLE_TRANSLATE_URL = "https://translation.googleapis.com/language/translate/v2"
AZURE_TRANSLATE_URL = "https://api.cognitive.microsofttranslator.com/translate"
REQUEST_TIMEOUT_S = 15.0
RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
RETRY_DELAYS_S = (0.5, 1.5)
MAX_CACHE_ENTRIES = 512
GOOGLE_TOKEN_TTL_S = 50 * 60


class TokenSource(Protocol):
    async def token(self) -> str | None: ...


class GoogleTokenClient:
    """Fetches a Google access token from the platform's internal API and caches it."""

    def __init__(
        self,
        platform: PlatformSettings | None,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._platform = platform
        self._client = httpx.AsyncClient(timeout=REQUEST_TIMEOUT_S, transport=transport)
        self._token: str | None = None
        self._expires = 0.0
        self._lock = asyncio.Lock()

    async def token(self) -> str | None:
        platform = self._platform
        if platform is None:
            return None
        now = asyncio.get_running_loop().time()
        if self._token and now < self._expires - 60:
            return self._token
        async with self._lock:
            now = asyncio.get_running_loop().time()
            if self._token and now < self._expires - 60:
                return self._token
            url = f"{str(platform.url).rstrip('/')}/api/internal/translation/google-token"
            try:
                res = await self._client.get(
                    url,
                    headers={"x-internal-token": platform.token.get_secret_value()},
                )
                res.raise_for_status()
                body = res.json()
                token = body.get("token") if isinstance(body, dict) else None
                if not isinstance(token, str) or not token:
                    return None
                self._token = token
                self._expires = now + GOOGLE_TOKEN_TTL_S
                return token
            except (httpx.HTTPError, ValueError) as exc:
                logger.warning("google token failed", extra={"error": type(exc).__name__})
                return None

    async def aclose(self) -> None:
        await self._client.aclose()


class _Cache:
    def __init__(self) -> None:
        self._items: dict[tuple[str, str], str] = {}

    def get(self, target: str, text: str) -> str | None:
        return self._items.get((target, text))

    def put(self, target: str, text: str, translated: str) -> None:
        if len(self._items) >= MAX_CACHE_ENTRIES:
            self._items.clear()
        self._items[(target, text)] = translated


async def _retry_post(
    client: httpx.AsyncClient,
    url: str,
    *,
    headers: dict[str, str],
    json: Any,
) -> httpx.Response | None:
    for attempt in range(len(RETRY_DELAYS_S) + 1):
        if attempt:
            await asyncio.sleep(RETRY_DELAYS_S[attempt - 1])
        try:
            res = await client.post(url, headers=headers, json=json)
        except httpx.HTTPError as exc:
            logger.warning("provider translation failed", extra={"error": type(exc).__name__})
            return None
        if res.status_code in RETRY_STATUSES and attempt < len(RETRY_DELAYS_S):
            logger.warning("provider translation retrying", extra={"status": res.status_code})
            continue
        return res
    return None


class GoogleTranslator:
    def __init__(
        self,
        tokens: TokenSource,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._tokens = tokens
        self._client = httpx.AsyncClient(timeout=REQUEST_TIMEOUT_S, transport=transport)
        self._cache = _Cache()

    async def translate(self, text: str, target: str) -> str | None:
        source = text.strip()
        if not source:
            return None
        cached = self._cache.get(target, source)
        if cached is not None:
            return cached
        translated = await self._google(source, target)
        if translated:
            self._cache.put(target, source, translated)
        return translated

    async def _google(self, text: str, target: str) -> str | None:
        token = await self._tokens.token()
        if not token:
            return None
        res = await _retry_post(
            self._client,
            GOOGLE_TRANSLATE_URL,
            headers={"Authorization": f"Bearer {token}"},
            json={"q": text, "target": target, "format": "text"},
        )
        if res is None or not res.is_success:
            if res is not None:
                logger.warning("google translation failed", extra={"status": res.status_code})
            return None
        try:
            body = res.json()
            return html.unescape(str(body["data"]["translations"][0]["translatedText"]).strip())
        except (KeyError, IndexError, TypeError, ValueError):
            logger.warning("google translation returned an unexpected body")
            return None

    async def aclose(self) -> None:
        await self._client.aclose()


class AzureTranslator:
    def __init__(
        self,
        key: str,
        region: str,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._key = key
        self._region = region
        self._client = httpx.AsyncClient(timeout=REQUEST_TIMEOUT_S, transport=transport)
        self._cache = _Cache()

    async def translate(self, text: str, target: str) -> str | None:
        source = text.strip()
        if not source:
            return None
        cached = self._cache.get(target, source)
        if cached is not None:
            return cached
        translated = await self._azure(source, target)
        if translated:
            self._cache.put(target, source, translated)
        return translated

    async def _azure(self, text: str, target: str) -> str | None:
        res = await _retry_post(
            self._client,
            f"{AZURE_TRANSLATE_URL}?api-version=3.0&to={target}",
            headers={
                "Ocp-Apim-Subscription-Key": self._key,
                "Ocp-Apim-Subscription-Region": self._region,
            },
            json=[{"Text": text}],
        )
        if res is None or not res.is_success:
            if res is not None:
                logger.warning("azure translation failed", extra={"status": res.status_code})
            return None
        try:
            body = res.json()
            return str(body[0]["translations"][0]["text"]).strip()
        except (KeyError, IndexError, TypeError, ValueError):
            logger.warning("azure translation returned an unexpected body")
            return None

    async def aclose(self) -> None:
        await self._client.aclose()
