"""Read-only four-capture diagnosis for one local Derin tongue experiment.

Given original/new, each with a matching Godot capture with the tongue hidden,
measure visibility changes separately from the newly revealed surface. A PNG
digest proves input identity, not how it was rendered or what the pixels depict.
This report never qualifies a model or authorizes production.
"""
from __future__ import annotations

import argparse
from dataclasses import dataclass, field
from pathlib import Path
import sys

from story_actor_recipe_preflight import ACTOR, SHA, directory, encode, equal_hash, need, open_regular, still_dimensions
from story_actor_recipe_review_handoff import bounded_still_rows, entries, keys, pinned_json
from story_godot_export import StoryExportError

PROFILE = "derin-dil-gorunurluk-kontrolu-1"
MANIFEST = "derin-dil-kare-izleri.json"
REFERENCE_GLB = "de34edb5b08198d08a13a3bc7e70078030cfc56618f779e4837524105bf23ccc"
ANGLES = ("front", "quarter", "reverse")
POSES = ("neutral", "soft", "speech", "open")
STATES = ("once-acik", "once-gizli", "sonra-acik", "sonra-gizli")
W, H = 850, 890
MAX_IMAGE = 1_600_000
VISIBILITY = 2
OTHER_CHANGE = 1
HIGHLIGHT = 175


def key(angle: str, pose: str) -> str:
    return angle + "-" + pose


def frame_leaf(angle: str, pose: str, state: str) -> str:
    return f"{angle}-{pose}-{state}.png"


def level(rgb: bytes) -> int:
    # Rounded Rec.709 of gamma-coded samples, not calibrated light output.
    return (2126 * rgb[0] + 7152 * rgb[1] + 722 * rgb[2] + 5000) // 10_000


def peak(left: bytes, right: bytes) -> int:
    return max(abs(left[0] - right[0]), abs(left[1] - right[1]), abs(left[2] - right[2]))


@dataclass
class Box:
    left: int = W
    right: int = -1
    top: int = H
    bottom: int = -1

    def add(self, x, y):
        self.left = min(self.left, x)
        self.right = max(self.right, x)
        self.top = min(self.top, y)
        self.bottom = max(self.bottom, y)

    def json(self):
        if self.right < 0:
            return None
        return [self.left, self.top, self.right + 1, self.bottom + 1]


@dataclass
class Spectrum:
    count: int = 0
    histogram: list[int] = field(default_factory=lambda: [0] * 256)
    frame_box: Box = field(default_factory=Box)

    def add(self, x, y, color):
        self.histogram[level(color)] += 1
        self.count += 1
        self.frame_box.add(x, y)

    @property
    def extremes(self):
        if not self.count:
            return None, None
        first = next(i for i, count in enumerate(self.histogram) if count)
        last = next(i for i in range(255, -1, -1) if self.histogram[i])
        return first, last

    def percentile95(self):
        if not self.count:
            return None
        target = (self.count * 95 + 99) // 100
        for i, count in enumerate(self.histogram):
            target -= count
            if target <= 0:
                return i
        raise AssertionError("histogram")

    def json(self):
        return {"piksel": self.count, "cerceve": self.frame_box.json(),
                "parlak_piksel": sum(self.histogram[HIGHLIGHT:]),
                "min_rgb_parlakligi": self.extremes[0], "max_rgb_parlakligi": self.extremes[1],
                "yuzdelik95_rgb_parlakligi": self.percentile95()}


def rgb_rows(raw: bytes):
    for row, channels in bounded_still_rows(raw):
        if channels == 4:
            need(row[3::4] == b"\xff" * (len(row) // 4),
                 "Saydam kare ile ağız yüzeyi ayrılamaz.")
            rgb = bytearray(len(row) // 4 * 3)
            for channel in range(3):
                rgb[channel::3] = row[channel::4]
            yield rgb
        else:
            yield row


def compare_four(raws, *, width=W, height=H):
    need(len(raws) == 4 and all(still_dimensions(raw) == (width, height) for raw in raws),
         "Dört kayıt aynı boyutta, yerel Godot karesi olmalı.")
    previous, candidate, same = Spectrum(), Spectrum(), Spectrum()
    exposed, occluded = Spectrum(), Spectrum()
    changed, biggest, unattributed = 0, 0, 0
    raw_box, outside_box = Box(), Box()
    for y, (old, hidden_old, new, hidden_new) in enumerate(zip(*(rgb_rows(raw) for raw in raws), strict=True)):
        if hidden_old != hidden_new:
            raise ValueError(f"Dil iki karede de gizliyken sahne değişiyor (satır {y + 1}).")
        if old == hidden_old == new:
            continue
        for i in range(0, width * 3, 3):
            a, z, b = old[i:i+3], hidden_old[i:i+3], new[i:i+3]
            if a == z == b:
                continue
            x = i // 3
            old_mask, new_mask = peak(a, z) >= VISIBILITY, peak(b, z) >= VISIBILITY
            visible_change = peak(a, b)
            if visible_change:
                changed += 1
                raw_box.add(x, y)
                biggest = max(biggest, visible_change)
            if visible_change >= OTHER_CHANGE and not (old_mask or new_mask):
                unattributed += 1
                outside_box.add(x, y)
            if old_mask:
                previous.add(x, y, a)
            if new_mask:
                candidate.add(x, y, b)
            # Sample exposed/covered surfaces from the exact matching control,
            # not from a guessed color class or thresholded lip texture.
            if old_mask and new_mask:
                same.add(x, y, b)
            elif old_mask:
                exposed.add(x, y, z)
            elif new_mask:
                occluded.add(x, y, z)
    need(previous.count == same.count + exposed.count and candidate.count == same.count + occluded.count,
         "Görünürlük bölümleri örtüşüyor veya eksik.")
    return {"once_dil_etkisi": previous.json(), "sonra_dil_etkisi": candidate.json(),
            "iki_karede_de_dil_etkisi": same.json(), "aciga_cikan_yuzey": exposed.json(),
            "yeni_ortulen_yuzey": occluded.json(), "dil_gizliyken_rgb_ayni": True,
            "ham_rgb_farki": {"piksel": changed, "cerceve": raw_box.json(), "azami_kanal_farki": biggest},
            "dile_baglanamayan_fark": {"piksel": unattributed, "cerceve": outside_box.json()}}


def valid_sha(v):
    return type(v) is str and SHA.fullmatch(v) is not None


def load_manifest(folder: Path, approval: str):
    _, manifest = pinned_json(folder / MANIFEST, approval, MANIFEST)
    keys(manifest, {"surum", "profil", "karakter", "once_glb_sha256", "sonra_glb_sha256", "kare_izleri"},
         "Derin yakın plan listesinin alanları değişti.")
    need(type(manifest["surum"]) is int and manifest["surum"] == 1 and manifest["profil"] == PROFILE
         and manifest["karakter"] == ACTOR, "Yalnız bu Derin tanı profili kullanılabilir.")
    need(equal_hash(manifest["once_glb_sha256"], REFERENCE_GLB)
         and valid_sha(manifest["sonra_glb_sha256"]) and not equal_hash(manifest["sonra_glb_sha256"], REFERENCE_GLB),
         "Önceki model sabit Derin olmalı; sonraki model ayrı bir iz taşımalı.")
    izler = keys(manifest["kare_izleri"], {key(a, p) for a in ANGLES for p in POSES},
                "Her açı ve ağız pozu için dört kare izi gerekli.")
    for name in izler:
        row = keys(izler[name], STATES, "Her pozun dört açık/gizli kare izi olmalı.")
        need(all(valid_sha(value) for value in row.values()), "Kare izi geçerli SHA-256 değil.")
    need(any(izler[key(a, p)][STATES[0]] != izler[key(a, p)][STATES[1]]
             for a in ANGLES for p in POSES[1:]), "Dili gizleme kontrolü bir açık pozda gösterilmeli.")
    return manifest


def diagnose(folder: Path, approval: str):
    root = directory(folder)
    allowed = frozenset([MANIFEST, *(frame_leaf(a, p, s) for a in ANGLES for p in POSES for s in STATES)])
    need(entries(root) == allowed, "Seçilen klasörde yalnız sabit manifest ve 48 durağan kare olmalı.")
    manifest = load_manifest(root, approval)
    evidence = {}
    for angle in ANGLES:
        for pose in POSES:
            name = key(angle, pose)
            inputs = []
            for state in STATES:
                leaf = frame_leaf(angle, pose, state)
                stamp, _, raw = open_regular(root / leaf, MAX_IMAGE, True)
                need(equal_hash(manifest["kare_izleri"][name][state], stamp["sha256"]),
                     f"{leaf}: seçilmiş karenin izi değişti.")
                inputs.append(raw)
            measured = compare_four(inputs)
            evidence[name] = measured
    need(entries(root) == allowed, "Kare listesi okuma sırasında değişti.")
    informative = any(evidence[key(a, p)]["once_dil_etkisi"]["piksel"] > 0
                      and evidence[key(a, p)]["ham_rgb_farki"]["piksel"] > 0
                      for a in ANGLES for p in POSES[1:])
    need(informative, "Açık pozlarda görünür dil farkı yok; tanı üretilemez.")
    release_checks = {
        "notr_tam_eslesme": all(evidence[key(a, "neutral")]["ham_rgb_farki"]["piksel"] == 0 for a in ANGLES),
        "dil_disinda_rgb_farki_yok": all(row["dile_baglanamayan_fark"]["piksel"] == 0 for row in evidence.values()),
        "yeniden_goruntu_kontrolu_gerekli": True,
    }
    return {"surum": 1, "profil": PROFILE, "karakter": ACTOR, "kare_listesi_sha256": approval,
            "beyan_edilen_glb_izleri": [manifest["once_glb_sha256"], manifest["sonra_glb_sha256"]],
            "boyut": [W, H], "gorunurluk_kanal_esigi": VISIBILITY,
            "diger_kanal_esigi": OTHER_CHANGE, "parlaklik_esigi": HIGHLIGHT, "kareler": evidence,
            "inceleme_isaretleri": release_checks, "kamera_ve_model_dogrulanmadi": True,
            "gorsel_kalite_onayi": False, "yayin_yetkisi": False}


def main():
    parser = argparse.ArgumentParser(description="Derin’in sabit Godot karelerinde dil ile diğer yüzeyleri ayır.")
    parser.add_argument("--kareler", type=Path, required=True, help="Elle seçilmiş, yalnız bilinen kareleri içeren klasör.")
    parser.add_argument("--liste-izi", required=True, help="İncelenen kare listesinin SHA-256 izi.")
    options = parser.parse_args()
    try:
        # stdout only; never edit a clip, model, input folder, or review state.
        print(encode(diagnose(options.kareler, options.liste_izi)).decode("utf-8"))
    except (OSError, StoryExportError, ValueError) as error:
        print(f"Derin tanısı üretilemedi: {error}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
