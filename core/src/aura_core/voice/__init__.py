"""Opt-in realtime voice providers and measurement helpers.

Nothing in this package opens a microphone, downloads a model, or grants a
capability.  Runtime composition decides whether a configured provider may be
used.
"""


class AcousticTurnLost(RuntimeError):
    """An approved native decoder failed and retired this turn, not the capture."""
