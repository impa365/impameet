from __future__ import annotations

import json
from collections.abc import Iterator
from typing import Any
from unittest.mock import MagicMock

import pytest
from livekit import rtc
from livekit.agents import stt

from meet_impar_agent import main
from meet_impar_agent.bargein import is_murmur, should_interrupt
from meet_impar_agent.config import load_settings
from meet_impar_agent.persona import Talker, VoiceAgent
from meet_impar_agent.pipeline import ThinkingAudio, build_thinking_audio, build_turn_handling
from meet_impar_agent.profile import AgentProfile, thinking_sound

from .conftest import TUNING

ANA = Talker(name="Ana", role="participant", identity="u-ana")
BIA = Talker(name="Bia", role="guest", identity="g-bia")


@pytest.mark.parametrize(
    ("text", "speech"),
    [
        ("", False),
        ("...", False),
        ("hm", True),
        ("uhum", True),
        ("para", True),
        ("Espera!", True),
        ("Pode repetir o preço?", True),
        ("[risos]", True),
        ("2026", True),
    ],
)
def test_any_words_are_a_person_speaking(text: str, speech: bool) -> None:
    assert should_interrupt(text) is speech


@pytest.mark.parametrize(
    "text",
    [
        "uhum",
        "Uh-huh.",
        "Mm-hmm",
        "hmmm...",
        "Ahã",
        "ãhã",
        "Ajá.",
        "aham",
        "ah",
        "ahhh",
        "eh",
        "[risos]",
        "(laughs) hm",
    ],
)
def test_listening_sounds_are_a_murmur(text: str) -> None:
    assert is_murmur(text) is True


@pytest.mark.parametrize(
    "text",
    [
        *("", "...", "sim", "não", "é", "ok", "tá", "yeah", "no", "para", "Espera!", "oi", "um"),
        *(
            "eu",
            "a",
            "o",
            "he",
            "2026",
            "uhum, mas quanto custa?",
            "[risos] espera",
            "(não)",
            "uhum [para]",
        ),
    ],
)
def test_words_are_never_a_murmur(text: str) -> None:
    assert is_murmur(text) is False


def profile(**overrides: Any) -> AgentProfile:
    base: dict[str, Any] = {
        "name": "Kaiser",
        "instructions": "x",
        "greeting": "",
        "voice_id": "voz-pt-1",
        "tts_model": "s2.1-pro",
        "llm_model": "m",
        "voices": {"pt": "voz-pt-1"},
    }
    return AgentProfile(**(TUNING | base | overrides))


@pytest.fixture
def speaking() -> Iterator[tuple[VoiceAgent, MagicMock, MagicMock, list[Talker | None]]]:
    """An agent in the middle of a sentence, listening to whoever `who[0]` is."""
    who: list[Talker | None] = [ANA]
    agent = VoiceAgent(profile(), speaker=lambda: who[0])
    speech = MagicMock(interrupted=False)
    speech.done.return_value = False
    session = MagicMock(current_speech=speech, agent_state="speaking")
    type(agent).session = property(lambda self: session)  # type: ignore[method-assign]
    try:
        yield agent, session, speech, who
    finally:
        del type(agent).session


def _interim(text: str) -> stt.SpeechEvent:
    return stt.SpeechEvent(
        type=stt.SpeechEventType.INTERIM_TRANSCRIPT,
        alternatives=[stt.SpeechData(language="pt", text=text)],
    )


def _final(text: str) -> stt.SpeechEvent:
    return stt.SpeechEvent(
        type=stt.SpeechEventType.FINAL_TRANSCRIPT,
        alternatives=[stt.SpeechData(language="pt", text=text)],
    )


def test_the_agent_is_interruptible_by_voice_activity() -> None:
    assert VoiceAgent(profile()).allow_interruptions is True
    options = build_turn_handling()
    interruption = options["interruption"]
    assert interruption["enabled"] is True
    assert interruption["min_duration"] == 0.25
    assert interruption["min_words"] == 0
    assert interruption["discard_audio_if_uninterruptible"] is False  # STT still hears
    assert interruption["resume_false_interruption"] is True
    assert interruption["false_interruption_timeout"] == 2.0


def test_interim_keeps_the_transcript_and_leaves_the_pause_to_the_session(
    speaking: tuple[VoiceAgent, MagicMock, MagicMock, list[Talker | None]],
) -> None:
    agent, session, _, _ = speaking

    event = agent.label_event(_interim("Pode repetir"))

    # Voice activity pauses the audio in the session; a finished turn is the hard stop below.
    session.interrupt.assert_not_called()
    assert isinstance(event, stt.SpeechEvent)
    assert event.alternatives[0].text.startswith("Ana (participante): ")


def test_anyone_speaking_stops_the_speech(
    speaking: tuple[VoiceAgent, MagicMock, MagicMock, list[Talker | None]],
) -> None:
    agent, session, _, _ = speaking

    agent.label_event(_final("para"))

    session.interrupt.assert_called_once_with(force=True)


def test_a_murmur_while_the_agent_speaks_lets_it_go_on(
    speaking: tuple[VoiceAgent, MagicMock, MagicMock, list[Talker | None]],
) -> None:
    agent, session, speech, _ = speaking
    session.agent_state = "listening"  # paused by the voice activity

    event = agent.label_event(_final("Mm-hmm."))

    assert isinstance(event, stt.SpeechEvent)
    assert event.alternatives[0].text == ""  # skipped by the session, which resumes the speech
    session.interrupt.assert_not_called()
    assert agent.last_heard() is None

    speech.done.return_value = True  # the agent is quiet: now it is an answer
    event = agent.label_event(_final("Uhum"))
    assert isinstance(event, stt.SpeechEvent)
    assert event.alternatives[0].text == "Ana (participante): Uhum"


def test_a_murmur_without_a_session_goes_through() -> None:
    event = VoiceAgent(profile()).label_event(_final("uhum"))
    assert isinstance(event, stt.SpeechEvent)
    assert event.alternatives[0].text == "uhum"


def test_a_stranger_or_unknown_speaker_still_stops_the_speech(
    speaking: tuple[VoiceAgent, MagicMock, MagicMock, list[Talker | None]],
) -> None:
    agent, session, _, who = speaking

    who[0] = BIA
    agent.label_event(_final("Amor, cadê o carregador do celular?"))
    session.interrupt.assert_called_once_with(force=True)

    session.interrupt.reset_mock()
    who[0] = None
    agent._maybe_barge_in("Pode repetir, por favor?")
    session.interrupt.assert_called_once_with(force=True)


def test_nothing_to_stop_when_the_agent_is_quiet(
    speaking: tuple[VoiceAgent, MagicMock, MagicMock, list[Talker | None]],
) -> None:
    agent, session, speech, _ = speaking
    session.current_speech = None
    assert agent._maybe_barge_in("Pode repetir o valor?") is False
    session.current_speech = speech
    speech.interrupted = True
    assert agent._maybe_barge_in("Pode repetir o valor?") is False
    session.interrupt.assert_not_called()
    assert VoiceAgent(profile())._maybe_barge_in("Pode repetir o valor?") is False


def test_a_paused_speech_is_left_to_the_session(
    speaking: tuple[VoiceAgent, MagicMock, MagicMock, list[Talker | None]],
) -> None:
    agent, session, _, _ = speaking
    session.agent_state = "listening"

    assert agent._maybe_barge_in("Pode repetir o valor?") is False
    session.interrupt.assert_not_called()


def test_a_thinking_agent_is_stopped_too(
    speaking: tuple[VoiceAgent, MagicMock, MagicMock, list[Talker | None]],
) -> None:
    """A reply in flight (a tool call, the model still answering) has no VAD pause to rely on."""
    agent, session, _, _ = speaking
    session.agent_state = "thinking"

    assert agent._maybe_barge_in("Pode repetir o valor?") is True
    session.interrupt.assert_called_once_with(force=True)


def test_empty_transcripts_do_not_stop_the_speech(
    speaking: tuple[VoiceAgent, MagicMock, MagicMock, list[Talker | None]],
) -> None:
    agent, session, _, _ = speaking
    assert agent._maybe_barge_in("...") is False
    session.interrupt.assert_not_called()


# -- the typing sound ---------------------------------------------------------------------


def test_rooms_switch_the_typing_sound_with_the_dispatch() -> None:
    assert thinking_sound(json.dumps({"agentId": "a", "thinkingSound": False})) is False
    assert thinking_sound(json.dumps({"agentId": "a", "thinkingSound": True})) is True
    assert thinking_sound(json.dumps({"agentId": "a"})) is True  # older dispatches: on
    assert thinking_sound("not json") is True


async def test_the_typing_sound_follows_the_room_switch(env: dict[str, str]) -> None:
    audio = build_thinking_audio(load_settings(env).agent, enabled=False)
    assert isinstance(audio, ThinkingAudio)
    assert audio.enabled is False
    handle = MagicMock()
    audio._thinking_handle = handle
    audio._agent_state_changed(MagicMock(new_state="thinking"))
    handle.stop.assert_called_once()  # off: nothing plays

    audio.play = MagicMock(return_value=MagicMock())  # type: ignore[method-assign]
    audio.set_enabled(True)
    audio._thinking_handle = None
    audio._agent_state_changed(MagicMock(new_state="thinking"))
    audio.play.assert_called_once()

    playing = MagicMock()
    audio._thinking_handle = playing
    audio.set_enabled(False)  # switched off mid-sound: it stops right away
    playing.stop.assert_called_once()


def test_room_setting_messages_reach_the_typing_sound() -> None:
    room = MagicMock()
    audio = MagicMock()
    main.follow_room_settings(room, audio)
    on_data = room.on.call_args.args[1]

    def packet(
        data: object, *, topic: str = main.AGENT_SETTINGS_TOPIC, sender: object = None
    ) -> Any:
        raw = data if isinstance(data, bytes) else json.dumps(data).encode()
        return MagicMock(spec=rtc.DataPacket, data=raw, topic=topic, participant=sender)

    on_data(packet({"thinkingSound": False}))
    audio.set_enabled.assert_called_once_with(False)
    on_data(packet({"thinkingSound": True}, sender=MagicMock()))  # a participant cannot
    on_data(packet({"thinkingSound": True}, topic="impa.policy"))
    on_data(packet(b"not json"))
    on_data(packet({"thinkingSound": "yes"}))
    audio.set_enabled.assert_called_once()
