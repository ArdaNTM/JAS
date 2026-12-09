"""Offline inspection for explicitly selected software timing receipts.

This cannot tell whether audio reached a speaker, whether the text was good,
or whether the samples used the same computer or model. No user identifiers,
audio, paths, or timings from failed/aborted runs are recorded or printed.
"""
from __future__ import annotations

import argparse
from decimal import Decimal, ROUND_HALF_UP
import json
import os
from pathlib import Path
import stat
from statistics import median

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
SKIPPED_ZERO = "ilk_dosyada_atlanan_kesin_sessizlik"
AUDIO_CLOCK = "ses_saatinde_planlanan_baslangica_kalan"
ACK = "ilk_istekten_sunucu_dogrulamasina"
TEXT_TO_REQUEST = "ilk_metinden_seslendirme_istegine"
RECOGNIZED_TO_ACCEPT = "taninan_metinden_istem_kabulune"
REQUIRED = (TAIL, TRANSCRIPT, FIRST_TEXT, REQUEST, EVENT, SCHEDULER, ELAPSED, ESTIMATE)
OPTIONAL = (WORKLET, QUEUE, PCM, LEAD_IN, AUDIO_CLOCK, SKIPPED_ZERO)
HEAD = {"bicim","birim","kapsam","cihaz_olcumu","son_sesli_blok_tahmini_aktarimi_iceriyor","asamalar","ayri_olcum"}

LABELS = {
    TAIL:"Sessizlik eşiği",
    WORKLET:"Son ses paketinin tarayıcıya aktarımı",
    TRANSCRIPT:"Son paketten tanınan metne",
    QUEUE:"Son paketin sıra beklemesi",
    PCM:"Son PCM isteğinden tanınan metne",
    RECOGNIZED_TO_ACCEPT:"Tanınan metinden istem kabulüne (hesaplanan)",
    FIRST_TEXT:"İstem kabulünden ilk yanıt metnine",
    TEXT_TO_REQUEST:"İlk metinden seslendirme isteğine (hesaplanan)",
    REQUEST:"İstem kabulünden ilk seslendirme isteğine",
    EVENT:"İlk istekten ilk ses paketine",
    SCHEDULER:"İlk ses paketinden tarayıcının oynatma kabulüne",
    ELAPSED:"Tanınan metinden oynatma kabulüne",
    ESTIMATE:"Son sesli bloktan oynatma kabulüne (tahmin)",
    LEAD_IN:"İlk ses dosyasındaki belirgin sinyalin konumu",
    AUDIO_CLOCK:"Ses saatinde planlanan başlangıca kalan",
    SKIPPED_ZERO:"İlk dosyanın başında yazılımla atlanan kesin dijital sessizlik",
}
ORDER = (TAIL,WORKLET,TRANSCRIPT,QUEUE,PCM,RECOGNIZED_TO_ACCEPT,FIRST_TEXT,TEXT_TO_REQUEST,REQUEST,
         EVENT,SCHEDULER,ELAPSED,ESTIMATE,LEAD_IN,AUDIO_CLOCK,SKIPPED_ZERO)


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
    # Partition only commensurate clocks; do not subtract the overlapping ACK.
    unassigned=steps[ELAPSED]-steps[REQUEST]-steps[EVENT]-steps[SCHEDULER]
    if (steps[TAIL] not in (500,700)
        or value["son_sesli_blok_tahmini_aktarimi_iceriyor"]!=(WORKLET in steps)
        or steps.get(WORKLET,0)>5000
        or (QUEUE in steps)!=(PCM in steps)
        or (QUEUE in steps and abs(steps[QUEUE]+steps[PCM]-steps[TRANSCRIPT])>ROUNDING)
        or steps.get(LEAD_IN,0)>8000 or (AUDIO_CLOCK in steps and not 0<steps[AUDIO_CLOCK]<=16)
        or (SKIPPED_ZERO in steps and (not 50<=steps[SKIPPED_ZERO]<=1_000 or LEAD_IN not in steps
            or steps[LEAD_IN]-steps[SKIPPED_ZERO]<39))
        or steps[FIRST_TEXT]>steps[REQUEST]
        or unassigned < -ROUNDING
        or abs(steps[TAIL]+steps.get(WORKLET,0)+steps[TRANSCRIPT]+steps[ELAPSED]-steps[ESTIMATE])>ROUNDING):
        raise ValueError("Aşamalar aynı akustik yanıtın toplamı veya sırasıyla uyuşmuyor.")
    steps[RECOGNIZED_TO_ACCEPT]=max(Decimal(0),unassigned)
    steps[TEXT_TO_REQUEST]=steps[REQUEST]-steps[FIRST_TEXT]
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
    if SKIPPED_ZERO in base["asamalar"] or (candidate is not None and SKIPPED_ZERO in candidate["asamalar"]):
        lines.append("Kesin dijital sessizlik atlama ayrı bir yazılım ölçümüdür; toplama eklenmedi.")
    lines.append("Gerçek hoparlör başlangıcı, mikrofon veya donanım gecikmesi ölçülmedi.")
    return "\n".join(lines)



MIN_REPEATS = 2
MAX_REPEATS = 20
P95_MIN_REPEATS = 20
ACK_LABEL = "Ayrı ve örtüşen sunucu doğrulaması"


def _basis(sample: dict) -> tuple[Decimal, bool]:
    steps = sample["asamalar"]
    return steps[TAIL], WORKLET in steps


def read_repeat_group(paths: list[Path], seen: set[tuple]) -> list[dict]:
    if not MIN_REPEATS <= len(paths) <= MAX_REPEATS:
        raise ValueError(f"Her tekrar grubuna {MIN_REPEATS}–{MAX_REPEATS} açıkça seçilmiş makbuz ver.")
    rows = []
    for path in paths:
        sample = read_explicit(path)
        # Compare mandatory anonymous measurements, not path or bytes.
        # Removing an optional diagnostic or reformatting the same receipt
        # must not inflate evidence or make it count in a second group.
        key = (tuple(sample["asamalar"][stage] for stage in REQUIRED), sample["ayri_olcum"][ACK])
        if key in seen:
            raise ValueError("Aynı ölçüm birden fazla kez seçildi; tekrarlar toplanmadı.")
        seen.add(key)
        rows.append(sample)
    if any(_basis(sample) != _basis(rows[0]) for sample in rows[1:]):
        raise ValueError("Tekrarların sessizlik eşiği ve aktarım dayanağı aynı olmalı.")
    return rows


def _repeat_stages(rows: list[dict]) -> dict[str, list[Decimal]]:
    result = {name: sorted(row["asamalar"][name] for row in rows if name in row["asamalar"]) for name in ORDER}
    result[ACK] = sorted(row["ayri_olcum"][ACK] for row in rows)
    return result


def repeat_report(groups: dict[str, list[dict]]) -> str:
    if not groups:
        raise ValueError("En az bir tekrar grubu seçilmeli.")
    rows = tuple(groups.values())
    if len(rows) == 2 and _basis(rows[0][0]) != _basis(rows[1][0]):
        raise ValueError("Soğuk ve sıcak grubun sessizlik eşiği veya aktarım dayanağı farklı; toplamlar karşılaştırılmadı.")

    stages = {group: _repeat_stages(samples) for group, samples in groups.items()}
    lines = [
        "Yerel akustik yazılım makbuzları · seçilen tekrarlar",
        "Soğuk/sıcak etiketlerini kullanıcı belirler; modelin veya cihazın durumu ölçülmedi.",
        "Aynı donanım, model ve deneme koşullarını kullan; makbuzlar bunları veya denemelerin bağımsızlığını kanıtlamaz.",
        "Aralık en düşük ve en yüksek gözlemdir. 20’den az aşama ölçümünde dağılımın üst ucu doğrulanmadı; P95 gösterilmez.",
    ]
    for group, samples in groups.items():
        total = len(samples)
        tail, worklet_observed = _basis(samples[0])
        basis_label = "ses paketi aktarımı dahil" if worklet_observed else "ses paketi aktarımı hariç"
        label = "Soğuk" if group == "soguk" else "Sıcak"
        lines.append(f"{label} etiketli grup: {total} makbuz; {tail} ms sessizlik, {basis_label}.")
        for stage, observed in stages[group].items():
            if not observed:
                continue
            count = len(observed)
            value = median(observed).quantize(Decimal(".001"), rounding=ROUND_HALF_UP)
            name = LABELS.get(stage, ACK_LABEL)
            row = (f"{name}: {count}/{total} ölçüm; ortanca {_ms(value)} ms; "
                   f"aralık {_ms(observed[0])}–{_ms(observed[-1])} ms")
            if count >= P95_MIN_REPEATS:
                rank = (95 * count + 99) // 100
                row += f"; gözlemsel P95 {_ms(observed[rank - 1])} ms"
            lines.append(row + ".")

    if "soguk" in groups and "sicak" in groups:
        lines.append("Sıcak eksi soğuk ortanca farkı, yalnız her iki grupta da tam ölçülen aşamalar:")
        for stage in ORDER + (ACK,):
            left, right = stages["soguk"][stage], stages["sicak"][stage]
            if len(left) == len(groups["soguk"]) and len(right) == len(groups["sicak"]):
                delta = (median(right) - median(left)).quantize(Decimal(".001"), rounding=ROUND_HALF_UP)
                lines.append(f"{LABELS.get(stage, ACK_LABEL)}: {_signed(delta)} ms.")
    lines.append("Eksik aşamalar sıfır sayılmadı. Sunucu doğrulaması ve dijital sessizlik atlama, toplamdan ayrı ölçümlerdir.")
    lines.append("Gerçek hoparlör başlangıcı, mikrofon veya donanım gecikmesi ölçülmedi.")
    return "\n".join(lines)

def main():
    parser=argparse.ArgumentParser(description="Seçilen yerel yazılım makbuzunu incele, iki tekil denemeyi karşılaştır veya tekrarları özetle.")
    parser.add_argument("--temel",type=Path)
    parser.add_argument("--aday",type=Path)
    parser.add_argument("--soguk",type=Path,nargs="+",help="Soğuk olarak işaretlediğin 2–20 yerel makbuz")
    parser.add_argument("--sicak",type=Path,nargs="+",help="Sıcak olarak işaretlediğin 2–20 yerel makbuz")
    args=parser.parse_args()
    try:
        if args.soguk or args.sicak:
            if args.temel or args.aday:
                raise ValueError("Tekil karşılaştırma ile tekrar grupları aynı çalıştırmada kullanılmaz.")
            seen: set[tuple] = set()
            choices = (("soguk", args.soguk), ("sicak", args.sicak))
            groups = {name: read_repeat_group(paths, seen) for name, paths in choices if paths}
            print(repeat_report(groups))
        elif args.temel:
            base=read_explicit(args.temel)
            candidate=read_explicit(args.aday) if args.aday else None
            print(report(base,candidate))
        else:
            raise ValueError("Bir temel makbuz veya açıkça seçilmiş bir tekrar grubu gerekli.")
    except (ValueError,TypeError,KeyError) as error:
        parser.exit(1,f"Yerel ölçüm doğrulanamadı: {error}\n")


if __name__=="__main__":
    main()
