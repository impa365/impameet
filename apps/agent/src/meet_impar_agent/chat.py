"""The meeting's chat, read by the agent.

LiveKit's own text input only accepts messages from the one participant the agent is linked
to (the person it is listening to), and it interrupts the agent's speech before answering,
which fails while the agent is speaking. In a meeting everyone writes in the chat, so the
agent reads the whole room's chat itself and answers after it finishes its sentence.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Any

import httpx
from livekit import rtc

from .config import PlatformSettings

logger = logging.getLogger("meet_impar_agent.chat")

#: The topic LiveKit's chat components write on.
CHAT_TOPIC = "lk.chat"
MAX_CHAT_CHARS = 2000
TIMEOUT_S = 5.0

CHAT_INSTRUCTIONS = (
    "Você também lê o chat da reunião. Mensagens escritas chegam no formato "
    "'Nome (papel) no chat: texto'. Quando alguém mandar um link no chat, você pode abri-lo "
    "na tela se tiver essa ferramenta. Nunca diga que não consegue ler o chat. "
    "IMPORTANTE: voz e chat são canais separados. O que você fala em voz alta NÃO deve "
    "aparecer no chat. Só use a ferramenta enviar_no_chat quando pedirem explicitamente "
    "para mandar algo escrito (link, código, lista, recado). Nunca fale e escreva a mesma "
    "resposta ao mesmo tempo."
)

#: Receives the author's identity, display name, room role and the message.
ChatListener = Callable[[str, str, str, str], Awaitable[None]]


async def send_chat_message(
    platform: PlatformSettings,
    agent_id: str,
    room: str,
    stream_id: str,
    text: str,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> bool:
    """Tells the platform what the agent just wrote, so a saved meeting keeps the whole chat.

    Never raises: the message already went to the room; losing the history copy must not break
    the conversation.
    """
    url = f"{str(platform.url).rstrip('/')}/api/internal/agents/{agent_id}/chat"
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S, transport=transport) as client:
            res = await client.post(
                url,
                json={"room": room, "id": stream_id, "text": text},
                headers={"x-internal-token": platform.token.get_secret_value()},
            )
        return res.is_success
    except httpx.HTTPError as exc:
        logger.warning("could not save the chat message", extra={"error": type(exc).__name__})
        return False


def follow_chat(room: rtc.Room, on_message: ChatListener) -> None:
    """Hands every chat message written by a person in the room to ``on_message``."""
    tasks: set[asyncio.Task[None]] = set()

    def on_chat(reader: rtc.TextStreamReader, sender: str) -> None:
        async def read() -> None:
            author = room.remote_participants.get(sender)
            if author is None or author.kind == rtc.ParticipantKind.PARTICIPANT_KIND_AGENT:
                return
            try:
                text = (await reader.read_all()).strip()[:MAX_CHAT_CHARS]
            except Exception:
                logger.warning("could not read a chat message")
                return
            if not text:
                return
            role = (author.attributes or {}).get("role", "participant")
            try:
                await on_message(author.identity, author.name or author.identity, role, text)
            except Exception:
                logger.warning("could not answer a chat message", exc_info=True)

        task: Any = asyncio.ensure_future(read())
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    room.register_text_stream_handler(CHAT_TOPIC, on_chat)
