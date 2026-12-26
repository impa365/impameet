"""Taking the floor from the agent.

A person talking always wins: the agent never speaks over a human. Voice activity stops it
through the session (see ``pipeline.build_turn_handling``), and a transcript does the same as
a safety net for when the VAD missed the start of the turn. "Para", "espera" or "não" are all
someone taking the floor, however short.

Two things pause the agent for a moment and then let it go on from where it stopped
(``resume_false_interruption``): background noise, and a listening sound ("uhum", "hmm", a
laugh) made while it speaks. The person is following, not asking for the floor, and ending the
speech there would drop the rest of the answer and have the agent reply to an "uhum".
"""

from __future__ import annotations

import re
import unicodedata

#: A letter or a digit: punctuation and empty transcripts are not someone speaking.
_SPEECH = re.compile(r"[^\W_]", re.UNICODE)
#: Sounds the transcription writes as a note: "[risos]", "(laughs)". Any other word between
#: brackets was said by the person.
_SOUND_NOTE = re.compile(
    r"[\[(]\s*(?:risos?|risadas?|risas?|laugh(?:s|ing|ter)?|tosse|tos|cough(?:s|ing)?)\s*[\])]"
)
#: Listening sounds in the languages of the platform, with any letter held ("hmmm", "ahhh").
#: Never a word with a meaning: "é", "sim", "tá", "ok" or "yeah" may be an answer.
_MURMUR = re.compile(
    r"(?:u+h*u+[mn]+|[aã]+h+[aã]+[mn]*|ajá+|h+u+[mnh]+|h+[mn]+|m+(?:h+m+)?|a+h+|e+h+|u+h+|o+h+)"
)


def should_interrupt(text: str) -> bool:
    """True when this transcript shows that a person is speaking."""
    return bool(_SPEECH.search(text))


def is_murmur(text: str) -> bool:
    """True when the transcript is only listening sounds: nobody is taking the floor."""
    if not should_interrupt(text):
        return False
    spoken = _SOUND_NOTE.sub(" ", unicodedata.normalize("NFC", text).lower())
    return all(_MURMUR.fullmatch(word) for word in re.findall(r"[^\W_]+", spoken))
