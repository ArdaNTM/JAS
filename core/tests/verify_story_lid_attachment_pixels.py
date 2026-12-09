"""Measure geometry effects in actual matched native renderer outputs."""
import argparse
import json
from pathlib import Path

from verify_story_lip_craft_renders import frame


def spatial_delta(reference, check, threshold, scope):
    w, h, before, _ = reference
    ww, hh, after, _ = check
    if (w, h) != (ww, hh):
        raise AssertionError("Eş kadrajlar aynı gerçek piksel boyutunda olmalı.")
    affected = local = 0
    peak = 0
    left, top, right, bottom = scope
    for j, (prior, current) in enumerate(zip(before, after, strict=True)):
        for i in range(w):
            p = 3*i
            difference = max(abs(prior[p+k]-current[p+k]) for k in (0,1,2))
            if difference < threshold:
                continue
            affected += 1
            peak = max(peak, difference)
            if left*w <= i <= right*w and top*h <= j <= bottom*h:
                local += 1
    return {"piksel": affected, "yerel": local, "tepe": peak}


def portrait_region(folder, role, engine):
    result = {}
    for pose in ("acik","ara","kapali"):
        old = frame(folder/f"{role}-{pose}-old.png")
        new = frame(folder/f"{role}-{pose}-new.png")
        if old[3] == new[3]:
            raise AssertionError("Düzeltilmiş fiziksel kapak görüntüyü hiç değiştirmedi.")
        scope = (.23,.41,.76,.66) if engine == "Godot" else (.07,.32,.92,.69)
        delta = spatial_delta(old,new,12,scope)
        minimum = 800 if engine == "Godot" else 115
        coverage = .999 if engine == "Godot" else .85
        if not (minimum < delta["piksel"] < .018*old[0]*old[1] and delta["yerel"] >= coverage*delta["piksel"]):
            raise AssertionError(f"{engine}/{role}/{pose}: göz dışı fark veya gerçek hareket eksik: {delta}.")
        if engine == "Godot":
            h = old[1]
            for j in (*range(int(h*.39)),*range(int(h*.69),h)):
                if old[2][j] != new[2][j]:
                    raise AssertionError("Fiziksel kapak, gerçek sahne zemini/saç/ağız rengine dokundu.")
        result[pose] = {**delta,"once_sha256":old[3],"sonra_sha256":new[3]}
    return result


def detail_views(folder, role):
    left = frame(folder/f"{role}-sol-new.png")
    right = frame(folder/f"{role}-sag-new.png")
    upper = frame(folder/f"{role}-ust-nötr-new.png")
    lower = frame(folder/f"{role}-alt-nötr-new.png")
    cameras = spatial_delta(left,right,18,(0.,0.,1.,1.))
    surface = spatial_delta(upper,lower,18,(.03,.04,.97,.96))
    if cameras["piksel"] < left[0]*left[1]*.08 or left[3] == right[3]:
        raise AssertionError("İki tek-göz kamera görünümü aynı kaldı.")
    if not (900 < surface["piksel"] < upper[0]*upper[1]*.44 and
            surface["yerel"] >= .95*surface["piksel"]):
        raise AssertionError(f"Aynı kadrajda gerçek üst/alt materyal karşılaştırması farklı değil: {surface}.")
    return {"mercekler":cameras,"iki_yuzey":surface,"sol_sha256":left[3],"sag_sha256":right[3],
            "ust_sha256":upper[3],"alt_sha256":lower[3]}


def validate(blender, godot):
    result = {}
    for engine,folder in (("Blender",blender),("Godot",godot)):
        result[engine] = {}
        for role in ("kisi-11","kisi-25"):
            entry = portrait_region(folder,role,engine)
            if engine == "Godot":
                entry["inceleme"] = detail_views(folder,role)
            result[engine][role] = entry
    return result


if __name__=="__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--blender",type=Path,required=True)
    cli.add_argument("--godot",type=Path,required=True)
    args = cli.parse_args()
    print("AURA_LID_ATTACHMENT_PIXELS_OK: "+json.dumps(validate(args.blender,args.godot),ensure_ascii=False))
