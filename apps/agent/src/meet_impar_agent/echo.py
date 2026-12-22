"""Telling the agent's own voice from a person speaking.

With the sound on a loudspeaker, a microphone may send the agent's voice back to the room (the
browser's echo cancellation is not perfect, and it needs time to converge). The transcription
then hands the agent its own words as if someone had said them: it stops, answers itself and
can go on like that. This guard compares a transcript with what the agent is saying.

It only looks at speech that started while the agent was speaking: someone who then confirms by
repeating the question ("amanhã às dez") is answering, not echoing.
"""

from __future__ import annotations

import re
import time
import unicodedata
from itertools import pairwise

#: A transcript arrives a little after the sound; past this silence it cannot be an echo.
TAIL_S = 2.0
#: Share of the transcript's word pairs that must be in the agent's own speech. Pairs keep the
#: order, so common words alone ("e o preço?") do not look like an echo.
MIN_SHARED = 0.6
#: Below this many distinct words a transcript is always a person ("para", "não, não, não").
MIN_WORDS = 3
#: How much of the agent's latest speech is kept.
MAX_CHARS = 4000


def _words(text: str) -> list[str]:
    """Lower case, without punctuation. Accents stay: "é o" and "e o" are different words."""
    return re.findall(r"[^\W_]+", unicodedata.normalize("NFC", text).lower())


class EchoGuard:
    """Remembers what the agent said and when it was last speaking."""

    def __init__(self) -> None:
        self._said = ""
        self._speaking = False
        self._overlaps = False
        self._stopped_at = float("-inf")

    def said(self, text: str) -> None:
        """A piece of the text being spoken (pieces may split a word)."""
        self._said = (self._said + text)[-MAX_CHARS:]

    def speaking(self, active: bool, now: float | None = None) -> None:
        """The agent started or stopped making sound."""
        if self._speaking and not active:
            self._stopped_at = time.monotonic() if now is None else now
        if active:
            # Until voice activity says otherwise: it may miss a faint echo the STT hears.
            self._overlaps = True
        self._speaking = active

    def heard_voice(self) -> None:
        """Someone (or the echo) started to make sound in the microphone."""
        self._overlaps = self._speaking

    def is_echo(self, text: str, now: float | None = None) -> bool:
        """True when this transcript is the agent's own speech coming back."""
        at = time.monotonic() if now is None else now
        if not self._overlaps:
            return False
        if not self._speaking and at - self._stopped_at > TAIL_S:
            return False
        heard = _words(text)
        if len(set(heard)) < MIN_WORDS:
            return False
        # Line by line, so the end of a speech never pairs with the start of the next one.
        spoken = {pair for line in self._said.splitlines() for pair in pairwise(_words(line))}
        shared = [pair in spoken for pair in pairwise(heard)]
        # People add their own words around the agent's ("não, agendar para amanhã não"); an echo
        # begins and ends with the agent's.
        return shared[0] and shared[-1] and sum(shared) / len(shared) >= MIN_SHARED
