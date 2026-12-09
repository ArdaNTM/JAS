"""Finite rounded stage provenance and a private offline comparison entrypoint."""
from __future__ import annotations

from decimal import Decimal
import json
from pathlib import Path
import subprocess
import sys

import pytest

SCRIPT = Path(__file__).resolve().parents[1]/"scripts"/"compare_local_acoustic_receipts.py"
sys.path.insert(0,str(SCRIPT.parent))
import compare_local_acoustic_receipts as tool


def sample(*, speech=140, tail=500, worklet=5, lead_in=100.227, ack=410):
    steps={
        tool.TAIL:tail,tool.TRANSCRIPT:20,tool.QUEUE:3,tool.PCM:17,
        tool.FIRST_TEXT:min(35,speech-61),tool.REQUEST:min(87,speech-53),tool.EVENT:30,tool.SCHEDULER:10,tool.ELAPSED:speech,
        tool.ESTIMATE:20+speech+tail+(worklet or 0),tool.AUDIO_CLOCK:9,
    }
    if worklet is not None:
        steps[tool.WORKLET]=worklet
    if lead_in is not None:
        steps[tool.LEAD_IN]=lead_in
    return {"bicim":tool.FORMAT,"birim":"ms","kapsam":tool.SCOPE,"cihaz_olcumu":False,
            "son_sesli_blok_tahmini_aktarimi_iceriyor":worklet is not None,
            "asamalar":steps,"ayri_olcum":{tool.ACK:ack}}


def raw(value):
    return json.dumps(value,ensure_ascii=False).encode()


def test_overlap_ack_is_never_added_and_known_comparison_deltas_are_reported():
    base=tool.receipt(raw(sample()))
    faster=tool.receipt(raw(sample(speech=100,lead_in=0,ack=460)))
    assert dict((name,delta) for name,_,_,delta in tool.comparisons(base,faster))[tool.ESTIMATE]==-40
    printed=tool.report(base,faster)
    assert "665 → 625 ms (−40 ms)" in printed
    assert "100,227 → 0 ms (−100,227 ms)" in printed
    assert "410 → 460 ms; toplama eklenmedi." in printed
    assert "Gerçek hoparlör başlangıcı" in printed


def test_absent_optional_is_not_zero_or_a_performance_win():
    base=tool.receipt(raw(sample(lead_in=None)))
    candidate=tool.receipt(raw(sample(lead_in=100)))
    assert tool.LEAD_IN not in {key for key,*_ in tool.comparisons(base,candidate)}
    assert "isteğe bağlı aşamalar karşılaştırılmadı" in tool.report(base,candidate)
    assert "İlk ses dosyasındaki belirgin sinyalin konumu" not in tool.report(base,candidate)


@pytest.mark.parametrize("right",[sample(tail=700),sample(worklet=None)])
def test_comparison_refuses_a_different_end_of_speech_basis(right):
    with pytest.raises(ValueError,match="aktarım dayanağı farklı"):
        tool.comparisons(tool.receipt(raw(sample())),tool.receipt(raw(right)))
    assert "Gerçek hoparlör başlangıcı" in tool.report(tool.receipt(raw(right)),None)


@pytest.mark.parametrize("change",[
    lambda doc:doc.update(raw_text="do not echo private text"),
    lambda doc:doc.update(cihaz_olcumu=True),
    lambda doc:doc.update(kapsam="unknown schema"),
    lambda doc:doc["asamalar"].update({tool.ELAPSED:-1}),
    lambda doc:doc["asamalar"].update({tool.SCHEDULER:1e90}),
    lambda doc:doc["asamalar"].update({tool.ESTIMATE:665.0005}),
    lambda doc:doc["asamalar"].update({tool.REQUEST:True}),
    lambda doc:doc["asamalar"].update({tool.AUDIO_CLOCK:0}),
    lambda doc:doc["asamalar"].update({tool.ELAPSED:50,tool.ESTIMATE:665}),
    lambda doc:doc["asamalar"].update({tool.PCM:80}),
    lambda doc:doc["asamalar"].update({tool.EVENT:800}),
    lambda doc:doc["asamalar"].update({tool.REQUEST:101}),
    lambda doc:doc["asamalar"].update({tool.RECOGNIZED_TO_ACCEPT:13}),
    lambda doc:doc["asamalar"].update({tool.FIRST_TEXT:800}),
    lambda doc:doc["asamalar"].pop(tool.PCM),
    lambda doc:doc.update(son_sesli_blok_tahmini_aktarimi_iceriyor=False),
    lambda doc:doc["ayri_olcum"].update(other=0),
])
def test_unqualified_inconsistent_unknown_or_private_fields_are_not_used(change):
    altered=sample()
    change(altered)
    with pytest.raises(ValueError) as caught:
        tool.receipt(raw(altered))
    assert "private text" not in str(caught.value)


def test_decimal_rounding_tolerates_three_decimal_partition_not_large_mismatch():
    value=sample()
    value["asamalar"].update({tool.ESTIMATE:665.002})
    assert tool.receipt(raw(value))["asamalar"][tool.ESTIMATE]==Decimal("665.002")
    value["asamalar"][tool.ESTIMATE]=665.01
    with pytest.raises(ValueError,match="toplamı"):
        tool.receipt(raw(value))


@pytest.mark.parametrize("data",[
    b'{"a":1,"a":2}',
    b'{"asamalar":{"value":NaN}}',
    b'[true]',
    b'{}',
    b'\x80',
    b' '*(tool.MAX_BYTES+1),
])
def test_bad_untrusted_receipts_are_rejected(data):
    with pytest.raises(ValueError):
        tool.receipt(data)


def test_cli_uses_only_two_explicit_files_and_no_absolute_paths_or_data_in_errors(tmp_path):
    base=tmp_path/"private-session"
    alternative=tmp_path/"another-measurement"
    base.write_bytes(raw(sample()))
    alternative.write_bytes(raw(sample(lead_in=0)))
    command=[sys.executable,"-B",str(SCRIPT),"--temel",str(base),"--aday",str(alternative)]
    compared=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=10)
    assert compared.returncode==0
    assert "100,227 → 0 ms" in compared.stdout
    assert str(tmp_path) not in compared.stdout+compared.stderr
    alternative.unlink()
    alternative.symlink_to(base)
    refused=subprocess.run(command,capture_output=True,encoding="utf-8",timeout=10)
    assert refused.returncode==1 and not refused.stdout
    assert "normal yerel" in refused.stderr
    assert str(tmp_path) not in refused.stderr


def test_exact_digital_zero_skip_is_optional_and_never_part_of_software_or_audible_total():
    baseline = sample(lead_in=180)
    candidate = sample(lead_in=180)
    candidate["asamalar"][tool.SKIPPED_ZERO] = 100
    older = tool.receipt(raw(baseline))
    newer = tool.receipt(raw(candidate))
    assert tool.SKIPPED_ZERO not in {key for key, *_ in tool.comparisons(older, newer)}
    isolated = tool.report(newer, None)
    assert "İlk dosyanın başında yazılımla atlanan kesin dijital sessizlik: 100 ms" in isolated
    assert "Son sesli bloktan oynatma kabulüne (tahmin): 665 ms" in isolated
    assert "yazılım ölçümüdür; toplama eklenmedi." in tool.report(older, newer)
    assert "Gerçek hoparlör başlangıcı" in isolated

    baseline["asamalar"][tool.SKIPPED_ZERO] = 80
    compared = tool.report(tool.receipt(raw(baseline)), newer)
    assert "80 → 100 ms (+20 ms)" in compared
    assert "665 → 665 ms (0 ms)" in compared

    for oversized, onset in [(0, 180), (49, 180), (1_001, 2_000), (150, 180), (50, None)]:
        invalid = sample(lead_in=onset)
        invalid["asamalar"][tool.SKIPPED_ZERO] = oversized
        with pytest.raises(ValueError):
            tool.receipt(raw(invalid))


def _repeat_cli(*args):
    return subprocess.run([sys.executable, "-B", str(SCRIPT), *map(str, args)],
                          capture_output=True, encoding="utf-8", timeout=10)


def test_repeat_cli_labels_chosen_trials_does_not_count_missing_stages_and_omits_small_p95(tmp_path):
    cold = []
    warm = []
    for group, values, target in [("private-cold", (110, 150, 200), cold), ("private-warm", (80, 90, 100), warm)]:
        for i, duration in enumerate(values):
            file = tmp_path / f"{group}-{i}.json"
            # One optional observation is missing; aggregate must not read
            # this as zero, nor compare group medians on unequal coverage.
            value = sample(speech=duration, lead_in=None if group == "private-cold" and i == 1 else 120 + i)
            file.write_bytes(raw(value))
            target.append(file)
    result = _repeat_cli("--soguk", *cold, "--sicak", *warm)
    assert result.returncode == 0
    assert "Soğuk etiketli grup: 3 makbuz" in result.stdout
    assert "Sıcak etiketli grup: 3 makbuz" in result.stdout
    assert "etiketlerini kullanıcı belirler" in result.stdout
    assert "İlk ses dosyasındaki belirgin sinyalin konumu: 2/3 ölçüm; ortanca 121,000 ms; aralık 120–122 ms" in result.stdout
    assert "Son sesli bloktan oynatma kabulüne (tahmin): 3/3 ölçüm; ortanca 675,000 ms; aralık 635–725 ms" in result.stdout
    assert "Son sesli bloktan oynatma kabulüne (tahmin): −60,000 ms." in result.stdout
    comparison = result.stdout.split("Sıcak eksi soğuk ortanca farkı", 1)[1]
    assert "İlk ses dosyasındaki belirgin sinyalin konumu" not in comparison
    assert "dağılımın üst ucu doğrulanmadı" in result.stdout
    assert "gözlemsel P95" not in result.stdout
    assert "Gerçek hoparlör başlangıcı" in result.stdout
    assert str(tmp_path) not in result.stdout + result.stderr and "private-" not in result.stdout


def test_repeat_cli_requires_a_compatible_basis_and_unique_anonymous_measurements(tmp_path):
    def store(name, document, indent=None):
        path = tmp_path / name
        path.write_text(json.dumps(document, indent=indent), encoding="utf-8")
        return path

    a, copied = store("sensitive-a", sample()), store("different-name", sample(), 2)
    optional_removed = store("other-format", sample(lead_in=None), 3)
    warmer = store("sensitive-c", sample(speech=160))
    other_basis = store("sensitive-d", sample(tail=700, speech=175))
    other_basis_2 = store("sensitive-e", sample(tail=700, speech=190))
    for label, args in [
        ("birden fazla kez", ("--soguk", a, copied)),
        ("birden fazla kez", ("--soguk", a, optional_removed)),
        ("birden fazla kez", ("--soguk", a, warmer, "--sicak", copied, other_basis)),
        ("aktarım dayanağı", ("--sicak", a, other_basis)),
        ("toplamlar karşılaştırılmadı", ("--soguk", a, warmer, "--sicak", other_basis, other_basis_2)),
        ("2–20", ("--soguk", a)),
        ("2–20", ("--soguk", *[a] * 21)),
        ("aynı çalıştırmada kullanılmaz", ("--temel", a, "--sicak", a, warmer)),
    ]:
        refused = _repeat_cli(*args)
        assert refused.returncode == 1 and not refused.stdout
        assert label in refused.stderr
        assert str(tmp_path) not in refused.stderr and "sensitive-" not in refused.stderr


def test_p95_is_nearest_rank_for_twenty_actual_observations_and_absent_for_sparse_optional_stages():
    samples = [tool.receipt(raw(sample(speech=100 + i, lead_in=None if i == 0 else 120 + i))) for i in range(20)]
    report = tool.repeat_report({"soguk": samples})
    assert "Tanınan metinden oynatma kabulüne: 20/20 ölçüm; ortanca 109,500 ms; aralık 100–119 ms; gözlemsel P95 118 ms." in report
    optional_row = next(line for line in report.splitlines() if line.startswith("İlk ses dosyasındaki belirgin sinyalin konumu:"))
    assert "19/20 ölçüm" in optional_row
    assert "gözlemsel P95" not in optional_row


def test_exact_disjoint_attribution_keeps_original_schema_and_rounding_only():
    original = sample()
    raw_steps = original["asamalar"]
    assert tool.RECOGNIZED_TO_ACCEPT not in raw_steps and tool.TEXT_TO_REQUEST not in raw_steps
    observed = tool.receipt(raw(original))
    steps = observed["asamalar"]
    assert steps[tool.RECOGNIZED_TO_ACCEPT] == 13
    assert steps[tool.TEXT_TO_REQUEST] == 52
    assert steps[tool.ELAPSED] == sum(steps[key] for key in (
        tool.RECOGNIZED_TO_ACCEPT, tool.FIRST_TEXT, tool.TEXT_TO_REQUEST, tool.EVENT, tool.SCHEDULER,
    ))
    assert "Tanınan metinden istem kabulüne (hesaplanan): 13 ms" in tool.report(observed, None)
    assert "İlk metinden seslendirme isteğine (hesaplanan): 52 ms" in tool.report(observed, None)
    assert "hesaplanan" in tool.repeat_report({"soguk": [observed, tool.receipt(raw(sample(speech=155)))]})
    raw_steps[tool.REQUEST] = 100.003
    assert tool.receipt(raw(original))["asamalar"][tool.RECOGNIZED_TO_ACCEPT] == 0
    raw_steps[tool.REQUEST] = 100.004
    with pytest.raises(ValueError, match="toplamı"):
        tool.receipt(raw(original))
