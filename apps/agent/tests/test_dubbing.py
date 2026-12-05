from __future__ import annotations

import asyncio
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest
from livekit import rtc

from meet_impar_agent import dubbing
from meet_impar_agent.dubbing import (
    DUB_LANGUAGE_ATTRIBUTE,
    DUB_TRACK_PREFIX,
    Dubber,
    DubVoice,
    _voices,
)


def participant(identity: str, attributes: dict[str, str] | None = None) -> Any:
    return SimpleNamespace(
        identity=identity,
        kind=rtc.ParticipantKind.PARTICIPANT_KIND_STANDARD,
        attributes=attributes or {},
    )


def fake_room(*people: Any) -> Any:
    room = MagicMock()
    room.remote_participants = {p.identity: p for p in people}
    room.local_participant = MagicMock()
    room.local_participant.publish_track = AsyncMock()
    room.local_participant.unpublish_track = AsyncMock()
    return room


def make_dubber(room: Any, **overrides: Any) -> Dubber:
    values: dict[str, Any] = {
        "translate": AsyncMock(return_value="Hello"),
        "languages": ("pt", "en"),
        "tts_provider": "fish",
        "tts_model": "s2.1-pro",
        "tts_api_key": "fish-key",
        "tts_latency": "balanced",
    }
    values.update(overrides)
    return Dubber(room, **values)


def test_voices_are_parsed_and_unknown_languages_are_dropped() -> None:
    raw = [
        {"voiceId": "voz-1", "languages": ["pt", "en", "xx"], "name": "Ana", "isDefault": True},
        {"voiceId": "voz-2", "languages": ["es"]},
        {"voiceId": "", "languages": ["pt"]},
        {"voiceId": "voz-3", "languages": []},
        "nope",
    ]
    assert _voices(raw) == (
        DubVoice("voz-1", ("pt", "en"), "Ana", True),
        DubVoice("voz-2", ("es",), "", False),
    )
    assert _voices(None) == ()
    assert _voices({"not": "a list"}) == ()


def test_requested_languages_follow_the_viewers() -> None:
    ana = participant("u-ana", {DUB_LANGUAGE_ATTRIBUTE: "en"})
    bia = participant("u-bia", {DUB_LANGUAGE_ATTRIBUTE: "pt"})
    carla = participant("u-carla", {DUB_LANGUAGE_ATTRIBUTE: "xx"})
    agent = participant("agent", {DUB_LANGUAGE_ATTRIBUTE: "es"})
    agent.kind = rtc.ParticipantKind.PARTICIPANT_KIND_AGENT
    dubber = make_dubber(fake_room(ana, bia, carla, agent))
    dubber._channels = {"pt": MagicMock(), "en": MagicMock()}

    assert dubber.requested_languages() == ["pt", "en"]


async def test_an_external_synthesizer_replaces_the_fish_voice() -> None:
    async def synth(text: str, language: str) -> Any:
        assert (text, language) == ("Hello", "en")
        yield rtc.AudioFrame(
            data=b"\x00\x00" * 480,
            sample_rate=24_000,
            num_channels=1,
            samples_per_channel=480,
        )

    dubber = make_dubber(fake_room(), synthesize=synth, voices=(), fallback_voices={"en": "v"})
    frames = [frame async for frame in dubber._frames("Hello", "en", "v")]
    assert len(frames) == 1
    assert frames[0].sample_rate == 24_000
    await dubber.close()


def test_without_a_catalogue_the_agent_voice_is_the_fallback() -> None:
    ana = participant("u-ana")
    dubber = make_dubber(
        fake_room(ana),
        fallback_voices={"en": "agent-voice-en", "pt": "agent-voice-pt"},
        fallback_voice="main",
    )
    assert dubber._pick_voice("u-ana", "en") == "agent-voice-en"
    assert dubber._pick_voice("u-ana", "es") == "main"


def test_catalogue_voices_are_stable_and_distinct_when_possible() -> None:
    ana = participant("u-ana")
    bia = participant("u-bia")
    dubber = make_dubber(
        fake_room(ana, bia),
        voices=(
            {"voiceId": "voz-1", "languages": ["en"]},
            {"voiceId": "voz-2", "languages": ["en"]},
        ),
    )
    first = dubber._pick_voice("u-ana", "en")
    assert first in {"voz-1", "voz-2"}
    assert dubber._pick_voice("u-ana", "en") == first  # stable
    assert dubber._pick_voice("u-bia", "en") != first  # different while available


def test_the_speaker_choice_wins_when_the_voice_speaks_the_language() -> None:
    ana = participant("u-ana", {dubbing.VOICE_ATTRIBUTE: "voz-2"})
    dubber = make_dubber(
        fake_room(ana),
        voices=(
            {"voiceId": "voz-1", "languages": ["en"]},
            {"voiceId": "voz-2", "languages": ["en"]},
        ),
    )
    assert dubber._pick_voice("u-ana", "en") == "voz-2"


class FakeTTS:
    def __init__(self, frame: rtc.AudioFrame) -> None:
        self.frame = frame
        self.closed = False

    async def synthesize(self, text: str):
        yield SimpleNamespace(frame=self.frame)

    async def aclose(self) -> None:
        self.closed = True


async def test_say_translates_and_enqueues_audio() -> None:
    dubber = make_dubber(
        fake_room(participant("u-ana")),
        fallback_voices={"en": "agent-voice"},
    )
    channel = dubbing._Channel(source=MagicMock(), track=MagicMock())
    channel.queue = asyncio.Queue(10)
    dubber._channels = {"en": channel}
    frame = rtc.AudioFrame.create(24_000, 1, 480)
    engine = FakeTTS(frame)
    dubber._tts["agent-voice"] = engine  # type: ignore[assignment]

    await dubber.say("u-ana", "bom dia", "en")

    assert channel.queue.qsize() > 0
    dubber._translate.assert_awaited_once_with("bom dia", "en")

    await channel.queue.put(None)
    source = AsyncMock()
    channel.source = source
    await dubber._play(channel)
    source.capture_frame.assert_awaited()


async def test_say_ignores_empty_text_and_unknown_channels() -> None:
    dubber = make_dubber(fake_room())
    await dubber.say("u-ana", "  ", "en")
    await dubber.say("u-ana", "bom dia", "es")
    dubber._translate.assert_not_called()


async def test_close_cancels_players_and_closes_tts() -> None:
    dubber = make_dubber(fake_room(participant("u-ana")))
    channel = dubbing._Channel(source=AsyncMock(), track=MagicMock(sid="TR1"))
    channel.source.aclose = AsyncMock()
    channel.player = asyncio.create_task(asyncio.sleep(10))
    dubber._channels = {"en": channel}
    engine = FakeTTS(rtc.AudioFrame.create(24_000, 1, 480))
    dubber._tts["agent-voice"] = engine  # type: ignore[assignment]

    await dubber.close()
    await asyncio.sleep(0)

    assert channel.player.cancelled()
    channel.source.aclose.assert_awaited_once()
    assert engine.closed


@pytest.mark.parametrize("prefix", [DUB_TRACK_PREFIX])
def test_track_prefix_is_the_client_contract(prefix: str) -> None:
    assert prefix == "impa.dub."
