"""Offline inspection for explicitly selected software timing receipts.

This cannot tell whether audio reached a speaker, whether the text was good,
or whether the samples used the same computer or model. No user identifiers,
audio, paths, or timings from failed/aborted runs are recorded or printed.
"""
from __future__ import annotations

import argparse
from decimal import Decimal
import json
import os
from pathlib import Path
import stat

FORMAT = "aura.yerel-akustik-olcum.v1"
SCOPE = "Bu oturumdaki son tamamlanmış yerel akustik yanıt. Yalnızca yazılım aşamaları."
MAX_BYTES = 16_384
MAX_MS = Decimal(600_000)
ROUNDING = Decimal(".003")
WORKLET = "son_paketin_tarayıcıya_aktarımı"
QUEUE = "son_paketin_sira_beklemesi"
PCM = "son_pcm_isteginden_taninan_metne"
TAIL = "sessizlik_esigi"
TRANSCRIPT = "son_paketten_taninan_metne"
FIRST_TEXT = "istem_kabulunden_ilk_yanit_metnine"
REQUEST = "istem_kabulunden_ilk_seslendirme_istegine"
EVENT = "ilk_istekten_ilk_ses_paketine"
SCHEDULER = "ilk_ses_paketinden_oynatma_kabulune"
ELAPSED = "taninan_metinden_oynatma_kabulune"
ESTIMATE = "son_sesli_bloktan_oynatma_kabulune_tahmin"
LEAD_IN = "ilk_dosyada_belirgin_sinyalin_konumu"
AUDIO_CLOCK = "ses_saatinde_planlanan_baslangica_kalan"
ACK = "ilk_istekten_sunucu_dogrulamasina"
REQUIRED = (TAIL, TRANSCRIPT, FIRST_TEXT, REQUEST, EVENT, SCHEDULER, ELAPSED, ESTIMATE)
OPTIONAL = (WORKLET, QUEUE, PCM, LEAD_IN, AUDIO_CLOCK)
HEAD = {"bicim","birim","kapsam","cihaz_olcumu","son_sesli_blok_tahmini_aktarimi_iceriyor","asamalar","ayri_olcum"}

LABELS = {
    TAIL:"Sessizlik eşiği",
    WORKLET:"Son ses paketinin tarayıcıya aktarımı",
    TRANSCRIPT:"Son paketten tanınan metne",
    QUEUE:"Son paketin sıra beklemesi",
    PCM:"Son PCM isteğinden tanınan metne",
    FIRST_TEXT:"İstem kabulünden ilk yanıt metnine",
    REQUEST:"İstem kabulünden ilk seslendirme isteğine",
    EVENT:"İlk istekten ilk ses paketine",
    SCHEDULER:"İlk ses paketinden tarayıcının oynatma kabulüne",
    ELAPSED:"Tanınan metinden oynatma kabulüne",
    ESTIMATE:"Son sesli bloktan oynatma kabulüne (tahmin)",
    LEAD_IN:"İlk ses dosyasındaki belirgin sinyalin konumu",
    AUDIO_CLOCK:"Ses saatinde planlanan başlangıca kalan",
}
ORDER = (TAIL,WORKLET,TRANSCRIPT,QUEUE,PCM,FIRST_TEXT,REQUEST,EVENT,SCHEDULER,ELAPSED,ESTIMATE,LEAD_IN,AUDIO_CLOCK)


def fail_constant(_value):
    raise ValueError("Makbuzdaki süre sonlu olmalı.")


def unique_pairs(values):
    result=dict(values)
    if len(result)!=len(values):
        raise ValueError("Makbuz yinelenen alan taşıyor.")
    return result


def numeric(value):
    if (type(value) is not Decimal or not value.is_finite() or not 0<=value<=MAX_MS
        or max(0,-value.as_tuple().exponent)>3):
        raise ValueError("Süre, sınırlar içinde sonlu bir milisaniye sayısı olmalı.")
    return value


def receipt(raw: bytes) -> dict:
    if type(raw) is not bytes or not 1<=len(raw)<=MAX_BYTES:
        raise ValueError("Yerel ölçüm makbuzu boş veya boyut sınırını aşıyor.")
    try:
        value=json.loads(raw.decode("utf-8"),object_pairs_hook=unique_pairs,parse_constant=fail_constant,
                         parse_int=Decimal,parse_float=Decimal)
    except (UnicodeError,json.JSONDecodeError,RecursionError,ArithmeticError):
        raise ValueError("Yerel ölçüm makbuzu tek bir geçerli UTF-8 nesnesi olmalı.") from None
    if (type(value) is not dict or set(value)!=HEAD or value["bicim"]!=FORMAT
        or value["birim"]!="ms" or value["kapsam"]!=SCOPE or value["cihaz_olcumu"] is not False
        or type(value["son_sesli_blok_tahmini_aktarimi_iceriyor"]) is not bool):
        raise ValueError("Yalnız tamamlanmış yerel yazılım ölçümünün bilinen makbuz biçimi desteklenir.")
    steps=value["asamalar"]
    separate=value["ayri_olcum"]
    if (type(steps) is not dict or not set(REQUIRED)<=set(steps)<=set(REQUIRED)|set(OPTIONAL)
        or type(separate) is not dict or set(separate)!={ACK}):
        raise ValueError("Ölçüm aşamaları eksik veya makbuzda bilinmeyen alan var.")
    steps={name:numeric(time) for name,time in steps.items()}
    ack=numeric(separate[ACK])
    if (steps[TAIL] not in (500,700)
        or value["son_sesli_blok_tahmini_aktarimi_iceriyor"]!=(WORKLET in steps)
        or steps.get(WORKLET,0)>5000
        or (QUEUE in steps)!=(PCM in steps)
        or (QUEUE in steps and abs(steps[QUEUE]+steps[PCM]-steps[TRANSCRIPT])>ROUNDING)
        or steps.get(LEAD_IN,0)>8000 or (AUDIO_CLOCK in steps and not 0<steps[AUDIO_CLOCK]<=16)
        or steps[FIRST_TEXT]>steps[REQUEST]
        or steps[EVENT]+steps[SCHEDULER]-steps[ELAPSED]>ROUNDING
        or abs(steps[TAIL]+steps.get(WORKLET,0)+steps[TRANSCRIPT]+steps[ELAPSED]-steps[ESTIMATE])>ROUNDING):
        raise ValueError("Aşamalar aynı akustik yanıtın toplamı veya sırasıyla uyuşmuyor.")
    return {"asamalar":steps,"ayri_olcum":{ACK:ack}}


def read_explicit(path:Path)->dict:
    try:
        before=path.lstat()
        if not stat.S_ISREG(before.st_mode) or not 1<=before.st_size<=MAX_BYTES:
            raise ValueError("Yalnız seçilen normal yerel makbuz dosyası okunabilir.")
        flags=os.O_RDONLY|getattr(os,"O_BINARY",0)|getattr(os,"O_NOFOLLOW",0)|getattr(os,"O_NONBLOCK",0)
        with os.fdopen(os.open(path,flags),"rb") as stream:
            observed=os.fstat(stream.fileno())
            if not stat.S_ISREG(observed.st_mode) or not os.path.samestat(before,observed):
                raise ValueError("Seçilen makbuz okunurken değişti.")
            raw=stream.read(MAX_BYTES+1)
        if len(raw)!=before.st_size:
            raise ValueError("Seçilen makbuz okunurken değişti.")
    except OSError:
        raise ValueError("Seçilen yerel makbuz okunamadı.") from None
    return receipt(raw)


def comparisons(base:dict,candidate:dict)->list[tuple[str,Decimal,Decimal,Decimal]]:
    left=base["asamalar"]
    right=candidate["asamalar"]
    if left[TAIL]!=right[TAIL] or (WORKLET in left)!=(WORKLET in right):
        raise ValueError("Sessizlik eşiği veya aktarım dayanağı farklı; toplamlar karşılaştırılmadı. Her makbuzu ayrı incele.")
    return [(name,left[name],right[name],right[name]-left[name])
            for name in ORDER if name in left and name in right]


def _ms(value:Decimal)->str:
    return f"{value:f}".replace(".",",")


def _signed(value:Decimal)->str:
    return ("+" if value>0 else "−" if value<0 else "")+_ms(abs(value))


def report(base:dict,candidate:dict|None)->str:
    lines=["Yerel akustik yazılım makbuzu"]
    if candidate is None:
        for name in ORDER:
            if name in base["asamalar"]:
                lines.append(f"{LABELS[name]}: {_ms(base['asamalar'][name])} ms")
        lines.append(f"Ayrı ve örtüşen sunucu doğrulaması: {_ms(base['ayri_olcum'][ACK])} ms")
    else:
        lines.append("Temel → aday (fark = aday eksi temel); yalnızca iki tekil deneme:")
        for name,left,right,change in comparisons(base,candidate):
            lines.append(f"{LABELS[name]}: {_ms(left)} → {_ms(right)} ms ({_signed(change)} ms)")
        left=base["ayri_olcum"][ACK]
        right=candidate["ayri_olcum"][ACK]
        lines.append(f"Ayrı ve örtüşen sunucu doğrulaması: {_ms(left)} → {_ms(right)} ms; toplama eklenmedi.")
        if set(base["asamalar"])!=set(candidate["asamalar"]):
            lines.append("Yalnız bir makbuzda bulunan isteğe bağlı aşamalar karşılaştırılmadı.")
        lines.append("Karşılaştırmadan önce donanım, model ve deneme koşullarını aynı tut.")
    lines.append("Gerçek hoparlör başlangıcı, mikrofon veya donanım gecikmesi ölçülmedi.")
    return "\n".join(lines)


def main():
    parser=argparse.ArgumentParser(description="Seçilen yerel yazılım makbuzunu incele veya iki tekil denemeyi karşılaştır.")
    parser.add_argument("--temel",type=Path,required=True)
    parser.add_argument("--aday",type=Path)
    args=parser.parse_args()
    try:
        base=read_explicit(args.temel)
        candidate=read_explicit(args.aday) if args.aday else None
        print(report(base,candidate))
    except (ValueError,TypeError,KeyError) as error:
        parser.exit(1,f"Yerel ölçüm doğrulanamadı: {error}\n")


if __name__=="__main__":
    main()
