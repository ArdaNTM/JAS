"""Offline local shape-key deformation envelope. Never opens or renders assets.

The inputs are three exact, matching triangles: neutral, old fully open,
and new fully open, where an editable shape is an ordinary linear blend.
Between samples, the two edges are linear, their cross product is
quadratic, and area/orientation inequalities are polynomials. Prove a
conservative envelope over every blend weight, not just exported screenshots.

An inconclusive result is not success. This is a geometric claim about a
single triangle and shape key only. It does not prove a real-looking pose,
skin shading, an absence of self-intersection or a second blend key.
"""
from __future__ import annotations

from dataclasses import dataclass
from fractions import Fraction
from math import comb, isfinite
from typing import Iterable, Sequence

ZERO = Fraction(0)
ONE = Fraction(1)

Point = tuple[Fraction, Fraction, Fraction]
Triangle = tuple[Point, Point, Point]
Polynomial = tuple[Fraction, ...]


def _ratio(value: Fraction | int | float) -> Fraction:
    # Plain binary float values from the actual file are exact inputs, not
    # decimal artist notation. Aliases such as bool and custom arithmetic
    # subclasses are outside the profile.
    if type(value) not in (int, float, Fraction):
        raise ValueError("Sayı biçimi bilinmiyor.")
    if type(value) is float and not isfinite(value):
        raise ValueError("Yalnız sonlu sayılar kullanılabilir.")
    if abs(value) > 10:
        raise ValueError("Ölçü yerel metre sınırını aşıyor.")
    return Fraction(value)


def _triangle(rows: Sequence[Sequence[float]]) -> Triangle:
    if len(rows) != 3 or any(len(row) != 3 for row in rows):
        raise ValueError("Aynı sıra ile üç yerel nokta gerekli.")
    return tuple(tuple(_ratio(x) for x in row) for row in rows)


def _sub(a: Point, b: Point) -> Point:
    return tuple(x-y for x, y in zip(a, b, strict=True))


def _cross(a: Point, b: Point) -> Point:
    return (
        a[1]*b[2] - a[2]*b[1],
        a[2]*b[0] - a[0]*b[2],
        a[0]*b[1] - a[1]*b[0],
    )


def _axis(n: Triangle, p: Triangle) -> tuple[Polynomial, Polynomial, Polynomial]:
    u, v = _sub(n[1], n[0]), _sub(n[2], n[0])
    du = _sub(_sub(p[1], p[0]), u)
    dv = _sub(_sub(p[2], p[0]), v)
    a, d, b, c = _cross(u, v), _cross(du, dv), _cross(u, dv), _cross(du, v)
    return tuple((a[i], b[i] + c[i], d[i]) for i in range(3))


def _combine(a: Polynomial, b: Polynomial, factor: Fraction = ONE) -> Polynomial:
    return tuple((a[i] if i < len(a) else ZERO) + (factor*b[i] if i < len(b) else ZERO)
                 for i in range(max(len(a), len(b))))


def _multiply(a: Polynomial, b: Polynomial) -> Polynomial:
    out = [ZERO]*(len(a)+len(b)-1)
    for i, x in enumerate(a):
        if not x:
            continue
        for j, y in enumerate(b):
            if y:
                out[i+j] += x*y
    return tuple(out)


def _dot(a: tuple[Polynomial, ...], b: tuple[Polynomial, ...]) -> Polynomial:
    out = (ZERO,)
    for x, y in zip(a, b, strict=True):
        out = _combine(out, _multiply(x, y))
    return out


def _bernstein(a: Polynomial) -> Polynomial:
    # Convert power coefficients to controls on [0,1]. Each control hull
    # encloses the scalar curve. Float rounding cannot turn a tiny failure into
    # a pass: this conversion and all subinterval operations are exact.
    n = len(a) - 1
    return tuple(sum((a[k] * Fraction(comb(j, k), comb(n, k))
                      for k in range(j+1)), ZERO)
                 for j in range(n+1))


def _half(a: Polynomial) -> tuple[Polynomial, Polynomial]:
    left, right = [a[0]], [a[-1]]
    while len(a) > 1:
        a = tuple((x+y)/2 for x, y in zip(a, a[1:]))
        left.append(a[0])
        right.append(a[-1])
    return tuple(left), tuple(reversed(right))


@dataclass(frozen=True)
class Envelope:
    state: str
    witness: Fraction | tuple[Fraction, Fraction] | None
    depth: int


def _classify(a: Polynomial, *, budget: int, strict: bool) -> Envelope:
    stack = [(_bernstein(a), ZERO, ONE, 0)]
    uncertain = None
    greatest = 0
    check_pass = (lambda x: x > 0) if strict else (lambda x: x >= 0)
    while stack:
        controls, start, stop, depth = stack.pop()
        greatest = max(greatest, depth)
        if not check_pass(controls[0]):
            return Envelope("aşıldı", start, depth)
        if not check_pass(controls[-1]):
            return Envelope("aşıldı", stop, depth)
        if check_pass(min(controls)):
            continue
        if depth == budget:
            uncertain = uncertain or (start, stop)
            continue
        left, right = _half(controls)
        middle = (start+stop)/2
        stack.append((right, middle, stop, depth+1))
        stack.append((left, start, middle, depth+1))
    return Envelope("belirsiz" if uncertain else "geçti", uncertain, greatest)


def triangle_envelope(neutral: Sequence[Sequence[float]],
                      previous: Sequence[Sequence[float]],
                      proposed: Sequence[Sequence[float]], *,
                      area_ratio_min=Fraction(2, 5),
                      area_ratio_max=Fraction(4),
                      orientation_min=Fraction(3, 5),
                      area_twice_floor=Fraction(1, 10_000_000_000),
                      budget: int = 7) -> dict[str, Envelope]:
    """Return exact conservative tests on one triangle over the whole interval.

    Ratios are measured with respect to the prior jaw blend, not to the
    neutral pose. The two poses must have the same topology and vertex order,
    established by the caller before invoking this function.
    """
    if type(budget) is not int or not 0 <= budget <= 10:
        raise ValueError("Bölümlendirme sınırı 0–10 olmalı.")
    lo, hi, cosine, floor = map(_ratio,
        (area_ratio_min, area_ratio_max, orientation_min, area_twice_floor))
    if not ZERO < lo <= ONE <= hi or not ZERO < cosine < ONE or not ZERO < floor < ONE:
        raise ValueError("Yüzey sınırları geçerli değil.")
    n, p, q = map(_triangle, (neutral, previous, proposed))
    before = _axis(n, p)
    after = _axis(n, q)
    old_area = _dot(before, before)
    new_area = _dot(after, after)
    signed = _dot(before, after)
    polynomials = {
        "onceki_dejenere_degil": (_combine(old_area, (floor**2,), -ONE), True),
        "aday_dejenere_degil": (_combine(new_area, (floor**2,), -ONE), True),
        "alan_alt_sinir": (_combine(new_area, old_area, -(lo**2)), False),
        "alan_ust_sinir": (_combine(tuple(x*hi**2 for x in old_area), new_area, -ONE), False),
        "yon_isareti": (signed, True),
        "yon_acisi": (_combine(_multiply(signed, signed),
                               _multiply(old_area, new_area), -(cosine**2)), False),
    }
    return {name: _classify(polynomial, budget=budget, strict=strict)
            for name, (polynomial, strict) in polynomials.items()}


def checked_all(records: Iterable[tuple[Sequence[Sequence[float]], ...]], *,
                maximum: int = 18_000) -> tuple[int, tuple[int, dict[str, Envelope]] | None]:
    """Stop at a single non-passing triangle, including inconclusive intervals."""
    if type(maximum) is not int or not 1 <= maximum <= 30_000:
        raise ValueError("Yüzey sayısı sınırı geçerli değil.")
    count = 0
    for count, item in enumerate(records, start=1):
        if count > maximum:
            raise ValueError("Yüzey sayısı sınırı aşıldı.")
        result = triangle_envelope(*item)
        if any(row.state != "geçti" for row in result.values()):
            return count, (count-1, result)
    if count == 0:
        raise ValueError("Karşılaştırılacak yüzey yok.")
    return count, None
