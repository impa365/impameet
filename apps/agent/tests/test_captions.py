from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest
from livekit import rtc
from livekit.agents import stt
from pydantic import SecretStr

from meet_impar_agent import captions, main
from meet_impar_agent.captions import (
    CAPTION_LANGUAGE_ATTRIBUTE,
    CAPTIONS_TOPIC,
    MAX_LINES,
    TRANSLATION_TOPIC,
    Captioner,
    Transcript,
    TranslationConfig,
    caption_message,
    save_transcript,
    transcribe_track,
    translation_from_metadata,
    translation_from_payload,
)
from meet_impar_agent.cloud_translation import AzureTranslator, GoogleTranslator
from meet_impar_agent.cloud_tts import AzureTts, GoogleTts
from meet_impar_agent.config import PlatformSettings, load_settings
from meet_impar_agent.profile import job_mode, profile_from_platform
from meet_impar_agent.translation import Translator

AGENT = rtc.ParticipantKind.PARTICIPANT_KIND_AGENT
STANDARD = rtc.ParticipantKind.PARTICIPANT_KIND_STANDARD
PLATFORM = PlatformSettings(url="http://platform:3000", token=SecretStr("tok"))  # type: ignore[arg-type]


def event(kind: stt.SpeechEventType, text: str = "") -> stt.SpeechEvent:
    alternatives = [stt.SpeechData(language="pt", text=text)] if text else []
    return stt.SpeechEvent(type=kind, alternatives=alternatives)


class FakeStream:
    def __init__(self, events: list[stt.SpeechEvent]) -> None:
        self.events = events
        self.frames: list[object] = []
        self.ended = False
        self.closed = False

    def push_frame(self, frame: object) -> None:
        self.frames.append(frame)

    def end_input(self) -> None:
        self.ended = True

    def __aiter__(self) -> AsyncIterator[stt.SpeechEvent]:
        async def gen() -> AsyncIterator[stt.SpeechEvent]:
            for e in self.events:
                await asyncio.sleep(0)
                yield e

        return gen()

    async def aclose(self) -> None:
        self.closed = True


class FakeEngine:
    def __init__(self, events: list[stt.SpeechEvent]) -> None:
        self.streams: list[FakeStream] = []
        self.events = events

    def stream(self) -> FakeStream:
        self.streams.append(FakeStream(self.events))
        return self.streams[-1]


class FakeAudioStream:
    def __init__(self, track: object, **_: Any) -> None:
        self.track = track

    def __aiter__(self) -> AsyncIterator[SimpleNamespace]:
        async def gen() -> AsyncIterator[SimpleNamespace]:
            yield SimpleNamespace(frame="f1")
            yield SimpleNamespace(frame="f2")

        return gen()

    async def aclose(self) -> None: ...


def participant(identity: str, kind: Any = STANDARD, name: str = "") -> Any:
    return SimpleNamespace(identity=identity, name=name, kind=kind, track_publications={})


def track(sid: str, kind: Any = rtc.TrackKind.KIND_AUDIO) -> Any:
    return SimpleNamespace(sid=sid, kind=kind)


class FakeRoom:
    def __init__(self) -> None:
        self.name = "t1.sala"
        self.handlers: dict[str, Any] = {}
        self.text_handlers: dict[str, Any] = {}
        self.remote_participants: dict[str, Any] = {}
        self.sent: list[tuple[str, str]] = []
        self.attributes: dict[str, str] = {}
        self.local_participant = self

    def on(self, event_name: str, fn: Any) -> None:
        self.handlers[event_name] = fn

    def register_text_stream_handler(self, topic: str, fn: Any) -> None:
        self.text_handlers[topic] = fn

    async def send_text(self, text: str, *, topic: str) -> None:
        self.sent.append((topic, text))

    async def set_attributes(self, attributes: dict[str, str]) -> None:
        self.attributes.update(attributes)


def test_job_mode() -> None:
    assert job_mode('{"mode": "captions"}') == "captions"
    assert job_mode('{"agentId": "x"}') == "voice"
    assert job_mode("[1]") == "voice"
    assert job_mode(None) == "voice"


def test_transcript_and_messages() -> None:
    t = Transcript(started_at=100.0)
    t.add("u-1", "Ana", "Olá", now=103.25)
    payload = t.payload("t1.sala")
    assert payload["room"] == "t1.sala"
    assert payload["lines"] == [{"at": 3.2, "identity": "u-1", "name": "Ana", "text": "Olá"}]
    t.lines = [{}] * MAX_LINES
    t.add("u-1", "Ana", "demais")
    assert len(t.lines) == MAX_LINES
    msg = json.loads(caption_message("u-1", "Ana", "ação", final=True, segment="s1"))
    assert msg == {
        "identity": "u-1",
        "name": "Ana",
        "text": "ação",
        "final": True,
        "id": "s1",
        "lang": "und",
        "translated": False,
    }


async def test_transcribe_track_publishes_interim_and_final(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(captions.rtc, "AudioStream", FakeAudioStream)
    engine = FakeEngine(
        [
            event(stt.SpeechEventType.START_OF_SPEECH),
            event(stt.SpeechEventType.INTERIM_TRANSCRIPT, "bom"),
            event(stt.SpeechEventType.INTERIM_TRANSCRIPT, "  "),
            event(stt.SpeechEventType.FINAL_TRANSCRIPT, "bom dia"),
            event(stt.SpeechEventType.FINAL_TRANSCRIPT),
            event(stt.SpeechEventType.FINAL_TRANSCRIPT, "tudo bem?"),
        ]
    )
    published: list[tuple[str, str, str, bool, str]] = []

    async def publish(*args: Any) -> None:
        published.append(args)

    await transcribe_track(engine, participant("u-1"), track("TR1"), publish)  # type: ignore[arg-type]
    assert [(p[1], p[2], p[3]) for p in published] == [
        ("u-1", "bom", False),
        ("u-1", "bom dia", True),
        ("u-1", "tudo bem?", True),
    ]
    assert published[0][4] == published[1][4] != published[2][4]
    assert [p[5] for p in published] == ["pt", "pt", "pt"]
    assert engine.streams[0].closed


async def test_captioner_follows_microphones_and_relays_the_agent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    started: list[str] = []

    async def fake_transcribe(engine: Any, p: Any, t: Any, publish: Any) -> None:
        started.append(t.sid)
        await publish(p.identity, p.name or p.identity, "oi", True, "s", "pt")
        await asyncio.sleep(10)

    monkeypatch.setattr(captions, "transcribe_track", fake_transcribe)
    room = FakeRoom()
    ana = participant("u-ana", name="Ana")
    ana.track_publications = {
        "TR_A": SimpleNamespace(track=track("TR_A")),
        "TR_V": SimpleNamespace(track=None),
    }
    kaiser = participant("agent-1", AGENT, "Kaiser")
    kaiser.track_publications = {"TR_K": SimpleNamespace(track=track("TR_K"))}
    room.remote_participants = {"u-ana": ana, "agent-1": kaiser}
    transcript = Transcript()
    captioner = Captioner(room, FakeEngine([]), transcript)  # type: ignore[arg-type]

    captioner.attach()
    room.handlers["track_subscribed"](track("TR_A"), None, ana)  # duplicate is ignored
    room.handlers["track_subscribed"](track("TR_CAM", rtc.TrackKind.KIND_VIDEO), None, ana)
    bob = participant("u-bob", name="")
    room.handlers["track_subscribed"](track("TR_B"), None, bob)
    await asyncio.sleep(0.01)
    assert started == ["TR_A", "TR_B"]
    assert [json.loads(text)["name"] for topic, text in room.sent if topic == CAPTIONS_TOPIC] == [
        "Ana",
        "u-bob",
    ]
    assert [line["text"] for line in transcript.lines] == ["oi", "oi"]

    room.handlers["track_unsubscribed"](track("TR_B"), None, bob)
    room.handlers["track_unsubscribed"](track("TR_X"), None, bob)

    def reader(track_id: str, text: str) -> Any:
        return SimpleNamespace(
            info=SimpleNamespace(attributes={"lk.transcribed_track_id": track_id}),
            read_all=AsyncMock(return_value=text),
        )

    handler = room.text_handlers["lk.transcription"]
    handler(reader("TR_K", "Sou o Kaiser."), "agent-1")
    handler(reader("TR_A", "linha da Ana publicada pelo agente"), "agent-1")
    handler(reader("TR_A", "x"), "u-ana")
    handler(reader("TR_K", "x"), "desconhecido")
    handler(reader("TR_K", "   "), "agent-1")
    await asyncio.sleep(0.01)
    assert [line["text"] for line in transcript.lines] == ["oi", "oi", "Sou o Kaiser."]
    assert transcript.lines[-1]["name"] == "Kaiser"
    await captioner.close()


async def test_captioner_translates_only_the_languages_viewers_asked_for() -> None:
    room = FakeRoom()
    viewer = participant("u-viewer")
    viewer.attributes = {CAPTION_LANGUAGE_ATTRIBUTE: "en"}
    room.remote_participants = {"u-viewer": viewer}
    translator = MagicMock()
    translator.translate = AsyncMock(return_value="Good morning")
    captioner = Captioner(
        room,
        FakeEngine([]),
        Transcript(),
        translation=TranslationConfig(mode="captions", engine="fish", languages=("pt", "en")),
        translator=translator,
    )

    await captioner.publish("u-ana", "Ana", "bom dia", True, "s", "pt")
    await asyncio.sleep(0.01)

    messages = [json.loads(text) for topic, text in room.sent if topic == CAPTIONS_TOPIC]
    assert [(m["lang"], m["translated"], m["text"]) for m in messages] == [
        ("pt", False, "bom dia"),
        ("en", True, "Good morning"),
    ]
    translator.translate.assert_awaited_once_with("bom dia", "en")


async def test_captioner_does_not_translate_without_a_viewer_asking() -> None:
    room = FakeRoom()
    translator = MagicMock()
    translator.translate = AsyncMock(return_value="Good morning")
    captioner = Captioner(
        room,
        FakeEngine([]),
        Transcript(),
        translation=TranslationConfig(mode="captions", engine="fish", languages=("en",)),
        translator=translator,
    )

    await captioner.publish("u-ana", "Ana", "bom dia", True, "s", "pt")
    await asyncio.sleep(0.01)

    assert len([topic for topic, _ in room.sent if topic == CAPTIONS_TOPIC]) == 1
    translator.translate.assert_not_awaited()


def test_translation_settings_are_parsed() -> None:
    metadata = json.dumps(
        {
            "mode": "captions",
            "translation": {
                "mode": "captions",
                "engine": "fish",
                "languages": ["en", "xx"],
            },
        }
    )
    assert translation_from_metadata(metadata) == TranslationConfig(
        mode="captions", engine="fish", languages=("en",)
    )
    assert translation_from_metadata(None) is None
    assert translation_from_metadata("not json") is None
    assert translation_from_payload(b"not json") is None
    assert translation_from_payload(b'{"translation": null}') is None


def test_captioner_applies_live_translation_settings() -> None:
    captioner = Captioner(FakeRoom(), FakeEngine([]), Transcript())  # type: ignore[arg-type]
    packet = SimpleNamespace(
        topic=TRANSLATION_TOPIC,
        participant=None,
        data=b'{"translation":{"mode":"captions","engine":"fish","languages":["es"]}}',
    )
    captioner.on_translation_settings(packet)
    assert captioner._translation == TranslationConfig("captions", "fish", ("es",))

    captioner.on_translation_settings(SimpleNamespace(topic="other", participant=None, data=b"{}"))
    captioner.on_translation_settings(
        SimpleNamespace(topic=TRANSLATION_TOPIC, participant=object(), data=b"{}")
    )
    captioner.on_translation_settings(
        SimpleNamespace(topic=TRANSLATION_TOPIC, participant=None, data=b"x")
    )
    captioner.on_translation_settings(
        SimpleNamespace(topic=TRANSLATION_TOPIC, participant=None, data=b'{"translation":null}')
    )
    assert captioner._translation is None


async def test_translator_uses_the_room_llm_and_caches() -> None:
    requests: list[httpx.Request] = []

    def ok(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json={"choices": [{"message": {"content": '"Good morning"'}}]})

    translator = Translator(
        base_url="http://llm/v1/",
        api_key="key",
        model="model",
        max_tokens=300,
        transport=httpx.MockTransport(ok),
    )
    assert await translator.translate("bom dia", "en") == "Good morning"
    assert await translator.translate("bom dia", "en") == "Good morning"  # cached
    assert len(requests) == 1
    body = json.loads(requests[0].content)
    assert body["model"] == "model"
    assert requests[0].headers["authorization"] == "Bearer key"
    assert "English" in body["messages"][0]["content"]
    assert await translator.translate("", "en") is None
    assert await translator.translate("oi", "de") is None
    await translator.aclose()


async def test_translator_fails_quietly() -> None:
    translator = Translator(
        base_url="http://llm/v1",
        api_key="key",
        model="model",
        max_tokens=300,
        transport=httpx.MockTransport(lambda _: httpx.Response(400)),
    )
    assert await translator.translate("bom dia", "en") is None
    await translator.aclose()


async def test_translator_retries_a_transient_error() -> None:
    calls = 0

    def flaky(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(503)
        return httpx.Response(200, json={"choices": [{"message": {"content": "Good morning"}}]})

    translator = Translator(
        base_url="http://llm/v1",
        api_key="key",
        model="model",
        max_tokens=300,
        transport=httpx.MockTransport(flaky),
    )
    assert await translator.translate("bom dia", "en") == "Good morning"
    assert calls == 2
    await translator.aclose()


async def test_save_transcript() -> None:
    requests: list[httpx.Request] = []

    def ok(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(201, json={"ok": True})

    t = Transcript()
    assert not await save_transcript(PLATFORM, t, "r")
    t.add("u-1", "Ana", "oi")
    assert not await save_transcript(None, t, "r")
    assert await save_transcript(PLATFORM, t, "t1.sala", transport=httpx.MockTransport(ok))
    assert str(requests[0].url) == "http://platform:3000/api/internal/transcripts"
    assert requests[0].headers["x-internal-token"] == "tok"
    assert json.loads(requests[0].content)["room"] == "t1.sala"

    refused = httpx.MockTransport(lambda r: httpx.Response(404))
    assert not await save_transcript(PLATFORM, t, "r", transport=refused)

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused", request=request)

    assert not await save_transcript(PLATFORM, t, "r", transport=httpx.MockTransport(down))


async def test_run_captions_marks_itself_and_saves_on_shutdown(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    settings = load_settings(env)
    room = FakeRoom()
    ctx = MagicMock()
    ctx.room = room
    ctx.job.metadata = json.dumps({"mode": "captions", "agentId": "a1"})
    ctx.connect = AsyncMock()
    saved = AsyncMock(return_value=True)
    monkeypatch.setattr(captions, "save_transcript", saved)
    agent = MagicMock(
        stt_provider="fish",
        stt_api_key="fish-agent-0123456789",
        stt_model="transcribe-stream-1",
        voices={"pt": "voz-pt-1"},
    )
    monkeypatch.setattr(captions, "load_profile", AsyncMock(return_value=agent))

    await captions.run_captions(ctx, settings)

    assert ctx.connect.await_args.kwargs["auto_subscribe"].value == "audio_only"
    assert room.attributes == {"impa.mode": "captions"}
    finish = ctx.add_shutdown_callback.call_args.args[0]
    await finish()
    saved.assert_awaited_once()
    assert saved.await_args.args[2] == "t1.sala"


async def test_entrypoint_runs_captions_for_caption_dispatches(
    monkeypatch: pytest.MonkeyPatch, env: dict[str, str]
) -> None:
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    run = AsyncMock()
    monkeypatch.setattr(main, "run_captions", run)
    session = MagicMock()
    monkeypatch.setattr(main, "AgentSession", session)
    ctx = MagicMock()
    ctx.job.metadata = '{"mode": "captions"}'

    await main.entrypoint(ctx)

    run.assert_awaited_once()
    session.assert_not_called()
    assert ctx.log_context_fields["agent"] == "captions"


def cloud_profile(translation_providers: dict[str, Any]) -> Any:
    return profile_from_platform(
        {
            "name": "Ana",
            "instructions": "Você é a Ana.",
            "llmModel": "qwen",
            "ttsModel": "drama-3",
            "sttModel": "transcribe-stream-1",
            "voices": {"pt": "voz-ana"},
            "llm": {"baseUrl": "https://llm.example/v1", "apiKey": "sk-0123456789"},
            "tts": {"provider": "fish", "apiKey": "fish-0123456789"},
            "stt": {"provider": "fish", "apiKey": "fish-0123456789"},
            "llmTemperature": 0.6,
            "llmMaxTokens": 400,
            "llmTimeoutS": 15,
            "thinkingVolume": 0.5,
            "ttsLatency": "balanced",
            "translationProviders": translation_providers,
        }
    )


async def test_cloud_runtime_builds_google_and_azure_clients() -> None:
    settings = MagicMock(platform=PLATFORM)
    google = cloud_profile({"google": {"voices": {"en": "en-US-Wavenet-D"}}})
    runtime = captions._cloud_runtime(
        google, TranslationConfig("captions", "google", ("en",)), settings
    )
    google_translator, google_tts, token_client = (
        runtime.translator,
        runtime.cloud_tts,
        runtime.token_client,
    )
    assert isinstance(google_translator, GoogleTranslator)
    assert isinstance(google_tts, GoogleTts)
    assert token_client is not None
    await google_translator.aclose()
    await google_tts.aclose()
    await token_client.aclose()

    azure = cloud_profile(
        {"azure": {"key": "azure-key-0123456789", "region": "brazilsouth", "voices": {}}}
    )
    runtime = captions._cloud_runtime(azure, TranslationConfig("both", "azure", ("en",)), settings)
    azure_translator, azure_tts = runtime.translator, runtime.cloud_tts
    assert isinstance(azure_translator, AzureTranslator)
    assert isinstance(azure_tts, AzureTts)
    await azure_translator.aclose()
    await azure_tts.aclose()


async def test_cloud_runtime_ignores_an_unconfigured_provider() -> None:
    settings = MagicMock(platform=PLATFORM)
    profile = cloud_profile({})
    runtime = captions._cloud_runtime(
        profile, TranslationConfig("both", "google", ("en",)), settings
    )
    assert runtime.translation is None
    assert runtime.translator is None
    assert runtime.cloud_tts is None

    # The Fish path keeps the LLM translator ready even when translation starts off.
    fish = cloud_profile({})
    runtime = await captions._translation_runtime(fish, None, settings, MagicMock())
    assert isinstance(runtime.translator, Translator)
    await runtime.translator.aclose()
