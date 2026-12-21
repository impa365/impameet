"""Agent server entry point: ``meet-impar-agent start`` (or ``dev`` locally)."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from collections.abc import Awaitable, Callable, Iterable
from typing import Any

import httpx
from livekit import rtc
from livekit.agents import (
    AgentServer,
    AgentSession,
    JobContext,
    JobProcess,
    JobRequest,
    cli,
    room_io,
)
from livekit.plugins import silero

from . import redaction, telemetry
from .captions import MODE_ATTRIBUTE, run_captions
from .chat import follow_chat, send_chat_message
from .config import Settings, get_settings
from .health import HealthReporter
from .insights import (
    COPILOT_TOPIC,
    Copilot,
    MeetingRecord,
    insights_attributes,
    llm_answer,
    send_report,
)
from .knowledge import KnowledgeClient
from .listening import Speaker, next_linked, same_name
from .moderation import ModerationClient
from .perception import BOARD_TOPIC, POLICY_TOPIC, POLLS_TOPIC, Board, Perception
from .persona import Talker, VoiceAgent
from .pipeline import (
    ThinkingAudio,
    build_conn_options,
    build_llm,
    build_stt,
    build_thinking_audio,
    build_tts,
    build_turn_handling,
)
from .profile import (
    AgentProfile,
    ListenMode,
    agent_actions,
    agent_id_from_metadata,
    board_policy,
    display_name,
    job_mode,
    join_attributes,
    load_profile,
    thinking_sound,
)
from .screen import ScreenClient
from .tools import ToolsClient, ToolSpec
from .workspace import Workspace

logger = logging.getLogger("meet_impar_agent")
MUTED_ATTRIBUTE = "impa.muted"
MAX_TOOL_STEPS = 10
#: How often a live agent picks up what an admin changed (instructions, training, bases).
PROFILE_REFRESH_S = 30.0
HANDOFF_TOPIC = "impa.handoff"
AGENT_SETTINGS_TOPIC = "impa.agent"
LOBBY_TOPIC = "impa.lobby"
MAX_HANDOFF_CHARS = 500


def quiet_stream_noise(record: logging.LogRecord) -> bool:
    """LiveKit logs every data stream nobody listens to (about once per second per agent)."""
    return not str(record.msg).startswith(("ignoring byte stream", "ignoring text stream"))


def prewarm(proc: JobProcess) -> None:
    redaction.install(get_settings().secret_values())
    logging.getLogger().addFilter(quiet_stream_noise)
    proc.userdata["vad"] = silero.VAD.load()


def _speaker(p: rtc.Participant) -> Speaker:
    attributes = p.attributes or {}
    return Speaker(
        identity=p.identity,
        role=attributes.get("role", "participant"),
        is_agent=p.kind == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT,
        org_role=attributes.get("impa.org", ""),
        owner=attributes.get("impa.owner") == "1",
    )


def follow_speakers(room: rtc.Room, session: AgentSession[Any], mode: ListenMode) -> None:
    """Keeps the agent listening to whoever is talking (within the listen mode)."""

    def relink(participants: Iterable[rtc.Participant]) -> None:
        try:
            linked = session.room_io.linked_participant
        except RuntimeError:
            # The session already closed (the person left) while the room still talks.
            return
        local = room.local_participant.identity
        target = next_linked(
            (_speaker(p) for p in participants if p.identity != local),
            linked.identity if linked else None,
            mode,
        )
        if target:
            session.room_io.set_participant(target)

    room.on("active_speakers_changed", relink)
    if mode != "everyone":
        relink(room.remote_participants.values())


def speaker_lookup(session: AgentSession[Any]) -> Callable[[], Talker | None]:
    """The person the agent is listening to right now (name and room role)."""

    def lookup() -> Talker | None:
        try:
            participant = session.room_io.linked_participant
        except Exception:
            return None
        if participant is None:
            return None
        role = (participant.attributes or {}).get("role", "participant")
        attributes = participant.attributes or {}
        return Talker(
            name=participant.name or participant.identity,
            role=role,
            identity=participant.identity,
            org_role=attributes.get("impa.org", ""),
            owner=attributes.get("impa.owner") == "1",
        )

    return lookup


def peer_agents(room: rtc.Room) -> list[rtc.RemoteParticipant]:
    """The other voice assistants in the room (not captions, not the AI screen)."""
    return [
        p
        for p in room.remote_participants.values()
        if p.kind == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT
        and (p.attributes or {}).get(MODE_ATTRIBUTE) == "voice"
    ]


def handoff_sender(room: rtc.Room, my_name: str) -> Callable[[str, str], Awaitable[str]]:
    """The passar_a_vez tool: a private message to the named assistant."""

    async def send(name: str, request: str) -> str:
        peers = peer_agents(room)
        target = next((p for p in peers if same_name(p.name, name)), None)
        if target is None:
            here = ", ".join(p.name for p in peers if p.name) or "nenhum"
            return f"Não há assistente chamado {name} na reunião. Assistentes presentes: {here}."
        payload = json.dumps({"from": my_name, "request": request[:MAX_HANDOFF_CHARS]})
        await room.local_participant.send_text(
            payload, topic=HANDOFF_TOPIC, destination_identities=[target.identity]
        )
        return (
            f"Pronto: {target.name} vai continuar agora. "
            "Diga no máximo uma frase passando a palavra."
        )

    return send


def follow_peers(room: rtc.Room, agent: VoiceAgent) -> None:
    """Keeps the agent aware of the other assistants, and lets them hand it the floor."""
    tasks: set[asyncio.Task[None]] = set()

    def spawn(coro: Awaitable[None]) -> None:
        task = asyncio.ensure_future(coro)
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    def refresh(*_: Any) -> None:
        spawn(agent.set_peers(p.name for p in peer_agents(room)))

    def on_handoff(reader: rtc.TextStreamReader, sender: str) -> None:
        async def take() -> None:
            giver = room.remote_participants.get(sender)
            if giver is None or giver.kind != rtc.ParticipantKind.PARTICIPANT_KIND_AGENT:
                return
            try:
                data = json.loads(await reader.read_all())
            except ValueError:
                return
            if isinstance(data, dict):
                await agent.take_floor(
                    giver.name, str(data.get("request") or "")[:MAX_HANDOFF_CHARS]
                )

        spawn(take())

    room.on("participant_connected", refresh)
    room.on("participant_disconnected", refresh)
    room.on("participant_attributes_changed", refresh)
    room.register_text_stream_handler(HANDOFF_TOPIC, on_handoff)
    refresh()


async def load_tools(
    settings: Settings, profile: AgentProfile, room: str
) -> tuple[ToolsClient | None, tuple[ToolSpec, ...]]:
    """The external tools the admin gave this agent; without them the agent still works."""
    if not settings.platform or not profile.agent_id:
        return None, ()
    client = ToolsClient(settings.platform, profile.agent_id, room)
    try:
        specs = await client.specs()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("could not load external tools", extra={"error": type(exc).__name__})
        specs = ()
    if not specs:
        await client.aclose()
        return None, ()
    return client, specs


def _build_agent(
    ctx: JobContext,
    settings: Settings,
    profile: AgentProfile,
    session: AgentSession[Any],
    tools: tuple[ToolsClient | None, tuple[ToolSpec, ...]] = (None, ()),
    *,
    record: MeetingRecord | None = None,
    knowledge: KnowledgeClient | None = None,
    health: HealthReporter | None = None,
) -> VoiceAgent:
    """Screen sharing tools exist only when the optional screen service is configured."""

    async def on_mute(muted: bool) -> None:
        await ctx.room.local_participant.set_attributes({MUTED_ATTRIBUTE: "true" if muted else ""})

    screen = None
    if settings.screen:
        screen = ScreenClient(settings.screen, ctx.room.name)
        ctx.add_shutdown_callback(screen.aclose)
    moderation = None
    if settings.platform and profile.moderation_tools and profile.agent_id:
        moderation = ModerationClient(settings.platform, profile.agent_id, ctx.room.name)
        ctx.add_shutdown_callback(moderation.aclose)
    tools_client, tool_specs = tools
    if tools_client is not None:
        ctx.add_shutdown_callback(tools_client.aclose)
    perception = None
    if profile.perception:
        perception = Perception(
            ctx.room,
            profile.perception,
            board=Board(policy=board_policy(ctx.job.metadata)),
            author=profile.name,
        )
    workspace = Workspace(ctx.room) if "workspace" in profile.insights else None
    chat_recorder = None
    if settings.platform is not None and profile.agent_id:
        platform = settings.platform
        agent_id = profile.agent_id

        async def record_chat(room: str, stream_id: str, text: str) -> None:
            await send_chat_message(platform, agent_id, room, stream_id, text)

        chat_recorder = record_chat
    return VoiceAgent(
        profile,
        speaker=speaker_lookup(session),
        on_mute=on_mute,
        screen=screen,
        handoff=handoff_sender(ctx.room, profile.name),
        moderation=moderation,
        tools_client=tools_client,
        tool_specs=tool_specs,
        perception=perception,
        workspace=workspace,
        actions=agent_actions(ctx.job.metadata),
        hearing=(
            (lambda who, text: record.heard(who.identity, who.name, who.role, text))
            if record is not None
            else None
        ),
        knowledge=knowledge,
        health=health,
        chat_recorder=chat_recorder,
    )


def _report_rejected(settings: Settings, metadata: str | None, room_name: str) -> None:
    if settings.platform and (aid := agent_id_from_metadata(metadata)):
        HealthReporter(platform=settings.platform, agent_id=aid, room_name=room_name).rejected(
            "config_missing"
        )


def _voice_session(profile: AgentProfile, vad: Any) -> AgentSession[None]:
    return AgentSession(
        stt=build_stt(
            profile.stt_provider,
            api_key=profile.stt_api_key or "",
            model=profile.stt_model,
            languages=tuple(profile.voices),
        ),
        llm=build_llm(
            model=profile.llm_model,
            base_url=profile.llm_base_url or "",
            api_key=profile.llm_api_key or "",
            temperature=profile.llm_temperature,
            max_tokens=profile.llm_max_tokens,
        ),
        tts=build_tts(
            profile.tts_provider,
            voice_id=profile.voice_id or "",
            model=profile.tts_model,
            api_key=profile.tts_api_key or "",
            latency=profile.tts_latency,
        ),
        vad=vad,
        turn_handling=build_turn_handling(),
        conn_options=build_conn_options(profile.llm_timeout_s),
        tts_text_transforms=["filter_emoji", "filter_markdown"],
        # AEC in the browser converges quickly; a person must be able to barge in early.
        aec_warmup_duration=0.3,
        # Showing a page, looking, scrolling and clicking chain several tools in one answer.
        max_tool_steps=MAX_TOOL_STEPS,
    )


async def entrypoint(ctx: JobContext) -> None:
    settings = get_settings()
    redaction.install(settings.secret_values())
    if job_mode(ctx.job.metadata) == "captions":
        ctx.log_context_fields = {"room": ctx.room.name, "agent": "captions"}
        await run_captions(ctx, settings)
        return
    profile = await load_profile(settings, ctx.job.metadata)
    if profile is None:
        _report_rejected(settings, ctx.job.metadata, ctx.room.name)
        ctx.shutdown(reason="agent not fully configured")
        return
    ctx.log_context_fields = {"room": ctx.room.name, "agent": profile.name}

    health = HealthReporter(
        platform=settings.platform,
        agent_id=profile.agent_id,
        room_name=ctx.room.name,
    )
    session = _voice_session(profile, ctx.proc.userdata["vad"])
    telemetry.attach(session, health)

    async def _log_usage() -> None:
        logger.info("session usage: %s", session.usage)

    ctx.add_shutdown_callback(_log_usage)

    record = meeting_record(profile)
    knowledge = None
    if settings.platform and profile.agent_id and profile.knowledge_bases > 0:
        knowledge = KnowledgeClient(
            settings.platform,
            profile.agent_id,
            ctx.room.name,
            language=next(iter(profile.voices), None),
        )
        ctx.add_shutdown_callback(knowledge.aclose)
    agent = _build_agent(
        ctx,
        settings,
        profile,
        session,
        await load_tools(settings, profile, ctx.room.name),
        record=record,
        knowledge=knowledge,
        health=health,
    )
    # The room's chat is read by follow_chat (everyone's messages, not only the linked person's).
    await session.start(
        agent=agent, room=ctx.room, record=False, room_options=room_io.RoomOptions(text_input=False)
    )
    health.bind(ctx.room.local_participant, session_id=ctx.room.local_participant.identity)
    health.joined()
    follow_chat(ctx.room, agent.on_chat)
    follow_profile(ctx, settings, agent, knowledge)
    # Lets the platform tell the voice agent apart from captions and the AI screen.
    await ctx.room.local_participant.set_attributes(
        {MODE_ATTRIBUTE: "voice", **insights_attributes(profile.insights, profile.insights_access)}
    )
    if record is not None:
        follow_record(ctx.room, session, record, profile.name, agent=agent)
        if set(profile.insights) & {"catchup", "copilot", "metrics"}:
            follow_copilot(
                ctx.room,
                Copilot(
                    ctx.room,
                    record,
                    profile.insights,
                    profile.insights_access,
                    llm_answer(session.llm),  # type: ignore[arg-type]
                    lookup=knowledge.lookup if knowledge is not None else None,
                ),
            )
        if (
            settings.platform
            and profile.agent_id
            and {"minutes", "metrics", "workspace"} & set(profile.insights)
        ):
            platform, agent_id = settings.platform, profile.agent_id

            async def _report() -> None:
                if agent.workspace is not None and not agent.workspace.state.empty():
                    record.workspace = agent.workspace.state.snapshot()
                report = record.report(ctx.room.name, include_lines="minutes" in profile.insights)
                await send_report(platform, agent_id, report)

            ctx.add_shutdown_callback(_report)
    follow_speakers(ctx.room, session, profile.listen_mode)
    follow_peers(ctx.room, agent)
    follow_lobby(ctx.room, agent)
    follow_agent_settings(ctx.room, agent)
    if agent.perception is not None:
        await follow_meeting(ctx.room, agent.perception)

    if thinking_audio := build_thinking_audio(
        profile.thinking_volume, enabled=thinking_sound(ctx.job.metadata)
    ):
        await thinking_audio.start(room=ctx.room, agent_session=session)
        ctx.add_shutdown_callback(thinking_audio.aclose)
        follow_room_settings(ctx.room, thinking_audio)


def follow_lobby(room: rtc.Room, agent: VoiceAgent) -> None:
    """The server says someone knocked; an agent that answers the waiting room speaks up."""

    def on_data(packet: rtc.DataPacket) -> None:
        if packet.topic == LOBBY_TOPIC and packet.participant is None:
            agent.on_lobby_knock()

    room.on("data_received", on_data)


def _server_settings(packet: rtc.DataPacket) -> dict[str, Any] | None:
    """Room settings the server sent (no participant sends them)."""
    if packet.topic != AGENT_SETTINGS_TOPIC or packet.participant is not None:
        return None
    try:
        data = json.loads(packet.data)
    except ValueError:
        return None
    return data if isinstance(data, dict) else None


_TASKS: set[asyncio.Future[Any]] = set()


def spawn(coro: Awaitable[Any]) -> None:
    """Runs a coroutine in the background, keeping it alive until it ends."""
    task = asyncio.ensure_future(coro)
    _TASKS.add(task)
    task.add_done_callback(_TASKS.discard)


def follow_profile(
    ctx: JobContext, settings: Settings, agent: VoiceAgent, knowledge: KnowledgeClient | None
) -> None:
    """Applies the admin's changes during the meeting (a base linked now works now)."""
    current = {"client": knowledge}

    async def refresh() -> None:
        while True:
            await asyncio.sleep(PROFILE_REFRESH_S)
            fresh = await load_profile(settings, ctx.job.metadata)
            if fresh is None:
                continue
            client = current["client"]
            if (
                fresh.knowledge_bases > 0
                and client is None
                and settings.platform
                and fresh.agent_id
            ):
                client = KnowledgeClient(
                    settings.platform,
                    fresh.agent_id,
                    ctx.room.name,
                    language=next(iter(fresh.voices), None),
                )
                ctx.add_shutdown_callback(client.aclose)
                current["client"] = client
            await agent.apply_profile(fresh, client if fresh.knowledge_bases > 0 else None)

    spawn(refresh())


def meeting_record(profile: AgentProfile) -> MeetingRecord | None:
    """Kept only when the admin turned an insight on; the conversation only when one needs it."""
    if not profile.insights:
        return None
    return MeetingRecord(keep_lines=bool({"minutes", "catchup", "copilot"} & set(profile.insights)))


def follow_record(
    room: rtc.Room,
    session: AgentSession[Any],
    record: MeetingRecord,
    agent_name: str,
    *,
    agent: VoiceAgent | None = None,
) -> None:
    """Who joins and leaves, who is talking, and what the agent said (for the report).

    Spoken answers are NOT mirrored to chat: voice and chat stay separate. The only
    automatic chat post is when the agent is muted (it answers in writing instead of
    speaking). Explicit "send to chat" uses the agent's tool.
    """

    def joined(p: rtc.RemoteParticipant) -> None:
        if p.kind != rtc.ParticipantKind.PARTICIPANT_KIND_AGENT:
            record.joined(p.identity, p.name or p.identity, (p.attributes or {}).get("role", ""))

    for p in room.remote_participants.values():
        joined(p)
    room.on("participant_connected", joined)
    room.on("participant_disconnected", lambda p: record.left(p.identity))
    room.on("active_speakers_changed", lambda ps: record.speakers({p.identity for p in ps}))

    def said(event: Any) -> None:
        item = getattr(event, "item", None)
        if getattr(item, "role", None) != "assistant":
            return
        text = (getattr(item, "text_content", None) or "").strip()
        if not text:
            return
        record.said(agent_name, text)
        # Muted → write the answer in chat instead of speaking (TTS is already empty).
        if agent is not None and agent.muted:
            spawn(agent.post_text(text[:2000]))

    session.on("conversation_item_added", said)


def follow_copilot(room: rtc.Room, copilot: Copilot) -> None:
    """Private requests from the browsers: answered only to whoever asked."""

    def on_stream(reader: Any, identity: str) -> None:
        async def read() -> None:
            with contextlib.suppress(Exception):
                await copilot.handle(await reader.read_all(), identity)

        spawn(read())

    room.register_text_stream_handler(COPILOT_TOPIC, on_stream)


def follow_agent_settings(room: rtc.Room, agent: VoiceAgent) -> None:
    """A moderator switching the AI's actions off (or on) during the meeting."""

    def on_data(packet: rtc.DataPacket) -> None:
        data = _server_settings(packet)
        if data is not None and isinstance(data.get("agentActions"), bool):
            spawn(agent.set_actions(data["agentActions"]))

    room.on("data_received", on_data)


async def follow_meeting(room: rtc.Room, view: Perception) -> None:
    """Keeps the board and polls the agent may look at, and asks the browsers for what exists."""

    def reader(apply: Callable[[str, str], None]) -> Callable[[Any, str], None]:
        def on_stream(stream: Any, identity: str) -> None:
            async def read() -> None:
                with contextlib.suppress(Exception):
                    apply(await stream.read_all(), identity)

            spawn(read())

        return on_stream

    def on_data(packet: rtc.DataPacket) -> None:
        if packet.topic == POLICY_TOPIC and packet.participant is None:
            view.on_policy(packet.data)

    room.on("data_received", on_data)
    request = json.dumps({"type": "request"})
    for topic, apply, kinds in (
        (BOARD_TOPIC, view.on_board, ("board", "present")),
        (POLLS_TOPIC, view.on_polls, ("polls",)),
    ):
        if not set(kinds) & set(view.allowed):
            continue
        room.register_text_stream_handler(topic, reader(apply))
        with contextlib.suppress(Exception):
            await room.local_participant.send_text(request, topic=topic)


def follow_room_settings(room: rtc.Room, thinking_audio: ThinkingAudio) -> None:
    """Applies the room's agent settings changed during the meeting (the typing sound)."""

    def on_data(packet: rtc.DataPacket) -> None:
        data = _server_settings(packet)
        if data is not None and isinstance(data.get("thinkingSound"), bool):
            thinking_audio.set_enabled(data["thinkingSound"])

    room.on("data_received", on_data)


async def on_request(request: JobRequest) -> None:
    """Joins under the agent's real name, already marked voice or captions.

    A voice agent missing any of its own choices (provider, model, voice) is turned away instead
    of falling back to this worker's settings. Transcription-only captions are accepted without
    an agent: the worker fetches the organization's speech account when the job starts.
    """
    metadata = request.job.metadata
    settings = get_settings()
    needs_profile = job_mode(metadata) != "captions" or bool(agent_id_from_metadata(metadata))
    if needs_profile and await load_profile(settings, metadata) is None:
        room = getattr(getattr(request.job, "room", None), "name", None) or "unknown"
        _report_rejected(settings, metadata, str(room)[:200])
        await asyncio.sleep(0.05)
        await request.reject()
        return
    await request.accept(name=display_name(metadata), attributes=join_attributes(metadata))


def build_server(settings: Settings) -> AgentServer:
    server = AgentServer(
        ws_url=str(settings.livekit.url).rstrip("/"),
        api_key=settings.livekit.api_key.get_secret_value(),
        api_secret=settings.livekit.api_secret.get_secret_value(),
        setup_fnc=prewarm,
    )
    server.rtc_session(entrypoint, agent_name=settings.agent.name, on_request=on_request)
    return server


def run() -> None:
    settings = get_settings()
    redaction.install(settings.secret_values())
    logging.getLogger().setLevel(settings.log_level)
    logging.getLogger().addFilter(quiet_stream_noise)
    cli.run_app(build_server(settings))


if __name__ == "__main__":  # pragma: no cover
    run()
