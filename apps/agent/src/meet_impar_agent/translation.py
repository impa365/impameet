"""Text translation for live captions.

The room's own language model is the translator: it already has the admin's provider, key and
model, so translated captions work wherever the agent works. The prompt is deliberately strict
(translation only, no commentary) because its output goes straight to a viewer's screen.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Protocol

import httpx

from .languages import LANGUAGES

logger = logging.getLogger("meet_impar_agent.translation")


class TextTranslator(Protocol):
    """Anything that turns one finished utterance into another language."""

    async def translate(self, text: str, target: str) -> str | None: ...

    async def aclose(self) -> None: ...


LANGUAGE_NAMES = {"pt": "Brazilian Portuguese", "en": "English", "es": "Spanish"}
MAX_CACHE_ENTRIES = 512
MIN_OUTPUT_TOKENS = 512
MAX_OUTPUT_TOKENS = 2048
MIN_QUOTED_LENGTH = 2
REQUEST_TIMEOUT_S = 15.0
RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
RETRY_DELAYS_S = (0.5, 1.5)

SYSTEM_PROMPT = (
    "You are a simultaneous interpreter in a live meeting. Translate the user's utterance "
    "into {language}. Preserve names, numbers, acronyms and technical terms exactly. Keep the "
    "meaning, tone and level of formality. Return only the translation: no quotes, labels, "
    "commentary or explanations. If the utterance is already in {language}, return it unchanged."
)


def _clean(text: str) -> str:
    value = text.strip()
    if len(value) >= MIN_QUOTED_LENGTH and value[0] in "\"'“”" and value[-1] in "\"'“”":
        value = value[1:-1].strip()
    return value


class Translator:
    """Translates finished utterances with an OpenAI-compatible chat endpoint."""

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str,
        max_tokens: int,
        timeout_s: float = REQUEST_TIMEOUT_S,
        transport: httpx.AsyncBaseTransport | None = None,
        concurrency: int = 2,
    ) -> None:
        self._url = f"{base_url.rstrip('/')}/chat/completions"
        self._api_key = api_key
        self._model = model
        self._max_tokens = max(MIN_OUTPUT_TOKENS, min(max_tokens, MAX_OUTPUT_TOKENS))
        self._timeout = timeout_s
        self._client = httpx.AsyncClient(timeout=timeout_s, transport=transport)
        self._slots = asyncio.Semaphore(concurrency)
        self._cache: dict[tuple[str, str], str] = {}

    async def translate(self, text: str, target: str) -> str | None:
        """The utterance in ``target``, or None when the provider failed or said nothing."""
        source = text.strip()
        if not source or target not in LANGUAGES:
            return None
        cached = self._cache.get((target, source))
        if cached is not None:
            return cached

        language = LANGUAGE_NAMES.get(target, target)
        payload: dict[str, Any] = {
            "model": self._model,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT.format(language=language)},
                {"role": "user", "content": source},
            ],
            "temperature": 0,
            "max_tokens": self._max_tokens,
        }
        async with self._slots:
            translated: str | None = None
            for attempt in range(len(RETRY_DELAYS_S) + 1):
                if attempt:
                    await asyncio.sleep(RETRY_DELAYS_S[attempt - 1])
                try:
                    res = await self._client.post(
                        self._url,
                        json=payload,
                        headers={"Authorization": f"Bearer {self._api_key}"},
                    )
                    res.raise_for_status()
                    body = res.json()
                    translated = _clean(body["choices"][0]["message"]["content"] or "")
                    break
                except httpx.HTTPStatusError as exc:
                    status = exc.response.status_code
                    if status in RETRY_STATUSES and attempt < len(RETRY_DELAYS_S):
                        logger.warning("translation retrying", extra={"status": status})
                        continue
                    logger.warning(
                        "translation failed", extra={"error": "HTTPStatusError", "status": status}
                    )
                    return None
                except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as exc:
                    logger.warning("translation failed", extra={"error": type(exc).__name__})
                    return None

        if not translated:
            return None
        if len(self._cache) >= MAX_CACHE_ENTRIES:
            self._cache.clear()
        self._cache[(target, source)] = translated
        return translated

    async def aclose(self) -> None:
        await self._client.aclose()
