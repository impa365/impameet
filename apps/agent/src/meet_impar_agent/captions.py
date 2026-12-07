"""Live captions: one speech-to-text stream per participant, shown to the room, saved at the end.

Runs instead of the voice agent when a room dispatches the worker with ``{"mode": "captions"}``.
The voice agent's own speech is relayed from its transcription stream, so the saved transcript
covers humans and AI alike.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any

import httpx
from livekit import rtc
from livekit.agents import AutoSubscribe, JobContext, stt

from .cloud_translation import AzureTranslator, GoogleTokenClient, GoogleTranslator
from .cloud_tts import AzureTts, GoogleTts
from .config import PlatformSettings, Settings
from .dubbing import Dubber
from .languages import LANGUAGES, base_language, guess_language
from .pipeline import build_stt
from .profile import AgentProfile, agent_id_from_metadata, load_profile, load_transcriber
from .translation import TextTranslator, Translator

logger = logging.getLogger("meet_impar_agent.captions")

CAPTIONS_TOPIC = "impa.captions"
TRANSLATION_TOPIC = "impa.translation"
CAPTION_LANGUAGE_ATTRIBUTE = "impa.captionLang"
MODE_ATTRIBUTE = "impa.mode"
AGENT_TRANSCRIPTION_TOPIC = "lk.transcription"
SAVE_TIMEOUT_S = 10.0
MAX_LINES = 20_000

Publish = Callable[[str, str, str, bool, str, str | None], Awaitable[None]]


@dataclass(frozen=True)
class TranslationConfig:
    """What the room asked the captioner to translate, parsed from the dispatch or live data."""

    mode: str
    engine: str
    languages: tuple[str, ...]
    voices: tuple[dict[str, object], ...] = ()

    @property
    def captions(self) -> bool:
        return self.mode in ("captions", "both")

    @property
    def dubbing(self) -> bool:
        return self.mode in ("dubbing", "both")

    @property
    def enabled(self) -> bool:
        """A mode and at least one language; the provider itself is checked when it is built."""
        return (self.captions or self.dubbing) and bool(self.languages)


def _translation(raw: object) -> TranslationConfig | None:
    if not isinstance(raw, dict):
        return None
    mode = raw.get("mode")
    engine = raw.get("engine")
    languages = raw.get("languages")
    if not isinstance(mode, str) or mode not in ("off", "captions", "dubbing", "both"):
        return None
    if not isinstance(engine, str) or engine not in ("fish", "google", "azure"):
        engine = "fish"
    languages = (
        tuple(lang for lang in languages if isinstance(lang, str) and lang in LANGUAGES)
        if isinstance(languages, list)
        else ()
    )
    raw_voices = raw.get("voices")
    voices = (
        tuple(voice for voice in raw_voices if isinstance(voice, dict))
        if isinstance(raw_voices, list)
        else ()
    )
    return TranslationConfig(mode=mode, engine=engine, languages=languages, voices=voices)


def translation_from_metadata(metadata: str | None) -> TranslationConfig | None:
    """The translation block the platform puts in the captions dispatch metadata."""
    if not isinstance(metadata, str) or not metadata:
        return None
    try:
        data = json.loads(metadata)
    except ValueError:
        return None
    return _translation(data.get("translation")) if isinstance(data, dict) else None


def translation_from_payload(payload: bytes | str) -> TranslationConfig | None:
    """The live settings the platform sends when the organizer changes translation."""
    try:
        data = json.loads(payload)
    except (TypeError, ValueError):
        return None
    return _translation(data.get("translation")) if isinstance(data, dict) else None


@dataclass
class Transcript:
    started_at: float = field(default_factory=time.time)
    lines: list[dict[str, Any]] = field(default_factory=list)

    def add(self, identity: str, name: str, text: str, *, now: float | None = None) -> None:
        if len(self.lines) >= MAX_LINES:
            return
        at = round((time.time() if now is None else now) - self.started_at, 1)
        self.lines.append({"at": at, "identity": identity, "name": name, "text": text})

    def payload(self, room: str) -> dict[str, Any]:
        return {
            "room": room,
            "startedAt": self.started_at,
            "endedAt": time.time(),
            "lines": self.lines,
        }


def caption_message(
    identity: str,
    name: str,
    text: str,
    *,
    final: bool,
    segment: str,
    lang: str = "und",
    translated: bool = False,
) -> str:
    return json.dumps(
        {
            "identity": identity,
            "name": name,
            "text": text,
            "final": final,
            "id": segment,
            "lang": lang,
            "translated": translated,
        },
        ensure_ascii=False,
    )


async def transcribe_track(
    engine: stt.STT[Any], participant: rtc.RemoteParticipant, track: rtc.Track, publish: Publish
) -> None:
    """Feeds one participant's microphone to STT and publishes every (interim/final) result."""
    stream = engine.stream()
    audio = rtc.AudioStream(track, sample_rate=16_000, num_channels=1)

    async def pump() -> None:
        async for event in audio:
            stream.push_frame(event.frame)
        stream.end_input()

    pumping = asyncio.create_task(pump())
    segment = uuid.uuid4().hex
    try:
        async for event in stream:
            if event.type not in (
                stt.SpeechEventType.INTERIM_TRANSCRIPT,
                stt.SpeechEventType.FINAL_TRANSCRIPT,
            ):
                continue
            text = event.alternatives[0].text.strip() if event.alternatives else ""
            if not text:
                continue
            final = event.type == stt.SpeechEventType.FINAL_TRANSCRIPT
            name = participant.name or participant.identity
            language = event.alternatives[0].language if event.alternatives else None
            await publish(participant.identity, name, text, final, segment, language)
            if final:
                segment = uuid.uuid4().hex
    finally:
        pumping.cancel()
        with contextlib.suppress(Exception):
            await stream.aclose()
        with contextlib.suppress(Exception):
            await audio.aclose()


def _is_agent(participant: rtc.Participant) -> bool:
    return participant.kind == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT


async def save_transcript(
    platform: PlatformSettings | None,
    transcript: Transcript,
    room: str,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> bool:
    if platform is None or not transcript.lines:
        return False
    url = f"{str(platform.url).rstrip('/')}/api/internal/transcripts"
    try:
        async with httpx.AsyncClient(timeout=SAVE_TIMEOUT_S, transport=transport) as client:
            res = await client.post(
                url,
                json=transcript.payload(room),
                headers={"x-internal-token": platform.token.get_secret_value()},
            )
    except httpx.HTTPError:
        logger.warning("could not save the transcript")
        return False
    if not res.is_success:
        logger.warning("platform refused the transcript (%s)", res.status_code)
    return res.is_success


class Captioner:
    """Tracks the room's microphones and keeps one transcription task per audio track."""

    def __init__(
        self,
        room: rtc.Room,
        engine: stt.STT[Any],
        transcript: Transcript,
        *,
        translation: TranslationConfig | None = None,
        translator: TextTranslator | None = None,
        dubber: Dubber | None = None,
    ) -> None:
        self._room = room
        self._engine = engine
        self._transcript = transcript
        self._translation = translation
        self._translator = translator
        self._dubber = dubber
        self._tasks: dict[str, asyncio.Task[None]] = {}

    async def _send(self, message: str) -> None:
        with contextlib.suppress(Exception):
            await self._room.local_participant.send_text(message, topic=CAPTIONS_TOPIC)

    def _requested_targets(self) -> list[str]:
        """Languages at least one viewer asked for; translating unused languages costs money."""
        if (
            self._translation is None
            or not self._translation.captions
            or not self._translation.enabled
            or self._translator is None
        ):
            return []
        requested: set[str] = set()
        for participant in self._room.remote_participants.values():
            if _is_agent(participant):
                continue
            language = (participant.attributes or {}).get(CAPTION_LANGUAGE_ATTRIBUTE)
            if language in self._translation.languages:
                requested.add(language)
        return [language for language in LANGUAGES if language in requested]

    async def publish(  # noqa: PLR0917 - the transcription callback passes all six
        self,
        identity: str,
        name: str,
        text: str,
        final: bool,
        segment: str,
        language: str | None = None,
    ) -> None:
        source = base_language(language) or guess_language(text) or "und"
        await self._send(
            caption_message(identity, name, text, final=final, segment=segment, lang=source)
        )
        if not final:
            return
        self._transcript.add(identity, name, text)
        for target in self._requested_targets():
            if target == source:
                continue
            task = asyncio.create_task(
                self._translate_and_publish(identity, name, text, target, segment)
            )
            self._tasks[f"translate-{id(task)}"] = task
            task.add_done_callback(lambda t: self._tasks.pop(f"translate-{id(t)}", None))
        if self._dubber is not None and self._translation is not None and self._translation.dubbing:
            for target in self._dubber.requested_languages():
                task = asyncio.create_task(self._dubber.say(identity, text, target))
                self._tasks[f"dub-{id(task)}"] = task
                task.add_done_callback(lambda t: self._tasks.pop(f"dub-{id(t)}", None))

    async def _translate_and_publish(
        self, identity: str, name: str, text: str, target: str, segment: str
    ) -> None:
        if self._translator is None:
            return
        translated = await self._translator.translate(text, target)
        if not translated:
            return
        await self._send(
            caption_message(
                identity,
                name,
                translated,
                final=True,
                segment=segment,
                lang=target,
                translated=True,
            )
        )

    def on_track_subscribed(
        self, track: rtc.Track, _pub: rtc.RemoteTrackPublication, participant: rtc.RemoteParticipant
    ) -> None:
        if track.kind != rtc.TrackKind.KIND_AUDIO or _is_agent(participant):
            return
        if track.sid in self._tasks:
            return
        self._tasks[track.sid] = asyncio.create_task(
            transcribe_track(self._engine, participant, track, self.publish)
        )

    def on_track_unsubscribed(
        self, track: rtc.Track, _pub: rtc.RemoteTrackPublication, _p: rtc.RemoteParticipant
    ) -> None:
        if task := self._tasks.pop(track.sid, None):
            task.cancel()

    def set_translation(self, translation: TranslationConfig | None) -> None:
        self._translation = translation

    def on_translation_settings(self, packet: rtc.DataPacket) -> None:
        """A server message (the organizer changed the room's translation during the meeting)."""
        if getattr(packet, "topic", None) != TRANSLATION_TOPIC:
            return
        if getattr(packet, "participant", None) is not None:
            return
        try:
            data = json.loads(getattr(packet, "data", b""))
        except (TypeError, ValueError):
            return
        if not isinstance(data, dict) or "translation" not in data:
            return
        self.set_translation(_translation(data.get("translation")))
        logger.info("translation settings updated")

    def on_agent_transcription(self, reader: rtc.TextStreamReader, identity: str) -> None:
        """Relays the voice agent's own final lines (not the user lines it also publishes)."""
        speaker = self._room.remote_participants.get(identity)
        attributes = reader.info.attributes or {}
        track_id = attributes.get("lk.transcribed_track_id", "")
        if speaker is None or not _is_agent(speaker) or track_id not in speaker.track_publications:
            return

        async def relay() -> None:
            with contextlib.suppress(Exception):
                text = (await reader.read_all()).strip()
                if text:
                    await self.publish(
                        identity, speaker.name or identity, text, True, uuid.uuid4().hex
                    )

        task = asyncio.create_task(relay())
        self._tasks[f"relay-{id(task)}"] = task
        task.add_done_callback(lambda t: self._tasks.pop(f"relay-{id(t)}", None))

    def attach(self) -> None:
        self._room.on("track_subscribed", self.on_track_subscribed)
        self._room.on("track_unsubscribed", self.on_track_unsubscribed)
        self._room.on("data_received", self.on_translation_settings)
        self._room.register_text_stream_handler(
            AGENT_TRANSCRIPTION_TOPIC, self.on_agent_transcription
        )
        for participant in self._room.remote_participants.values():
            for publication in participant.track_publications.values():
                if publication.track is not None:
                    self.on_track_subscribed(publication.track, publication, participant)

    async def close(self) -> None:
        for task in list(self._tasks.values()):
            task.cancel()
        self._tasks.clear()
        if self._dubber is not None:
            await self._dubber.close()


@dataclass
class _TranslationRuntime:
    translation: TranslationConfig | None
    translator: TextTranslator | None = None
    dubber: Dubber | None = None
    cloud_tts: GoogleTts | AzureTts | None = None
    token_client: GoogleTokenClient | None = None


def _llm_translator(
    profile: AgentProfile, translation: TranslationConfig | None
) -> Translator | None:
    if translation is not None and translation.engine != "fish":
        return None
    if not (
        isinstance(profile.llm_base_url, str)
        and profile.llm_base_url
        and isinstance(profile.llm_api_key, str)
        and profile.llm_api_key
    ):
        return None
    translation_model = os.environ.get("TRANSLATION_MODEL", "").strip() or profile.llm_model
    return Translator(
        base_url=profile.llm_base_url,
        api_key=profile.llm_api_key,
        model=translation_model,
        max_tokens=profile.llm_max_tokens,
        timeout_s=profile.llm_timeout_s,
    )


def _cloud_runtime(
    profile: AgentProfile,
    translation: TranslationConfig,
    settings: Settings,
) -> _TranslationRuntime:
    if translation.engine == "google":
        provider = profile.translation_google
        if provider is None:
            logger.warning("google translation is not configured on the platform")
            return _TranslationRuntime(None)
        tokens = GoogleTokenClient(settings.platform)
        return _TranslationRuntime(
            translation,
            translator=GoogleTranslator(tokens),
            cloud_tts=GoogleTts(tokens, provider.voices),
            token_client=tokens,
        )
    if translation.engine == "azure":
        azure_provider = profile.translation_azure
        if azure_provider is None:
            logger.warning("azure translation is not configured on the platform")
            return _TranslationRuntime(None)
        return _TranslationRuntime(
            translation,
            translator=AzureTranslator(azure_provider.key, azure_provider.region),
            cloud_tts=AzureTts(azure_provider.key, azure_provider.region, azure_provider.voices),
        )
    return _TranslationRuntime(None)


async def _translation_runtime(
    profile: AgentProfile,
    translation: TranslationConfig | None,
    settings: Settings,
    room: rtc.Room,
) -> _TranslationRuntime:
    if translation is None or translation.engine == "fish":
        translator = _llm_translator(profile, translation)
        runtime = _TranslationRuntime(translation, translator=translator)
        if (
            translation is not None
            and translation.dubbing
            and translator is not None
            and profile.tts_provider == "fish"
        ):
            runtime.dubber = Dubber(
                room,
                translate=translator.translate,
                languages=translation.languages,
                voices=translation.voices,
                fallback_voices=profile.voices,
                fallback_voice=profile.voice_id,
                tts_provider=profile.tts_provider,
                tts_model=profile.tts_model,
                tts_api_key=profile.tts_api_key or "",
                tts_latency=profile.tts_latency,
            )
            await runtime.dubber.start()
        return runtime

    runtime = _cloud_runtime(profile, translation, settings)
    if (
        runtime.translation is not None
        and runtime.translation.dubbing
        and runtime.translator is not None
        and runtime.cloud_tts is not None
    ):
        provider = (
            profile.translation_google
            if translation.engine == "google"
            else profile.translation_azure
        )
        runtime.dubber = Dubber(
            room,
            translate=runtime.translator.translate,
            languages=translation.languages,
            voices=(),
            fallback_voices=provider.voices if provider is not None else {},
            fallback_voice=None,
            tts_provider=profile.tts_provider,
            tts_model=profile.tts_model,
            tts_api_key=profile.tts_api_key or "",
            tts_latency=profile.tts_latency,
            synthesize=runtime.cloud_tts.synthesize,
        )
        await runtime.dubber.start()
    return runtime


async def load_caption_profile(
    settings: Settings, metadata: str | None, room: str
) -> AgentProfile | None:
    """The room agent's account when it has one, else the organization's transcriber account."""
    if agent_id_from_metadata(metadata):
        return await load_profile(settings, metadata)
    return await load_transcriber(settings, room)


async def run_captions(ctx: JobContext, settings: Settings) -> None:
    # The room's agent decides which provider, account and model transcribe the meeting; a room
    # without an agent uses the organization's transcription account instead.
    profile = await load_caption_profile(settings, ctx.job.metadata, ctx.room.name)
    if profile is None:
        ctx.shutdown(reason="agent not fully configured")
        return
    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)
    await ctx.room.local_participant.set_attributes({MODE_ATTRIBUTE: "captions"})
    transcript = Transcript()
    stt = build_stt(
        profile.stt_provider,
        api_key=profile.stt_api_key or "",
        model=profile.stt_model,
        languages=tuple(profile.voices),
    )
    translation = translation_from_metadata(ctx.job.metadata)
    runtime = await _translation_runtime(profile, translation, settings, ctx.room)
    captioner = Captioner(
        ctx.room,
        stt,
        transcript,
        translation=runtime.translation,
        translator=runtime.translator,
        dubber=runtime.dubber,
    )
    captioner.attach()

    async def finish() -> None:
        await captioner.close()
        if runtime.translator is not None:
            await runtime.translator.aclose()
        if runtime.cloud_tts is not None:
            await runtime.cloud_tts.aclose()
        if runtime.token_client is not None:
            await runtime.token_client.aclose()
        await save_transcript(settings.platform, transcript, ctx.room.name)

    ctx.add_shutdown_callback(finish)
