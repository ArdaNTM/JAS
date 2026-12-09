"""Run the actual read-only CLI with an explicitly chosen native two-angle pack.

This is optional integration evidence; there is no download, application launch,
network, new approval, production or sandbox dependency in the script.
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_actor_recipe_preflight as prior
import story_actor_recipe_review_handoff as handoff


def sha(file: Path):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def run_new(root, source, pack, angle, expected_primary, expected_pair):
    core = Path(handoff.__file__).resolve()
    story = pack / "oyku.json"
    front, quarter = pack / "karakter.png", pack / handoff.ANGLE_PNG
    browser = pack / handoff.BROWSER_LEAF
    for p in (story, front, quarter, browser, angle):
        handoff.protected_input(p, (source, root))
    assert sha(browser) == expected_primary and sha(angle) == expected_pair
    files = [story, front, quarter, browser, angle]
    output = root / "ayrik"
    output.mkdir()
    for leaf, limit in prior.OUTPUTS.items():
        src = pack / leaf
        current, _, _ = prior.open_regular(src, limit)
        shutil.copyfile(src, output / leaf)
        assert sha(output / leaf) == current["sha256"]
        files.append(src)
    files.extend(source / folder / i for folder, pins in prior.PINS.items() for i in pins)
    frozen = {p: sha(p) for p in files}
    common = ["--oyku", str(story), "--karakter", prior.ACTOR, "--kaynak", str(source), "--teslim", str(output),
              "--goruntu", str(front), "--goruntu-onayi", frozen[front],
              "--inceleme", str(browser), "--inceleme-onayi", expected_primary]
    optional = ["--aci-belgesi", str(angle), "--aci-onayi", expected_pair, "--uc-ceyrek", str(quarter),
                "--uc-ceyrek-onayi", frozen[quarter]]

    def cli(mode, options, *extra, code=0):
        result = subprocess.run([sys.executable, "-E", "-s", "-B", str(core), mode, *options, *extra],
                                cwd=root, capture_output=True, timeout=55, check=False)
        assert result.returncode == code, (result.returncode, result.stderr.decode("utf-8", "replace"))
        return result

    full = cli("goster", common + optional).stdout
    doc = json.loads(full)
    assert full == prior.encode(doc)
    assert doc["kaynak_durumu"] == "sabit-izler-eslesti" and doc["eksik_arsivler"] == []
    assert all(v["durum"] == "iz-eslesti" for group in doc["kaynaklar"].values() for v in group.values())
    assert doc["uretim_yetkisi"] is False and doc["oyku_sha256"] == frozen[story]
    assert doc["inceleme_sha256"] == expected_primary
    assert doc["ikinci_aci"]["belge_sha256"] == expected_pair
    assert doc["ikinci_aci"]["uc_ceyrek"] == json.loads(angle.read_bytes())["uc_ceyrek"]
    assert doc["dosyalar"] == json.loads(browser.read_bytes())["dosyalar"]
    assert prior.digest(front.read_bytes()) != prior.digest(quarter.read_bytes())
    assert not any(str(p).encode() in full for p in (root, source, pack))
    ticket = root / handoff.HANDOFF_LEAF
    ticket.write_bytes(full)
    approval = sha(ticket)
    params = ["--belge", str(ticket), "--onay", approval]
    assert "üretim yetkisi" in cli("dogrula", common + optional, *params).stdout.decode("utf-8")
    assert "yeniden incele" in cli("dogrula", common, *params, code=1).stderr.decode("utf-8")
    assert "her ikisinin ayrı izini" in cli("goster", common + optional[:2], code=1).stderr.decode("utf-8")
    swapped = optional[:-1] + [frozen[front]]
    assert "ayrı izleri" in cli("goster", common + swapped, code=1).stderr.decode("utf-8")
    assert {p: sha(p) for p in files} == frozen
    assert set(p.name for p in root.iterdir()) == {handoff.HANDOFF_LEAF, "ayrik"}
    print("AURA_DERIN_TWO_ANGLE_HANDOFF_OK:", expected_primary, expected_pair, approval,
          "5 exact files+3 archives / review only / stable sources")


def main():
    flags = argparse.ArgumentParser(description=__doc__)
    flags.add_argument("--kaynak", type=Path, required=True)
    flags.add_argument("--paket", type=Path, required=True)
    flags.add_argument("--aci-belgesi", type=Path, required=True)
    flags.add_argument("--teslim-onayi", required=True)
    flags.add_argument("--aci-onayi", required=True)
    a = flags.parse_args()
    with tempfile.TemporaryDirectory(prefix="aura-yerel-portre-devri-") as temp:
        run_new(Path(temp), prior.directory(a.kaynak), prior.directory(a.paket), a.aci_belgesi.absolute(),
                a.teslim_onayi, a.aci_onayi)


if __name__ == "__main__":
    main()
