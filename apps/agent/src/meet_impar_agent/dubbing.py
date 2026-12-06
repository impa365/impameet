"""Live dubbing: one translated audio channel per language.

The captions worker already hears every microphone and transcribes it. This module takes those
finished utterances, translates them and speaks them with a Fish voice into a per-language audio
track (`impa.dub.pt`, `impa.dub.en`, ...). Listeners pick the language and mute the original.

The catalogue is optional. With no catalogue the agent's own voice per language is used; with
one, each participant gets a stable voice from it (the speaker may pin one later).
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

from livekit import rtc
from livekit.agents import tts

from .languages import LANGUAGES, base_language
from .pipeline import build_tts
from .profile import TtsLatency
from .providers import SpeechProvider

logger = logging.getLogger("meet_impar_agent.dubbing")

DUB_TRACK_PREFIX = "impa.dub."
DUB_LANGUAGE_ATTRIBUTE = "impa.dubLang"
VOICE_ATTRIBUTE = "impa.voice"
OUTPUT_SAMPLE_RATE = 48_000
QUEUE_FRAMES = 100
TRANSLATE = Callable[[str, str], Awaitable[str | None]]
SYNTHESIZE = Callable[[str, str], AsyncIterator[rtc.AudioFrame]]


@dataclass(frozen=True)
class DubVoice:
    voice_id: str
    languages: tuple[str, ...]
    name: str = ""
    is_default: bool = False


@dataclass
class _Channel:
    source: rtc.AudioSource
    track: rtc.LocalAudioTrack
    queue: asyncio.Queue[rtc.AudioFrame | None] = field(
        default_factory=lambda: asyncio.Queue(QUEUE_FRAMES)
    )
    player: asyncio.Task[None] | None = None


def _voices(raw: object) -> tuple[DubVoice, ...]:
    if not isinstance(raw, (list, tuple)):
        return ()
    voices: list[DubVoice] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        voice_id = item.get("voiceId")
        languages = item.get("languages")
        name = item.get("name")
        if not isinstance(voice_id, str) or not voice_id:
            continue
        languages = (
            tuple(lang for lang in languages if isinstance(lang, str) and lang in LANGUAGES)
            if isinstance(languages, list)
            else ()
        )
        if not languages:
            continue
        voices.append(
            DubVoice(
                voice_id=voice_id,
                languages=languages,
                name=name if isinstance(name, str) else "",
                is_default=item.get("isDefault") is True,
            )
        )
    return tuple(voices)


class Dubber:
    """Publishes translated audio channels and speaks the meeting into them."""

    def __init__(
        self,
        room: rtc.Room,
        *,
        translate: TRANSLATE,
        languages: tuple[str, ...],
        voices: object = (),
        fallback_voices: dict[str, str] | None = None,
        fallback_voice: str | None = None,
        tts_provider: SpeechProvider,
        tts_model: str,
        tts_api_key: str,
        tts_latency: TtsLatency | None,
        synthesize: SYNTHESIZE | None = None,
    ) -> None:
        self._room = room
        self._translate = translate
        self._languages = tuple(lang for lang in LANGUAGES if lang in languages)
        self._voices = _voices(voices)
        self._fallback = dict(fallback_voices or {})
        self._fallback_voice = fallback_voice
        self._tts_provider = tts_provider
        self._tts_model = tts_model
        self._tts_api_key = tts_api_key
        self._tts_latency = tts_latency
        self._synthesize = synthesize
        self._channels: dict[str, _Channel] = {}
        self._tts: dict[str, tts.TTS[Any]] = {}
        self._assigned: dict[tuple[str, str], str] = {}
        self._used: dict[str, set[str]] = {}
        self._lock = asyncio.Lock()

    def _catalogue(self, language: str) -> list[DubVoice]:
        found = [voice for voice in self._voices if language in voice.languages]
        if found:
            return found
        return []

    def _fallback_for(self, language: str) -> str | None:
        return self._fallback.get(language) or self._fallback_voice

    def _has_voice(self, language: str) -> bool:
        return bool(self._catalogue(language) or self._fallback_for(language))

    async def start(self) -> None:
        """Publish one audio track per language that has a voice."""
        if self._synthesize is None and self._tts_provider != "fish":
            logger.warning("dubbing needs the Fish TTS provider")
            return
        for language in self._languages:
            if not self._has_voice(language):
                logger.warning("no voice for dubbing language", extra={"language": language})
                continue
            source = rtc.AudioSource(OUTPUT_SAMPLE_RATE, 1)
            track = rtc.LocalAudioTrack.create_audio_track(f"{DUB_TRACK_PREFIX}{language}", source)
            try:
                await self._room.local_participant.publish_track(
                    track,
                    rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE),
                )
            except Exception as exc:  # the worker keeps captions even if publishing fails
                logger.warning(
                    "could not publish dubbing track", extra={"error": type(exc).__name__}
                )
                continue
            channel = _Channel(source=source, track=track)
            channel.player = asyncio.create_task(self._play(channel))
            self._channels[language] = channel

    def requested_languages(self) -> list[str]:
        """Languages at least one viewer asked to hear, in a stable order."""
        requested: set[str] = set()
        for participant in self._room.remote_participants.values():
            if participant.kind == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT:
                continue
            language = base_language((participant.attributes or {}).get(DUB_LANGUAGE_ATTRIBUTE))
            if language in self._languages and language in self._channels:
                requested.add(language)
        return [language for language in self._languages if language in requested]

    def _pick_voice(self, identity: str, language: str) -> str | None:
        """Stable per speaker; the speaker's chosen voice wins when it supports the language."""
        participant = self._room.remote_participants.get(identity)
        chosen = (participant.attributes or {}).get(VOICE_ATTRIBUTE) if participant else None
        catalogue = self._catalogue(language)
        if chosen and any(voice.voice_id == chosen for voice in catalogue):
            return chosen
        if not catalogue:
            return self._fallback_for(language)

        key = (identity, language)
        if key in self._assigned:
            return self._assigned[key]
        used = self._used.setdefault(language, set())
        digest = hashlib.sha256(f"{identity}:{language}".encode()).digest()
        start = int.from_bytes(digest[:4], "big") % len(catalogue)
        choice = catalogue[start]
        for offset in range(len(catalogue)):
            candidate = catalogue[(start + offset) % len(catalogue)]
            if candidate.voice_id not in used:
                choice = candidate
                break
        used.add(choice.voice_id)
        self._assigned[key] = choice.voice_id
        return choice.voice_id

    async def say(self, identity: str, text: str, language: str) -> None:
        """Translate and speak one finished utterance into a language channel."""
        channel = self._channels.get(language)
        if channel is None or not text.strip():
            return
        translated = await self._translate(text, language)
        if not translated:
            return
        voice_id = self._pick_voice(identity, language)
        if not voice_id:
            return
        try:
            resampler = rtc.AudioResampler(24_000, OUTPUT_SAMPLE_RATE)
            async for frame in self._frames(translated, language, voice_id):
                for pushed in resampler.push(frame):
                    if channel.queue.full():
                        continue
                    await channel.queue.put(pushed)
            for frame in resampler.flush():
                if not channel.queue.full():
                    await channel.queue.put(frame)
        except Exception as exc:
            logger.warning("dubbing synthesis failed", extra={"error": type(exc).__name__})

    async def _frames(
        self, text: str, language: str, voice_id: str
    ) -> AsyncIterator[rtc.AudioFrame]:
        """Audio frames from the provider engine (Google/Azure) or from the Fish voice."""
        if self._synthesize is not None:
            async for frame in self._synthesize(text, language):
                yield frame
            return
        engine = self._tts.get(voice_id)
        if engine is None:
            try:
                engine = build_tts(
                    self._tts_provider,
                    voice_id=voice_id,
                    model=self._tts_model,
                    api_key=self._tts_api_key,
                    latency=self._tts_latency,
                )
            except Exception as exc:
                logger.warning(
                    "could not build a dubbing voice", extra={"error": type(exc).__name__}
                )
                return
            self._tts[voice_id] = engine
        async for event in engine.synthesize(text):
            yield event.frame

    async def _play(self, channel: _Channel) -> None:
        while True:
            frame = await channel.queue.get()
            if frame is None:
                return
            try:
                await channel.source.capture_frame(frame)
            except Exception:
                return

    async def close(self) -> None:
        for channel in self._channels.values():
            if channel.player is not None:
                channel.player.cancel()
            with contextlib.suppress(Exception):
                await channel.source.aclose()
            with contextlib.suppress(Exception):
                await self._room.local_participant.unpublish_track(channel.track.sid)
        self._channels.clear()
        for engine in self._tts.values():
            with contextlib.suppress(Exception):
                await engine.aclose()
        self._tts.clear()
