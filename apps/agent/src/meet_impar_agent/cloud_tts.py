"""Dubbing voices through Google Cloud Text-to-Speech or Azure Speech.

Both return a WAV file for one finished utterance; the worker turns it into 24 kHz frames and
the dubber resamples them to the 48 kHz track. No Fish catalogue is involved: the platform
sends one voice per language for the room's engine.
"""

from __future__ import annotations

import base64
import html
import io
import logging
import wave
from collections.abc import AsyncIterator

import httpx
from livekit import rtc

from .cloud_translation import TokenSource

logger = logging.getLogger("meet_impar_agent.cloud_tts")

GOOGLE_TTS_URL = "https://texttospeech.googleapis.com/v1/text:synthesize"
AZURE_TTS_URL = "https://{region}.tts.speech.microsoft.com/cognitiveservices/v1"
LANGUAGE_CODES = {"pt": "pt-BR", "en": "en-US", "es": "es-ES"}
DEFAULT_VOICES = {
    "google": {
        "pt": "pt-BR-Wavenet-A",
        "en": "en-US-Wavenet-D",
        "es": "es-ES-Wavenet-B",
    },
    "azure": {
        "pt": "pt-BR-FranciscaNeural",
        "en": "en-US-AriaNeural",
        "es": "es-ES-ElviraNeural",
    },
}
TARGET_RATE = 24_000
FRAME_SAMPLES = 480  # 20 ms at 24 kHz
REQUEST_TIMEOUT_S = 20.0


def _wav_frames(data: bytes) -> list[rtc.AudioFrame]:
    """PCM frames from a mono 16-bit WAV, resampled to 24 kHz and cut into 20 ms chunks."""
    try:
        with wave.open(io.BytesIO(data)) as wav:
            if wav.getnchannels() != 1 or wav.getsampwidth() != 2:  # noqa: PLR2004
                logger.warning("provider TTS returned an unsupported WAV")
                return []
            rate = wav.getframerate()
            pcm = wav.readframes(wav.getnframes())
    except (wave.Error, EOFError):
        logger.warning("provider TTS returned an invalid WAV")
        return []
    if not pcm:
        return []
    frame = rtc.AudioFrame(
        data=pcm,
        sample_rate=rate,
        num_channels=1,
        samples_per_channel=len(pcm) // 2,
    )
    frames: list[rtc.AudioFrame] = []
    if rate == TARGET_RATE:
        frames.append(frame)
    else:
        resampler = rtc.AudioResampler(rate, TARGET_RATE)
        frames.extend(resampler.push(frame))
        frames.extend(resampler.flush())
    chunk_bytes = FRAME_SAMPLES * 2
    out: list[rtc.AudioFrame] = []
    for item in frames:
        raw = bytes(item.data)
        for start in range(0, len(raw), chunk_bytes):
            piece = raw[start : start + chunk_bytes]
            if not piece:
                continue
            out.append(
                rtc.AudioFrame(
                    data=piece,
                    sample_rate=TARGET_RATE,
                    num_channels=1,
                    samples_per_channel=len(piece) // 2,
                )
            )
    return out


class GoogleTts:
    def __init__(
        self,
        tokens: TokenSource,
        voices: dict[str, str],
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._tokens = tokens
        self._voices = {**DEFAULT_VOICES["google"], **voices}
        self._client = httpx.AsyncClient(timeout=REQUEST_TIMEOUT_S, transport=transport)

    async def synthesize(self, text: str, language: str) -> AsyncIterator[rtc.AudioFrame]:
        if not text.strip():
            return
        token = await self._tokens.token()
        if not token:
            return
        code = LANGUAGE_CODES.get(language, "en-US")
        voice = self._voices.get(language)
        payload: dict[str, object] = {
            "input": {"text": text},
            "voice": {"languageCode": code, **({"name": voice} if voice else {})},
            "audioConfig": {"audioEncoding": "LINEAR16", "sampleRateHertz": TARGET_RATE},
        }
        try:
            res = await self._client.post(
                GOOGLE_TTS_URL,
                headers={"Authorization": f"Bearer {token}"},
                json=payload,
            )
        except httpx.HTTPError as exc:
            logger.warning("google TTS failed", extra={"error": type(exc).__name__})
            return
        if not res.is_success:
            logger.warning("google TTS failed", extra={"status": res.status_code})
            return
        try:
            encoded = res.json()["audioContent"]
            data = base64.b64decode(encoded)
        except (KeyError, TypeError, ValueError):
            logger.warning("google TTS returned an unexpected body")
            return
        for frame in _wav_frames(data):
            yield frame

    async def aclose(self) -> None:
        await self._client.aclose()


class AzureTts:
    def __init__(
        self,
        key: str,
        region: str,
        voices: dict[str, str],
        *,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self._key = key
        self._region = region
        self._voices = {**DEFAULT_VOICES["azure"], **voices}
        self._client = httpx.AsyncClient(timeout=REQUEST_TIMEOUT_S, transport=transport)

    async def synthesize(self, text: str, language: str) -> AsyncIterator[rtc.AudioFrame]:
        if not text.strip():
            return
        code = LANGUAGE_CODES.get(language, "en-US")
        voice = self._voices.get(language)
        if not voice:
            return
        ssml = (
            '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" '
            f'xml:lang="{code}"><voice name="{html.escape(voice)}">'
            f"{html.escape(text)}</voice></speak>"
        )
        try:
            res = await self._client.post(
                AZURE_TTS_URL.format(region=self._region),
                headers={
                    "Ocp-Apim-Subscription-Key": self._key,
                    "Content-Type": "application/ssml+xml",
                    "X-Microsoft-OutputFormat": "riff-24khz-16bit-mono-pcm",
                    "User-Agent": "impa-meet",
                },
                content=ssml.encode("utf-8"),
            )
        except httpx.HTTPError as exc:
            logger.warning("azure TTS failed", extra={"error": type(exc).__name__})
            return
        if not res.is_success:
            logger.warning("azure TTS failed", extra={"status": res.status_code})
            return
        for frame in _wav_frames(res.content):
            yield frame

    async def aclose(self) -> None:
        await self._client.aclose()
