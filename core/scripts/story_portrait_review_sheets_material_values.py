"""Small bounded contract for constant portrait PBR factors and rendered swatch evidence."""
from __future__ import annotations

import math

import story_portrait_review_sheets as single
from story_portrait_review_sheets_png import read_rgb, write_rgb

PROFILE = "ortak-kadraj-portre-malzeme-1"
WIDTH = HEIGHT = 128
FACTOR_Q = 1_000_000
THRESHOLD = 3
INNER_LEFT, INNER_RIGHT = 32, 96
INNER_PIXELS = (INNER_RIGHT - INNER_LEFT) ** 2
MAX_IMAGE = 96_000
ROLE_LABELS = {
    "face": "Yüz teni",
    "hair": "Ana saç yüzeyi",
    "brow": "Kaş",
    "lid": "Göz kapağı",
    "iris": "İris pigmenti",
    "lip-upper": "Üst dudak",
    "lip-lower": "Alt dudak",
    "concha": "Kulak içi",
}
FACTORS = ("renk_q", "puruz_q", "metalik_q")
SIDES = ("once", "sonra")


def factor(value):
    single.check(type(value) in (int, float) and 0 <= value <= 1 and math.isfinite(value),
                 "Yerel PBR değeri beklenen 0–1 aralığında değil.")
    return round(value * FACTOR_Q)


def parameters(rgb, roughness, metallic):
    single.check(isinstance(rgb, (list, tuple)) and len(rgb) == 4 and type(rgb[3]) in (int, float) and rgb[3] == 1,
                 "Yalnız opak ve sabit renkli portre malzemeleri karşılaştırılabilir.")
    return dict(zip(FACTORS, ([factor(v) for v in rgb[:3]], factor(roughness), factor(metallic)), strict=True))


def source_material(document):
    single.check(type(document) is dict and set(document) <=
                 {"name", "extras", "doubleSided", "alphaMode", "pbrMetallicRoughness"},
                 "Portre malzemesi doku, ışıma veya desteklenmeyen PBR kanalı içeriyor.")
    single.check(document.get("alphaMode", "OPAQUE") == "OPAQUE",
                 "Saydam malzemeler sabit portre numunesine giremez.")
    pbr = document.get("pbrMetallicRoughness", {})
    single.check(type(pbr) is dict and set(pbr) <= {"baseColorFactor", "roughnessFactor", "metallicFactor"},
                 "Sabit portre numunesinde doku ya da farklı PBR kanalı olamaz.")
    return parameters(pbr.get("baseColorFactor", [1] * 4), pbr.get("roughnessFactor", 1),
                      pbr.get("metallicFactor", 1))


def portable_values(raw: bytes):
    """Read only explicitly named bound portrait surfaces; ignore material-name coincidence."""
    model = single.glb_contents(raw)
    meshes, materials = model["meshes"], model["materials"]
    selected = {role: set() for role in ROLE_LABELS}
    for node in model["nodes"]:
        role = node.get("extras", {}).get("aura_portrait_part")
        if not isinstance(role, str) or role not in selected:
            continue
        mesh = node.get("mesh")
        single.check(type(node.get("skin")) is int and node["skin"] == 0 and
                     type(mesh) is int and 0 <= mesh < len(meshes),
                     "Portre malzeme alanı onaylı karakter iskeletine bağlı değil.")
        single.check(type(meshes[mesh]) is dict, "Portre malzeme alanının ağı geçersiz.")
        primitives = meshes[mesh].get("primitives", [])
        single.check(type(primitives) is list and 0 < len(primitives) <= 16,
                     "Portre malzeme alanının ağ bölümü doğrulanamadı.")
        for primitive in primitives:
            single.check(type(primitive) is dict, "Portre malzeme ağı bölümü geçersiz.")
            index = primitive.get("material")
            single.check(type(index) is int and 0 <= index < len(materials),
                         "Portre malzeme alanı yerel açık bir malzemeye bağlı değil.")
            attrs = primitive.get("attributes", {})
            single.check(type(attrs) is dict and not any(k.startswith("COLOR_") for k in attrs),
                         "Tepe rengiyle birleştirilen malzeme sabit numunede temsil edilmez.")
            selected[role].add(index)
    single.check(all(len(indices) == 1 for indices in selected.values()),
                 "Her portre alanı tek ve açık bir sabit malzeme gerektirir.")
    return {role: source_material(materials[next(iter(ids))]) for role, ids in selected.items()}


def same_parameters(expected, imported):
    """Blender stores imported factors in float32; only import rounding is tolerated."""
    if type(imported) is not dict or set(expected) != set(imported):
        return False
    return (type(imported["renk_q"]) is list and len(imported["renk_q"]) == 3 and
            all(type(b) is int and abs(a - b) <= 1 for a, b in zip(expected["renk_q"], imported["renk_q"], strict=True))
            and all(type(imported[k]) is int and abs(expected[k] - imported[k]) <= 1 for k in FACTORS[1:]))


def changed_factors(first, last):
    return [k for k in FACTORS if first[k] != last[k]]


def filename(index: int, side: str):
    return f"{index:02}-{side}.png"


def raw_swatch(raw: bytes):
    """Retain the actual displayed 8-bit RGB but strip renderer-specific PNG metadata."""
    return write_rgb(read_rgb(raw, WIDTH, HEIGHT), WIDTH, HEIGHT)


def pixel_evidence(before: bytes, after: bytes):
    first, last = (read_rgb(image, WIDTH, HEIGHT) for image in (before, after))
    distances = []
    for row_first, row_last in zip(first[INNER_LEFT:INNER_RIGHT], last[INNER_LEFT:INNER_RIGHT], strict=True):
        for x in range(INNER_LEFT * 3, INNER_RIGHT * 3, 3):
            distances.append(max(abs(row_first[x + c] - row_last[x + c]) for c in range(3)))
    def average(values):
        return [round(sum(values[y][x] for y in range(INNER_LEFT, INNER_RIGHT)
                          for x in range(INNER_LEFT * 3 + c, INNER_RIGHT * 3, 3)) / INNER_PIXELS)
                for c in range(3)]
    # Max RGB channel change is display code, not a perceptual or physical color distance.
    return {"ornek": INNER_PIXELS, "esik_ustu": sum(v >= THRESHOLD for v in distances),
            "tepe": max(distances), "ortalama_q": round(sum(distances) * 1000 / INNER_PIXELS),
            "once_rgb": average(first), "sonra_rgb": average(last)}


def validate_swatch(raw):
    rows = read_rgb(raw, WIDTH, HEIGHT)
    colors = {tuple(rows[y][x:x + 3]) for y in range(40, 88, 4) for x in range(120, 264, 12)}
    single.check(len(colors) >= 5 and rows[8][24:27] == rows[-9][-27:-24],
                 "Yerel malzeme numunesinde sabit arka plan ve aydınlatılan yüzey bulunmalı.")
