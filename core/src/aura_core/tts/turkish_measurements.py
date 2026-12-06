"""A small presentation-only vocabulary for the approved Turkish Piper voice."""
from __future__ import annotations

import re

_DIGITS = ("sıfır", "bir", "iki", "üç", "dört", "beş", "altı", "yedi", "sekiz", "dokuz")
_TENS = ("", "on", "yirmi", "otuz", "kırk", "elli", "altmış", "yetmiş", "seksen", "doksan")
_UNITS = {
    "mm": "milimetre",
    "cm": "santimetre",
    "km": "kilometre",
    "kg": "kilogram",
    "mL": "mililitre",
    "°C": "santigrat derece",
}
# Require an explicit unit and Turkish decimal comma. Do not suffix-match
# version numbers, attached identifiers, fractions or composite units.
_MEASUREMENT = re.compile(
    r"(?<![\w.,/+:−–—-])(?P<sign>[+−-]?)"
    r"(?P<whole>0|[1-9][0-9]{0,3})(?:,(?P<fraction>[0-9]{1,3}))?"
    r" (?P<unit>mm|cm|km|kg|mL|°C)(?![\w°/\\^²³·'’+−–—-])"
    r"(?!\.[\w.])"
)


def _small_integer(value: int) -> str:
    thousands, value = divmod(value, 1000)
    hundreds, value = divmod(value, 100)
    tens, units = divmod(value, 10)
    words = []
    if thousands:
        if thousands > 1:
            words.append(_DIGITS[thousands])
        words.append("bin")
    if hundreds:
        if hundreds > 1:
            words.append(_DIGITS[hundreds])
        words.append("yüz")
    if tens:
        words.append(_TENS[tens])
    if units:
        words.append(_DIGITS[units])
    return " ".join(words) if words else _DIGITS[0]


def spell_turkish_measurements(text: str, *, max_chars: int = 4000) -> str:
    """Spell unambiguous measurements in a sanitized speech copy.

    Fraction digits are read individually to retain leading/trailing zeroes.
    When expansion exceeds the provider's limit, keep the whole cleaned text.
    """
    def spoken(match: re.Match[str]) -> str:
        # Leave spaced numeric ranges, arithmetic and proportions untouched.
        before = text[max(0, match.start() - 6):match.start()]
        if re.search(r"[0-9]\s*[-−–—+/:]\s*$", before):
            return match[0]
        sign = {"": "", "+": "artı ", "-": "eksi ", "−": "eksi "}[match["sign"]]
        whole = _small_integer(int(match["whole"]))
        fraction = match["fraction"]
        digits = " virgül " + " ".join(_DIGITS[int(digit)] for digit in fraction) if fraction else ""
        return f"{sign}{whole}{digits} {_UNITS[match['unit']]}"

    expanded = _MEASUREMENT.sub(spoken, text)
    return expanded if len(expanded) <= max_chars else text
