"""Taking the floor from the agent.

A person talking always wins: the agent never speaks over a human. Voice activity stops it
through the session (see ``pipeline.build_turn_handling``), and a transcript does the same as
a safety net for when the VAD missed the start of the turn. No utterance is filtered out:
"para", "espera", a laugh or a single "uhum" are all someone taking the floor.

Background noise may pause the agent for a moment; when it ends without a real turn, the
session resumes the answer where it stopped (``resume_false_interruption``).
"""

from __future__ import annotations

import re

#: A letter or a digit: punctuation and empty transcripts are not someone speaking.
_SPEECH = re.compile(r"[^\W_]", re.UNICODE)


def should_interrupt(text: str) -> bool:
    """True when this transcript shows that a person is speaking."""
    return bool(_SPEECH.search(text))
