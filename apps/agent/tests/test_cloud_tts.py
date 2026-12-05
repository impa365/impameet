from __future__ import annotations

import base64
import io
import json
import wave
from collections.abc import AsyncIterator
from typing import Any

import httpx
from livekit import rtc

from meet_impar_agent.cloud_tts import AzureTts, GoogleTts, _wav_frames


class Tokens:
    def __init__(self, token: str | None = "token-123") -> None:  # noqa: S107
        self.value = token
        self.calls = 0

    async def token(self) -> str | None:
        self.calls += 1
        return self.value


def wav_bytes(rate: int = 24_000, samples: int = 480) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(b"\x10\x00" * samples)
    return buffer.getvalue()


async def collect(frames: AsyncIterator[rtc.AudioFrame]) -> list[rtc.AudioFrame]:
    return [frame async for frame in frames]


def test_wav_frames_cuts_into_20ms_chunks_and_resamples() -> None:
    frames = _wav_frames(wav_bytes(samples=960))
    assert len(frames) == 2
    assert all(frame.sample_rate == 24_000 for frame in frames)
    assert all(frame.num_channels == 1 for frame in frames)
    assert all(frame.samples_per_channel == 480 for frame in frames)

    resampled = _wav_frames(wav_bytes(rate=48_000, samples=960))
    assert resampled
    assert all(frame.sample_rate == 24_000 for frame in resampled)

    assert _wav_frames(b"not a wav") == []
    assert _wav_frames(wav_bytes(samples=0)) == []


async def test_google_tts_posts_the_voice_and_returns_frames() -> None:
    requests: list[dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(json.loads(request.content))
        return httpx.Response(200, json={"audioContent": base64.b64encode(wav_bytes()).decode()})

    tokens = Tokens()
    tts = GoogleTts(tokens, {"en": "en-US-Wavenet-D"}, transport=httpx.MockTransport(handler))
    frames = await collect(tts.synthesize("Hello", "en"))
    assert frames
    assert requests[0]["voice"] == {"languageCode": "en-US", "name": "en-US-Wavenet-D"}
    assert requests[0]["input"] == {"text": "Hello"}
    assert tokens.calls == 1
    await tts.aclose()


async def test_google_tts_fails_softly() -> None:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(500)

    tts = GoogleTts(Tokens(), {}, transport=httpx.MockTransport(handler))
    assert await collect(tts.synthesize("Hello", "en")) == []
    await tts.aclose()

    missing = GoogleTts(Tokens(None), {}, transport=httpx.MockTransport(handler))
    assert await collect(missing.synthesize("Hello", "en")) == []
    await missing.aclose()


async def test_azure_tts_escapes_ssml_and_returns_frames() -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, content=wav_bytes())

    tts = AzureTts(
        "azure-key-123",
        "brazilsouth",
        {"pt": "pt-BR-FranciscaNeural"},
        transport=httpx.MockTransport(handler),
    )
    frames = await collect(tts.synthesize("Bom <dia>", "pt"))
    assert frames
    assert requests[0].headers["Ocp-Apim-Subscription-Key"] == "azure-key-123"
    assert b"Bom &lt;dia&gt;" in requests[0].content
    assert b'name="pt-BR-FranciscaNeural"' in requests[0].content
    await tts.aclose()


async def test_azure_tts_skips_missing_voice_and_provider_errors() -> None:
    called = False

    def handler(_: httpx.Request) -> httpx.Response:
        nonlocal called
        called = True
        return httpx.Response(500)

    tts = AzureTts("key", "region", {}, transport=httpx.MockTransport(handler))
    assert await collect(tts.synthesize("Hello", "en")) == []
    assert not called  # an unknown language has no voice, so no request is made
    await tts.aclose()

    failing = AzureTts(
        "key", "region", {"en": "en-US-AriaNeural"}, transport=httpx.MockTransport(handler)
    )
    assert await collect(failing.synthesize("Hello", "en")) == []
    await failing.aclose()
