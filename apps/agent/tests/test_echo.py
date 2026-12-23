from __future__ import annotations

from collections.abc import AsyncIterator, Iterator
from types import SimpleNamespace
from typing import Any
from unittest.mock import MagicMock

import pytest
from livekit.agents import Agent, stt

from meet_impar_agent.echo import MAX_CHARS, TAIL_S, EchoGuard
from meet_impar_agent.persona import Talker, VoiceAgent
from meet_impar_agent.profile import AgentProfile

from .conftest import TUNING

SPEECH = "Posso agendar a visita para amanhã às dez horas, na loja do centro. O preço é o mesmo."


def guard(speech: str = SPEECH) -> EchoGuard:
    echo = EchoGuard()
    echo.said(speech)
    echo.speaking(True, now=0.0)
    return echo


@pytest.mark.parametrize(
    "heard",
    [
        SPEECH,
        "AGENDAR A VISITA, para amanhã às dez",
        "Posso agendar a vista para amanhã às dez horas",  # one word misheard
        "na loja do centro",
    ],
)
def test_the_agents_own_words_are_an_echo(heard: str) -> None:
    assert guard().is_echo(heard, now=1.0) is True


@pytest.mark.parametrize(
    "heard",
    [
        "",
        "para",
        "não, não, não",
        "dez horas",
        "e o preço?",
        "o centro é longe para a visita",  # the agent's words in another order
        "espera, amanhã às dez eu não posso",
        "não quero agendar a visita para amanhã",
        "não, agendar a visita para amanhã às dez horas",
        "agendar a visita para amanhã às dez horas não",
    ],
)
def test_a_person_is_never_an_echo(heard: str) -> None:
    assert guard().is_echo(heard, now=1.0) is False


def test_repeating_the_agent_after_it_stopped_is_an_answer() -> None:
    echo = guard()
    echo.speaking(False, now=10.0)
    echo.speaking(False, now=11.0)  # thinking -> listening is not a new stop
    assert echo.is_echo("amanhã às dez horas", now=10.0 + TAIL_S) is True  # a late transcript
    assert echo.is_echo("amanhã às dez horas", now=10.1 + TAIL_S) is False


def test_an_answer_right_after_the_agent_stops_is_kept() -> None:
    echo = guard()
    echo.heard_voice()  # the echo, while the agent speaks
    echo.speaking(False, now=10.0)
    assert echo.is_echo("amanhã às dez horas", now=10.5) is True
    echo.heard_voice()  # the person, once it stopped
    assert echo.is_echo("amanhã às dez horas", now=11.0) is False
    echo.speaking(True, now=12.0)
    assert echo.is_echo("amanhã às dez horas", now=12.5) is True


def test_two_speeches_are_not_read_as_one() -> None:
    echo = guard("Fechado, combinado então.\nQuero mostrar o plano.")
    assert echo.is_echo("combinado então quero mostrar", now=1.0) is True  # 2 of 3 pairs
    assert echo.is_echo("combinado, então quero", now=1.0) is False


def test_nothing_is_an_echo_before_the_agent_speaks() -> None:
    assert EchoGuard().is_echo("bom dia a todos") is False


def test_only_the_latest_speech_is_kept() -> None:
    echo = guard()
    echo.said("x " * MAX_CHARS)
    assert echo.is_echo(SPEECH, now=1.0) is False


# -- inside the agent ---------------------------------------------------------------------


@pytest.fixture
def agent() -> Iterator[tuple[VoiceAgent, MagicMock, list[str]]]:
    base: dict[str, Any] = {
        "name": "Kaiser",
        "instructions": "x",
        "greeting": "",
        "voice_id": "voz-pt-1",
        "tts_model": "s2.1-pro",
        "llm_model": "m",
        "voices": {"pt": "voz-pt-1"},
    }
    heard: list[str] = []
    voice = VoiceAgent(
        AgentProfile(**(TUNING | base)),
        speaker=lambda: Talker(name="Ana", role="participant", identity="u-ana"),
        hearing=lambda _who, text: heard.append(text),
    )
    speech = MagicMock(interrupted=False)
    speech.done.return_value = False
    session = MagicMock(current_speech=speech, agent_state="speaking")
    type(voice).session = property(lambda self: session)  # type: ignore[method-assign]
    try:
        yield voice, session, heard
    finally:
        del type(voice).session


def final(text: str) -> stt.SpeechEvent:
    return stt.SpeechEvent(
        type=stt.SpeechEventType.FINAL_TRANSCRIPT,
        alternatives=[stt.SpeechData(language="pt", text=text)],
    )


async def test_the_agent_does_not_answer_its_own_voice(
    agent: tuple[VoiceAgent, MagicMock, list[str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    voice, session, heard = agent
    spoken: list[str] = []

    async def synthesize(_agent: Any, text: Any, _settings: Any) -> AsyncIterator[Any]:
        async for chunk in text:
            spoken.append(chunk)
            yield MagicMock()

    async def reply() -> AsyncIterator[str]:
        for chunk in ("Posso agen", "dar a visita ", "para amanhã."):
            yield chunk

    monkeypatch.setattr(Agent.default, "tts_node", synthesize)
    await voice.on_enter()
    state = next(c.args[1] for c in session.on.call_args_list if c.args[0] == "agent_state_changed")
    assert len([f async for f in voice.tts_node(reply(), MagicMock())]) == 3
    assert "".join(spoken) == "Posso agendar a visita para amanhã."  # nothing added to the voice
    state(SimpleNamespace(new_state="speaking"))
    user = next(c.args[1] for c in session.on.call_args_list if c.args[0] == "user_state_changed")
    user(SimpleNamespace(new_state="speaking"))
    user(SimpleNamespace(new_state="listening"))

    event = voice.label_event(final("posso agendar a visita para amanhã"))

    assert isinstance(event, stt.SpeechEvent)
    assert event.alternatives[0].text == ""  # the session skips it and resumes the speech
    session.interrupt.assert_not_called()
    assert heard == []  # not in the minutes either
    assert voice.last_heard() is None

    event = voice.label_event(final("espera, amanhã eu não posso"))

    assert isinstance(event, stt.SpeechEvent)
    assert event.alternatives[0].text == "Ana (participante): espera, amanhã eu não posso"
    session.interrupt.assert_called_once_with(force=True)
    assert heard == ["espera, amanhã eu não posso"]
