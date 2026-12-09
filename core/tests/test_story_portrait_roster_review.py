"""Multi-role review plans are not batch production or Gateway grants."""
from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_portrait_roster_plan as plan
import story_portrait_roster_status as ledger
from story_cast_project import encode, sha
from test_local_portrait_production_mcp import _setup, _approve, AuthorizationDecision, NATIVE

FIXTURE = Path(__file__).with_name("fixtures")
ROLES = [
    {"karakter": "jale", "cikti_adi": "jale-proje", "secenekler": ["iris", "kas"]},
    {"karakter": "ipek", "cikti_adi": "ipek-proje", "secenekler": ["bakis"]},
    {"karakter": "duru", "cikti_adi": "duru-proje", "secenekler": []},
]


def sources(selected=ROLES):
    story = (FIXTURE / "son-seferin-isigi.json").read_bytes()
    authored = json.loads((FIXTURE / "son-seferin-portreleri.json").read_bytes())
    authored["surum"] = 2
    for row in authored["portreler"]:
        row.update(sac_dokusu="dalgali", sac_ayrimi="sol", sac_hacmi=105)
    portrait = encode(authored)
    request = {"surum": 1, "oyku_sha256": sha(story), "portreler_sha256": sha(portrait), "isler": selected}
    return story, portrait, request


def draft(selected=ROLES):
    story, portraits, selected = sources(selected)
    request = encode(selected)
    return plan.compile_draft(story, portraits, request, sha(request))


def invoke(*args, success=True):
    script = Path(plan.__file__).with_name("story_portrait_roster_review.py")
    executed = subprocess.run([sys.executable, script, *args], capture_output=True, timeout=30)
    assert (not executed.returncode) is success, (executed.stderr + executed.stdout).decode(errors="replace")
    return executed.stdout.decode()


def intake(d, rows=()):
    return encode({"surum": 1, "taslak_sha256": d.approved(), "teslimler": list(rows)})


def output_fixture(label, d, root):
    root.mkdir(exist_ok=True, mode=0o700)
    selection = d.selection(label)
    folder = root / selection.job
    folder.mkdir()
    preview = plan.native._preview_source(selection)
    src = json.loads(preview)
    actor, room = src["characters"][0], src["locations"][0]
    person, place = dict(actor), dict(room)
    person.update(local_portrait_plan={"sha256": selection.portrait_sha256,
                                       "plan": json.loads(selection.portrait)["portreler"][0]})
    for key in selection.options:
        field, value = plan.native._OPTION_PROFILES[key]
        person[field] = value
    for item, prefix in ((person, "karakter"), (place, "mekan")):
        files = {}
        for ext in ("blend", "glb"):
            name = f"{prefix}-{item['id']}.{ext}"
            binary = (f"owned isolated test package {name}").encode()
            (folder / name).write_bytes(binary)
            files[ext] = {"file": name, "bytes": len(binary), "sha256": sha(binary)}
        item["files"] = files
    manifest = {"characters": [person], "locations": [place], "brief_sha256": sha(preview), "external_upload": False}
    (folder / "manifest.json").write_bytes(encode(manifest))
    receipt = plan.native._receipt(folder, selection, sha(b"synthetic destination"), preview)
    (folder / plan.native._RECEIPT_NAME).write_bytes(json.dumps(receipt, sort_keys=True, separators=(",", ":")).encode())
    # This file is deliberately unreadable as an approval artifact and the
    # offline roster must not read it or describe it as an authorization.
    (folder / plan.native._RECEIPT_SEAL).write_bytes(b"not an authorization")
    return folder


def chosen(label, folder):
    return {"karakter": label, "makbuz_sha256": sha((folder / plan.native._RECEIPT_NAME).read_bytes())}


def test_only_selected_actor_files_and_shared_exact_story_visible(tmp_path):
    d = draft()
    output = tmp_path / "draft"
    pin = plan.write_draft(d, output)
    moved = output.rename(tmp_path / "moved")
    replay = plan.verify(moved, pin)
    assert replay == d
    assert {file.name for file in moved.iterdir()} == {
        plan.STORY, plan.PLAN, plan.INDEX, "portre-jale.json", "portre-ipek.json", "portre-duru.json"}
    for selection in ROLES:
        actor = selection["karakter"]
        assert d.selection(actor).story == sources()[0]
        assert d.selection(actor).portfolio_sha256 if hasattr(d.selection(actor), "portfolio_sha256") else             d.selection(actor).portrait_sha256 == sha(d.portraits[actor])
        assert json.loads(d.portraits[actor])["portreler"][0]["karakter"] == actor
        assert d.selection(actor).options == tuple(selection["secenekler"])
        assert [x["id"] for x in json.loads(plan.native._preview_source(d.selection(actor)))["characters"]] == [actor]
    html = (moved / plan.INDEX).read_text()
    assert "Temel portre, ek ayrıntı yok" in html and "üretimi başlatmaz" in html
    assert "onclick" not in html and "fetch(" not in html


@pytest.mark.parametrize("damage", ["unknown", "repeat-role", "repeat-leaf", "path", "dos",
                                    "out-of-order", "repeated-option", "unknown-option", "null", "skip-mandatory",
                                    "empty", "wrong-version", "extra", "body", "story", "portrait", "version1"])
def test_scoped_plan_refuses_without_inference_overwrite_or_default(tmp_path, damage):
    story, portraits, old = sources()
    old = json.loads(encode(old))
    one = old["isler"][0]
    if damage == "unknown":
        one["karakter"] = "deneme-degil"
    elif damage == "repeat-role":
        old["isler"][1]["karakter"] = one["karakter"]
    elif damage == "repeat-leaf":
        old["isler"][1]["cikti_adi"] = one["cikti_adi"]
    elif damage == "path":
        one["cikti_adi"] = "../disk"
    elif damage == "dos":
        one["cikti_adi"] = "com1"
    elif damage == "out-of-order":
        one["secenekler"].reverse()
    elif damage == "repeated-option":
        one["secenekler"].append(one["secenekler"][-1])
    elif damage == "unknown-option":
        one["secenekler"] = ["remote-model"]
    elif damage == "null":
        one["secenekler"] = None
    elif damage == "skip-mandatory":
        del one["secenekler"]
    elif damage == "empty":
        old["isler"] = []
    elif damage == "wrong-version":
        old["surum"] = True
    elif damage == "extra":
        one["arg"] = "--python /elsewhere"
    elif damage == "body":
        old["url"] = "https://not-allowed.test"
    elif damage == "story":
        story += b" "
    elif damage == "portrait":
        portraits += b" "
    else:
        portraits = (FIXTURE / "son-seferin-portreleri.json").read_bytes()
        old["portreler_sha256"] = sha(portraits)
    r = encode(old)
    with pytest.raises(ValueError):
        invalid = plan.compile_draft(story, portraits, r, sha(r))
        plan.write_draft(invalid, tmp_path / "not-written")
    assert not (tmp_path / "not-written").exists()


@pytest.mark.parametrize("damage", ["actor-replace", "hidden-extra", "link", "report", "source", "projection", "false-sha"])
def test_rehashed_transport_cannot_claim_changed_assets(tmp_path, damage):
    d = draft()
    folder = tmp_path / "draft"
    proof = plan.write_draft(d, folder)
    raw = folder / plan.PLAN
    original = json.loads(raw.read_bytes())
    if damage == "actor-replace":
        image = folder / "portre-jale.json"
        image.write_bytes((folder / "portre-ipek.json").read_bytes())
        original["isler"][0]["portre_sha256"] = sha(image.read_bytes())
    elif damage == "hidden-extra":
        (folder / "outside.blend").write_bytes(b"not selected")
    elif damage == "link":
        image = folder / "portre-jale.json"
        outside = image.rename(tmp_path / "elsewhere.json")
        image.symlink_to(outside)
    elif damage == "report":
        (folder / plan.INDEX).write_bytes(b"<script>alert(1)</script>")
    elif damage == "source":
        (folder / plan.STORY).write_bytes(d.story_raw + b"\n")
    elif damage == "projection":
        original["isler"][0]["izdusus_sha256"] = "e" * 64
    raw.write_bytes(encode(original))
    with pytest.raises(ValueError):
        plan.verify(folder, "0" * 64 if damage == "false-sha" else sha(raw.read_bytes()))


def test_write_is_no_replace_even_for_existing_destination_symlink(tmp_path):
    d = draft()
    known = tmp_path / "known"
    known.mkdir()
    private = known / "preserve.json"
    private.write_bytes(b"private")
    alias = tmp_path / "same"
    alias.symlink_to(known, target_is_directory=True)
    for target in (known, alias, tmp_path / "missing" / "new"):
        with pytest.raises(ValueError):
            plan.write_draft(d, target)
    assert private.read_bytes() == b"private"


def test_reconciles_one_explicitly_selected_completed_package_and_never_even_opens_others(tmp_path, monkeypatch):
    d = draft()
    root = tmp_path / "production"
    first = output_fixture("jale", d, root)
    loose = root / "ipek-proje"
    loose.symlink_to(tmp_path, target_is_directory=True)
    (root / "unknown-file").write_bytes(b"not selected")
    chosen_outputs = intake(d, [chosen("jale", first)])
    real = plan.native._read_regular
    accessed = []
    def track(name, *args, **kwargs):
        accessed.append(str(name))
        return real(name, *args, **kwargs)
    monkeypatch.setattr(plan.native, "_read_regular", track)
    result = ledger.status(d, root, chosen_outputs, sha(chosen_outputs))
    assert [row["durum"] for row in result["isler"]] == ["dosyalar_eslesti", "teslim_secilmedi", "teslim_secilmedi"]
    assert plan.native._RECEIPT_SEAL not in accessed
    assert all("ipek" not in name and "duru" not in name and "unknown" not in name for name in accessed)
    assert result["kapsam"] == "yerel_makbuz_ve_dosyalar_onay_durumu_degildir"
    staged = ledger.remaining(d, result)
    assert list(staged.rows()) == ["ipek", "duru"]
    assert staged.selection("ipek") == d.selection("ipek")
    assert staged.selection("duru") == d.selection("duru")
    assert staged.metadata["kaynak_taslak_sha256"] == d.approved()
    assert staged.metadata["teslim_secimi_sha256"] == sha(chosen_outputs)


@pytest.mark.parametrize("wrong", ["unknown", "duplicate", "changed-makbuz-sha", "actor-pretence",
                                   "wrong-root", "unprivate", "missing-leaf", "altered-asset",
                                   "external-upload", "wrong-options", "hardlinked-file", "unselected-path",
                                   "extra-file", "wrong-story-export"])
def test_cautious_intake_rejects_wrong_completed_bytes(tmp_path, wrong):
    d = draft()
    root = tmp_path / "root"
    package = output_fixture("jale", d, root)
    read = [chosen("jale", package)]
    if wrong == "unknown":
        read[0]["karakter"] = "alican"
    elif wrong == "duplicate":
        read.append(read[0])
    elif wrong == "changed-makbuz-sha":
        read[0]["makbuz_sha256"] = "b" * 64
    elif wrong == "actor-pretence":
        dest = root / "ipek-proje"
        shutil.copytree(package, dest)
        read = [chosen("ipek", dest)]
    elif wrong == "unprivate":
        root.chmod(0o755)
    elif wrong == "wrong-root":
        copied = tmp_path / "link"
        copied.symlink_to(root, target_is_directory=True)
        root = copied
    elif wrong == "missing-leaf":
        package.rename(root / "not-selected")
    elif wrong == "altered-asset":
        leaf = package / "karakter-jale.glb"
        leaf.write_bytes(leaf.read_bytes() + b"tamper")
    elif wrong == "hardlinked-file":
        os.link(package / "karakter-jale.glb", tmp_path / "hardlink")
    elif wrong == "unselected-path":
        real = package.rename(tmp_path / "elsewhere")
        package.symlink_to(real, target_is_directory=True)
    elif wrong == "extra-file":
        (package / "private.txt").write_text("outside approved receipt")
    elif wrong == "wrong-options":
        direct = package / plan.native._RECEIPT_NAME
        receipt = json.loads(direct.read_bytes())
        receipt["options"] = ["iris"]
        direct.write_bytes(encode(receipt))
        read = [chosen("jale", package)]
    else:
        man = package / "manifest.json"
        body = json.loads(man.read_bytes())
        if wrong == "external-upload":
            body["external_upload"] = True
        else:
            body["brief_sha256"] = "1" * 64
        man.write_bytes(encode(body))
    r = intake(d, read)
    with pytest.raises((OSError, ValueError, plan.native.PortraitUnavailable)):
        ledger.status(d, root, r, sha(r))


def test_verified_remaining_must_agree_with_original_and_exact_intake(tmp_path):
    d = draft()
    package = output_fixture("jale", d, tmp_path / "production")
    received = tmp_path / "intake.json"
    r = intake(d, [chosen("jale", package)])
    received.write_bytes(r)
    old_folder = tmp_path / "old"
    old_hash = plan.write_draft(d, old_folder)
    rest = tmp_path / "remaining"
    new_hash = ledger.write_remaining(d, package.parent, received, sha(r), rest, (old_folder,))
    assert ledger.verify_remaining(plan.verify(rest, new_hash), d, package.parent, received, sha(r)).selection("ipek") == d.selection("ipek")
    with pytest.raises(ValueError, match="Kalan liste"):
        ledger.verify_remaining(d, d, package.parent, received, sha(r))
    with pytest.raises(ValueError, match="onayı dosyayla"):
        ledger.write_remaining(d, package.parent, received, "0" * 64, tmp_path / "wrong", (old_folder,))
    assert plan.verify(old_folder, old_hash) == d


def test_manual_cli_staging_and_offline_canon_replay(tmp_path):
    story, portraits, request = sources()
    paths = [tmp_path / name for name in ("story.json", "portraits.json", "selection.json")]
    for path, body in zip(paths, (story, portraits, encode(request)), strict=True):
        path.write_bytes(body)
    out = tmp_path / "draft"
    common = ("--oyku", paths[0], "--portreler", paths[1], "--secim", paths[2],
              "--secim-onayi", sha(paths[2].read_bytes()))
    assert "Yerel portre iş sırası izi" in invoke("hazirla", *common, "--cikti", out)
    pin = sha((out / plan.PLAN).read_bytes())
    keys = ("--taslak", out, "--taslak-onayi", pin)
    assert "Hiçbir onay verilmedi" in invoke("dogrula", *keys)
    assert "Ayrı yetkili onayı yine gerekli" in invoke("kaynak", *keys, *common)


@pytest.mark.skipif(sys.platform != "linux" or not NATIVE, reason="Actual separately approved Linux Blender worker.")
def test_real_gateway_two_roles_resume_with_separate_tokens_and_native_receipts(tmp_path):
    d = draft(ROLES[:2])
    outputs, driver, native, owner = _setup(
        tmp_path, AuthorizationDecision.REQUIRE_APPROVAL, binary=Path(NATIVE).resolve())

    async def verify():
        first, later = d.selection("jale"), d.selection("ipek")
        first_token = await _approve(driver, owner, first)
        assert not list(outputs.iterdir())
        assert (await driver.run(later, approval_id=first_token)).state == "reddedildi"
        assert not list(outputs.iterdir())
        started = await driver.run(first, approval_id=first_token)
        assert started.state == "hazir", started
        assert await native.read_completed_receipt(first, "local-session", first_token) == started.receipt
        all_before = (outputs / first.job / "karakter-jale.glb").read_bytes()
        one = intake(d, [chosen("jale", outputs / first.job)])
        note = ledger.status(d, outputs, one, sha(one))
        assert note["isler"][1]["durum"] == "teslim_secilmedi"
        rest = ledger.remaining(d, note)
        assert rest.selection("ipek") == later
        later_token = await _approve(driver, owner, rest.selection("ipek"))
        assert first_token != later_token
        assert (await driver.run(first, approval_id=later_token)).state == "reddedildi"
        delivered = await driver.run(later, approval_id=later_token)
        assert delivered.state == "hazir", delivered
        assert delivered.receipt["options"] == ["bakis"]
        assert await native.read_completed_receipt(later, "local-session", later_token) == delivered.receipt
        assert (outputs / first.job / "karakter-jale.glb").read_bytes() == all_before
        all_rows = intake(d, [chosen("jale", outputs / first.job), chosen("ipek", outputs / later.job)])
        final = ledger.status(d, outputs, all_rows, sha(all_rows))
        assert all(row["dosya_adedi"] == 5 for row in final["isler"])
        assert ledger.remaining(d, final) is None
        index = tmp_path / "verified.json"
        index.write_bytes(all_rows)
        assert ledger.write_remaining(d, outputs, index, sha(all_rows), tmp_path / "not-created", ()) is None
        assert not (tmp_path / "not-created").exists()
    asyncio.run(verify())
