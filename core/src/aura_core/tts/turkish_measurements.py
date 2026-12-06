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


_CURRENCIES = {
    "TL": ("Türk lirası", "kuruş"),
    "TRY": ("Türk lirası", "kuruş"),
    "EUR": ("avro", "sent"),
    "USD": ("Amerikan doları", "sent"),
}
_CURRENCY = re.compile(
    r"(?<![\w.,/+:−–—-])(?P<sign>[+−-]?)"
    r"(?P<whole>[1-9][0-9]{0,2}\.[0-9]{3}|0|[1-9][0-9]{0,5})"
    r"(?:,(?P<fraction>[0-9]{1,2}))? (?P<currency>TRY|TL|EUR|USD)"
    r"(?![\w/\\^'’+−–—-]|\.[\w.])"
)


def spell_turkish_currency(text: str, *, max_chars: int = 4000) -> str:
    """Read explicit Turkish-format amounts; never infer or convert currency."""

    def spoken(match: re.Match[str]) -> str:
        # Keep the trailing endpoint of a numeric range unchanged.
        before = text[max(0, match.start() - 6):match.start()]
        if re.search(r"[0-9]\s*[-−–—+/:]\s*$", before):
            return match[0]
        value = int(match["whole"].replace(".", ""))
        major, minor = _CURRENCIES[match["currency"]]
        cents = int((match["fraction"] or "").ljust(2, "0"))
        thousands, remainder = divmod(value, 1000)
        if value < 1000:
            whole = _small_integer(value)
        else:
            whole = "bin" if thousands == 1 else _small_integer(thousands) + " bin"
            if remainder:
                whole += " " + _small_integer(remainder)
        sign = {"": "", "+": "artı ", "-": "eksi ", "−": "eksi "}[match["sign"]]
        suffix = f" {_small_integer(cents)} {minor}" if cents else ""
        return f"{sign}{whole} {major}{suffix}"

    expanded = _CURRENCY.sub(spoken, text)
    return expanded if len(expanded) <= max_chars else text
