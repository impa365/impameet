"""The agent as seen by the room: who is talking, when to stay quiet, what it sees."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import AsyncIterable, AsyncIterator, Awaitable, Callable, Iterable
from dataclasses import dataclass, replace
from typing import Any

from livekit import rtc
from livekit.agents import (
    Agent,
    ModelSettings,
    StopResponse,
    UserStateChangedEvent,
    get_job_context,
    llm,
    stt,
)

from .bargein import is_murmur, should_interrupt
from .chat import CHAT_INSTRUCTIONS, CHAT_TOPIC
from .echo import EchoGuard
from .health import (
    SKIP_MUTED,
    SKIP_NOT_ADDRESSED,
    SKIP_PEERS,
    HealthReporter,
)
from .knowledge import KNOWLEDGE_NOTE, KnowledgeClient, knowledge_tools, training_note
from .languages import guess_language, languages_note, main_language, pick_language, words
from .listening import is_addressed, is_moderator
from .moderation import KNOCK_PROMPT, Heard, ModerationClient, moderation_note, moderation_tools
from .perception import Perception, perception_note, perception_tools
from .profile import AgentProfile, MutePolicy
from .providers import voice_options
from .screen import SCREEN_INSTRUCTIONS, ScreenClient, Snapshot, screen_tools
from .tools import ToolsClient, ToolSpec, external_tools, tools_note
from .workspace import WORKSPACE_NOTE, Workspace, workspace_tools

logger = logging.getLogger("meet_impar_agent.persona")

ROLE_LABELS = {"moderator": "moderador", "guest": "convidado", "participant": "participante"}
SPEAKER_INSTRUCTIONS = (
    "Várias pessoas podem falar com você. Cada fala chega no formato 'Nome (papel): texto'. "
    "Saiba sempre quem disse o quê, chame as pessoas pelo nome quando fizer sentido e nunca "
    "trate falas de pessoas diferentes como se fossem de uma só. "
    "Não repita esse prefixo nas suas respostas."
)
_MUTE_HOW = (
    "Se pedirem para você ficar quieto, em silêncio ou se mutar, chame silenciar_voz. Em "
    "silêncio você continua ouvindo; quando pedirem para você voltar a falar ou ligar o "
    "microfone, chame ativar_voz."
)
MUTE_INSTRUCTIONS: dict[MutePolicy, str] = {
    "everyone": _MUTE_HOW + " Qualquer pessoa pode pedir isso.",
    "moderators": _MUTE_HOW
    + " Só moderadores podem pedir isso (o papel aparece entre parênteses); se outra pessoa "
    "pedir, explique com educação que só um moderador pode.",
    "disabled": "",
}
MUTED_NOTE = (
    "\n\nAGORA VOCÊ ESTÁ EM SILÊNCIO: não fale em voz alta. Suas respostas vão só para o "
    "chat da reunião (sem áudio). Não chame enviar_no_chat só para repetir o que já vai "
    "para o chat. Só chame ativar_voz se pedirem para você voltar a falar."
)
PEERS_NOTE = (
    "\n\nHÁ OUTROS ASSISTENTES DE IA NESTA REUNIÃO: {peers}. Cada um cuida da sua parte. "
    "Só responda quando chamarem o seu nome ou quando outro assistente passar a vez para você. "
    "Quando terminar a sua parte e for a vez de outro assistente (porque pediram ou porque "
    "combinaram uma ordem), chame passar_a_vez com o nome dele e o que ele deve fazer."
)
ACTIONS_OFF_NOTE = (
    "\n\nOS MODERADORES DESLIGARAM AS AÇÕES DA IA NESTA SALA: não aja sobre pessoas, não use "
    "ferramentas externas e não olhe o quadro, as enquetes nem as telas. Continue conversando."
)
HANDOFF_PROMPT = (
    "{giver} passou a vez para você e pediu: {request}. Faça isso agora, falando para a "
    "reunião, de forma curta e clara."
)
_REPLY_PEEK_WORDS = 6
_TEXT_EVENTS = (
    stt.SpeechEventType.INTERIM_TRANSCRIPT,
    stt.SpeechEventType.PREFLIGHT_TRANSCRIPT,
    stt.SpeechEventType.FINAL_TRANSCRIPT,
)

#: Tells the platform what the agent wrote in the chat: room name, stream id, text.
ChatRecorder = Callable[[str, str, str], Awaitable[None]]


@dataclass(frozen=True)
class Talker:
    name: str
    role: str
    identity: str = ""
    org_role: str = ""
    owner: bool = False

    def label(self) -> str:
        extra = ""
        if self.owner:
            extra = ", dono da sala"
        elif self.org_role in ("admin", "manager"):
            extra = f", {self.org_role}"
        return f"{self.name} ({ROLE_LABELS.get(self.role, 'participante')}{extra})"


SpeakerLookup = Callable[[], Talker | None]
MuteListener = Callable[[bool], Awaitable[None]]
#: Hands the floor to another assistant by name; returns what to tell the model.
Handoff = Callable[[str, str], Awaitable[str]]


def _nobody() -> Talker | None:
    return None


class VoiceAgent(Agent):
    def __init__(
        self,
        profile: AgentProfile,
        *,
        speaker: SpeakerLookup = _nobody,
        on_mute: MuteListener | None = None,
        screen: ScreenClient | None = None,
        handoff: Handoff | None = None,
        moderation: ModerationClient | None = None,
        tools_client: ToolsClient | None = None,
        tool_specs: tuple[ToolSpec, ...] = (),
        perception: Perception | None = None,
        workspace: Workspace | None = None,
        actions: bool = True,
        hearing: Callable[[Talker, str], None] | None = None,
        knowledge: KnowledgeClient | None = None,
        health: HealthReporter | None = None,
        chat_recorder: ChatRecorder | None = None,
    ) -> None:
        self._profile = profile
        self._speaker = speaker
        self._on_mute = on_mute
        self._health = health
        self._handoff = handoff
        self._view_id: str | None = None
        self.muted = False
        self.peers: tuple[str, ...] = ()
        self._voices = dict(profile.voices)
        self._main_language = main_language(self._voices)
        self.language = self._main_language
        self._current_voice: str | None = self._voices.get(self._main_language)
        self._heard: Heard | None = None
        self._echo = EchoGuard()
        # Who spoke in the turn being heard, and in the turn the agent is answering.
        self._speaking: dict[str, Talker] = {}
        self._authors: tuple[Talker, ...] = ()
        self._actions = actions
        self.perception = perception
        self.workspace = workspace
        self._hearing = hearing
        self._chat_recorder = chat_recorder

        tools: list[Any] = []
        if handoff is not None:
            tools += self._handoff_tools()
        parts: list[str] = []
        self._knowledge = knowledge
        tools += self._chat_tools()
        if screen is not None:
            tools += screen_tools(screen, self)
            parts.append(SCREEN_INSTRUCTIONS)
        if profile.mute_policy != "disabled":
            tools += self._mute_tools()
            parts.append(MUTE_INSTRUCTIONS[profile.mute_policy])
        self._moderates_lobby = moderation is not None and "lobby" in profile.moderation_tools
        if moderation is not None and profile.moderation_tools:
            tools += moderation_tools(
                moderation,
                self,
                profile.moderation_tools,
                has_rules=bool(profile.moderation_rules),
            )
            parts.append(moderation_note(profile.moderation_tools, profile.moderation_rules))
        if tools_client is not None and tool_specs:
            tools += external_tools(tools_client, self, tool_specs)
            parts.append(tools_note(tool_specs))
        if perception is not None and perception.allowed:
            tools += perception_tools(perception, self)
            parts.append(perception_note(perception.allowed))
        if workspace is not None:
            tools += workspace_tools(workspace, self)
            parts.append(WORKSPACE_NOTE)
        # What the room gives the agent (screen, moderation, tools...) stays for the meeting;
        # what the admin writes (instructions, training, knowledge) can change during it.
        self._room_parts = parts
        self._room_tools = tools
        self._base_instructions = self._compose()
        # People always take the floor from the agent; see `bargein`.
        super().__init__(
            instructions=self._current_instructions(),
            tools=self._all_tools(),
            turn_handling={"interruption": {"enabled": True}},
        )

    def _compose(self) -> str:
        p = self._profile
        parts = [
            p.instructions,
            training_note(p.style_rules, p.examples),
            SPEAKER_INSTRUCTIONS,
            CHAT_INSTRUCTIONS,
            languages_note(p.voices),
            KNOWLEDGE_NOTE if self._knowledge is not None else "",
            *self._room_parts,
        ]
        return "\n\n".join(x for x in parts if x)

    def _all_tools(self) -> list[Any]:
        extra = knowledge_tools(self._knowledge) if self._knowledge is not None else []
        return [*self._room_tools, *extra]

    async def apply_profile(self, profile: AgentProfile, knowledge: KnowledgeClient | None) -> bool:
        """An admin changed the agent during the meeting: new instructions, training or bases.

        The voice, the models and the room's tools need a new session; these do not.
        """
        before = self._profile
        same = (profile.instructions, profile.style_rules, profile.examples) == (
            before.instructions,
            before.style_rules,
            before.examples,
        ) and (knowledge is None) == (self._knowledge is None)
        if same:
            return False
        self._profile = replace(
            before,
            instructions=profile.instructions,
            style_rules=profile.style_rules,
            examples=profile.examples,
            knowledge_bases=profile.knowledge_bases,
        )
        tools_changed = (knowledge is None) != (self._knowledge is None)
        self._knowledge = knowledge
        self._base_instructions = self._compose()
        await self.update_instructions(self._current_instructions())
        if tools_changed:
            await self.update_tools(self._all_tools())
        logger.info(
            "profile changed during the meeting", extra={"knowledge": knowledge is not None}
        )
        return True

    async def on_chat(self, identity: str, name: str, role: str, text: str) -> None:
        """A chat message: answered like speech, after the agent finishes its sentence."""
        who = Talker(name=name, role=role, identity=identity)
        line = f"{who.label()} no chat: {text}"
        if self._hearing is not None:
            self._hearing(who, f"[chat] {text}")
        quiet = self.muted or self._profile.respond_mode == "when_named" or bool(self.peers)
        if quiet and not is_addressed(text, self._profile.name, self.peers):
            # Not for the agent: it still knows what was written.
            ctx = self.chat_ctx.copy()
            ctx.add_message(role="user", content=line)
            await self.update_chat_ctx(ctx)
            return
        self._authors = (who,)
        self.session.generate_reply(user_input=line)

    async def on_enter(self) -> None:
        self.session.on(
            "agent_state_changed", lambda ev: self._echo.speaking(ev.new_state == "speaking")
        )
        self.session.on("user_state_changed", self._on_user_state)
        if self._profile.greeting:
            self.session.say(self._profile.greeting)

    def _on_user_state(self, ev: UserStateChangedEvent) -> None:
        if ev.new_state == "speaking":
            self._echo.heard_voice()

    # -- who is talking -------------------------------------------------------------------

    def label_event(self, event: stt.SpeechEvent | str) -> stt.SpeechEvent | str:
        """Prefixes transcripts with the speaker, so the model knows who said what."""
        if not isinstance(event, stt.SpeechEvent) or event.type not in _TEXT_EVENTS:
            return event
        if not event.alternatives or not event.alternatives[0].text.strip():
            return event
        first = event.alternatives[0]
        if event.type == stt.SpeechEventType.FINAL_TRANSCRIPT and self._echo.is_echo(first.text):
            # The session skips an empty final: a speech paused by its own echo then resumes.
            logger.info("ignored the echo of the agent's own voice")
            event.alternatives[0] = replace(first, text="")
            return event
        if event.type == stt.SpeechEventType.FINAL_TRANSCRIPT and self._just_listening(first.text):
            # The session skips an empty final, so the speech it paused resumes.
            event.alternatives[0] = replace(first, text="")
            return event
        who = self._speaker()
        if event.type == stt.SpeechEventType.FINAL_TRANSCRIPT and who is not None:
            self._heard = Heard(
                at=time.monotonic(), text=first.text, identity=who.identity, role=who.role
            )
            if who.identity:
                self._speaking[who.identity] = who
            if self._hearing is not None:
                self._hearing(who, first.text)
        if event.type == stt.SpeechEventType.FINAL_TRANSCRIPT:
            # Voice activity pauses the agent through the session; this guarantees a stop when
            # the turn is committed even if the VAD missed it.
            self._maybe_barge_in(first.text)
        tag = ""
        if len(self._voices) > 1:
            if event.type != stt.SpeechEventType.INTERIM_TRANSCRIPT:
                self.language = pick_language(
                    self.language, first.language, first.text, self._voices
                )
            tag = f"[{self.language}] "
        if who is None and not tag:
            return event
        prefix = f"{who.label()} {tag}".rstrip() if who else tag.rstrip()
        event.alternatives[0] = replace(first, text=f"{prefix}: {first.text}")
        return event

    async def stt_node(
        self, audio: AsyncIterable[rtc.AudioFrame], model_settings: ModelSettings
    ) -> AsyncIterator[stt.SpeechEvent | str]:
        events: Any = Agent.default.stt_node(self, audio, model_settings)
        if asyncio.iscoroutine(events):
            events = await events
        if events is None:
            return
        async for event in events:
            yield self.label_event(event)

    async def on_user_turn_completed(
        self, turn_ctx: llm.ChatContext, new_message: llm.ChatMessage
    ) -> None:
        """Silent or "when named" agents only react when someone says their name."""
        self._authors = tuple(self._speaking.values())
        self._speaking = {}
        text = new_message.text_content or ""
        # With other assistants in the call, answering everything would make them talk over
        # each other: each one waits for its name (or for the floor to be handed to it).
        quiet = self.muted or self._profile.respond_mode == "when_named" or bool(self.peers)
        if quiet and not is_addressed(text, self._profile.name, self.peers):
            if self._health is not None:
                if self.muted:
                    code = SKIP_MUTED
                elif self.peers:
                    code = SKIP_PEERS
                else:
                    code = SKIP_NOT_ADDRESSED
                self._health.skip(code)
            raise StopResponse()

    def current_speaker(self) -> Talker | None:
        return self._speaker()

    def actions_allowed(self) -> bool:
        """False while the room's moderators have switched the AI's actions off."""
        return self._actions

    async def set_actions(self, allowed: bool) -> None:
        if allowed == self._actions:
            return
        self._actions = allowed
        await self.update_instructions(self._current_instructions())

    def turn_authors(self) -> tuple[Talker, ...]:
        """Everyone who spoke in the turn being answered (empty for replies nobody asked for)."""
        return self._authors

    def last_heard(self) -> Heard | None:
        return self._heard

    def on_lobby_knock(self) -> None:
        """Someone asked to join: an agent that answers the waiting room tells the meeting."""
        if not self._moderates_lobby or self.muted:
            return
        self._authors = ()
        try:
            self.session.generate_reply(instructions=KNOCK_PROMPT)
        except RuntimeError:
            return

    def _just_listening(self, text: str) -> bool:
        """An "uhum" in the middle of the agent's speech. Said to a quiet agent, it is an answer."""
        if not is_murmur(text):
            return False
        try:
            speech = self.session.current_speech
        except RuntimeError:
            return False
        if speech is None or speech.interrupted or speech.done():
            return False
        logger.info("kept the floor: a participant is only following along")
        return True

    def _maybe_barge_in(self, text: str) -> bool:
        """Hard-stops the speech when a committed turn shows someone took the floor."""
        try:
            session = self.session
        except RuntimeError:
            return False
        speech = session.current_speech
        if speech is None or speech.interrupted or speech.done():
            return False
        if not should_interrupt(text):
            return False
        if session.agent_state not in ("speaking", "thinking"):
            # The VAD already paused the audio; the session commits the turn from here. While
            # thinking (a tool call, an answer in flight) there is no pause to rely on: stop it.
            return False
        # Force it even for a speech the framework marked uninterruptible (tool calls):
        # nothing the agent says is more important than not talking over a person.
        session.interrupt(force=True)
        logger.info("stopped speaking: a participant took the floor")
        return True

    # -- other assistants in the room -----------------------------------------------------

    def _current_instructions(self) -> str:
        text = self._base_instructions
        if self.peers:
            text += PEERS_NOTE.format(peers=", ".join(self.peers))
        if self.muted:
            text += MUTED_NOTE
        if not self._actions:
            text += ACTIONS_OFF_NOTE
        return text

    async def set_peers(self, names: Iterable[str]) -> None:
        peers = tuple(sorted({n for n in names if n and n != self._profile.name}))
        if peers == self.peers:
            return
        self.peers = peers
        await self.update_instructions(self._current_instructions())

    async def take_floor(self, giver: str, request: str) -> None:
        """Another assistant handed over: speak now, unless told to stay quiet."""
        if self.muted:
            return
        self._authors = ()  # a handoff is not a request from anyone in the call
        self.session.generate_reply(
            instructions=HANDOFF_PROMPT.format(
                giver=giver, request=request or "apresente a sua parte"
            )
        )

    def _handoff_tools(self) -> list[llm.FunctionTool[..., Any]]:
        @llm.function_tool(name="passar_a_vez")
        async def hand_over(assistente: str, pedido: str) -> str:
            """Passa a vez para outro assistente de IA da reunião.

            Args:
                assistente: o nome do outro assistente, como aparece na reunião.
                pedido: o que ele deve fazer agora (por exemplo, apresentar a parte dele).
            """
            if self._handoff is None:
                return "Não é possível passar a vez agora."
            return await self._handoff(assistente, pedido)

        return [hand_over]

    # -- staying quiet (no speech is synthesised, so nothing is billed) --------------------

    def _use_voice_for_language(self) -> None:
        """Switches to the reply language's voice (a no-op with a single voice)."""
        voice = self._voices.get(self.language)
        tts = getattr(self.session, "tts", None)
        if not voice or voice == self._current_voice or tts is None:
            return
        update = getattr(tts, "update_options", None)
        if update is not None:
            update(**voice_options(self._profile.tts_provider, voice, self.language))
            self._current_voice = voice

    async def _voice_for_reply(self, text: AsyncIterable[str]) -> AsyncIterable[str]:
        """Reads the start of the reply, so the voice matches the language actually written."""
        if len(self._voices) < 2:  # noqa: PLR2004
            return text
        chunks = aiter(text)
        head: list[str] = []
        async for chunk in chunks:
            head.append(chunk)
            sofar = "".join(head).rstrip()
            if len(words(sofar)) >= _REPLY_PEEK_WORDS or (sofar and sofar[-1] in ".!?"):
                break
        written = guess_language("".join(head))
        if written in self._voices:
            self.language = written

        async def replay() -> AsyncIterator[str]:
            for chunk in head:
                yield chunk
            async for chunk in chunks:
                yield chunk

        return replay()

    async def _remember(self, text: AsyncIterable[str]) -> AsyncIterator[str]:
        """Keeps what is about to be spoken, to recognise it if it comes back as an echo."""
        self._echo.said("\n")  # never joins this speech to the previous one
        async for chunk in text:
            self._echo.said(chunk)
            yield chunk

    async def tts_node(
        self, text: AsyncIterable[str], model_settings: ModelSettings
    ) -> AsyncIterator[rtc.AudioFrame]:
        if self.muted:
            return
        text = await self._voice_for_reply(text)
        self._use_voice_for_language()
        frames: Any = Agent.default.tts_node(self, self._remember(text), model_settings)
        if asyncio.iscoroutine(frames):
            frames = await frames
        if frames is None:
            return
        async for frame in frames:
            if self.muted:  # silenced mid-sentence: stop right away
                return
            yield frame

    def may_change_mute(self) -> bool:
        if self._profile.mute_policy == "everyone":
            return True
        if self._profile.mute_policy != "moderators":
            return False
        authors = self.turn_authors()
        if authors:
            return all(is_moderator(a.role, a.org_role, a.owner) for a in authors)
        who = self._speaker()
        return who is not None and is_moderator(who.role, who.org_role, who.owner)

    async def set_muted(self, muted: bool) -> None:
        self.muted = muted
        await self.update_instructions(self._current_instructions())
        if self._health is not None:
            if muted:
                self._health.skip(SKIP_MUTED)
            else:
                self._health.unmuted()
        if self._on_mute is not None:
            await self._on_mute(muted)

    def _chat_tools(self) -> list[llm.FunctionTool[..., Any]]:
        @llm.function_tool(name="enviar_no_chat")
        async def send_chat(mensagem: str = "") -> str:
            """Envia um texto só no chat da reunião, sem falar em voz alta.

            Use quando pedirem para mandar link, código, lista ou qualquer recado escrito.
            Não use para repetir o que você acabou de falar (voz e chat são canais separados).
            """
            text = (mensagem or "").strip()
            if not text:
                return "Nada para enviar: a mensagem estava vazia."
            if self.muted:
                return (
                    "Você já está em silêncio: a sua resposta falada já vai para o chat. "
                    "Não precisa chamar esta ferramenta agora."
                )
            await self.post_text(text[:2000])
            return "Mensagem enviada só no chat. Não fale essa mensagem em voz alta."

        return [send_chat]

    def _mute_tools(self) -> list[llm.FunctionTool[..., Any]]:
        @llm.function_tool(name="silenciar_voz")
        async def mute() -> str:
            """Fica em silêncio: continua ouvindo, mas para de falar até pedirem para voltar."""
            if not self.may_change_mute():
                return "Só moderadores podem pedir isso. Explique com educação."
            await self.set_muted(True)
            return (
                "Você está em silêncio agora. Não fale; suas próximas respostas vão só para o chat."
            )

        @llm.function_tool(name="ativar_voz")
        async def unmute() -> str:
            """Volta a falar depois de ter ficado em silêncio."""
            if not self.may_change_mute():
                return "Só moderadores podem pedir isso. Continue em silêncio."
            await self.set_muted(False)
            return "Sua voz voltou. Diga em poucas palavras que voltou a falar."

        return [mute, unmute]

    # -- seeing the shared screen ---------------------------------------------------------

    async def see(self, snapshot: Snapshot) -> None:
        """Puts the current screen image in the conversation, replacing the previous one."""
        await self.show_image(
            "[Imagem da tela que você está mostrando agora na reunião]", snapshot.image_b64
        )

    async def post_text(self, text: str) -> None:
        """Sends text to the room's chat, as this agent (outside a job there is no room)."""
        try:
            room = get_job_context().room
        except RuntimeError:
            return
        try:
            info = await room.local_participant.send_text(text, topic=CHAT_TOPIC)
        except Exception as exc:
            logger.warning("could not post to the chat", extra={"error": type(exc).__name__})
            return
        if self._chat_recorder is not None:
            try:
                await self._chat_recorder(room.name, info.stream_id, text)
            except Exception as exc:
                logger.warning(
                    "could not save the chat message", extra={"error": type(exc).__name__}
                )

    async def show_image(self, label: str, image_b64: str) -> None:
        """One image in the conversation at a time: a new one replaces the last one."""
        chat_ctx = self.chat_ctx.copy()
        if self._view_id is not None:
            chat_ctx.items[:] = [item for item in chat_ctx.items if item.id != self._view_id]
        message = chat_ctx.add_message(
            role="user",
            content=[
                label,
                llm.ImageContent(
                    image=f"data:image/jpeg;base64,{image_b64}", inference_detail="low"
                ),
            ],
        )
        self._view_id = message.id
        await self.update_chat_ctx(chat_ctx)
