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
        tool.FIRST_TEXT:35,tool.REQUEST:87,tool.EVENT:30,tool.SCHEDULER:10,tool.ELAPSED:speech,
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
