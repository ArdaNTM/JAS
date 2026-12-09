"""Reconcile selected local output packages without creating or restoring any Gateway grant."""
from __future__ import annotations

import json
import os
from pathlib import Path
import stat
import sys

from aura_core.providers import portrait_production_mcp as native
from story_cast_project import check_approval, regular, sha
from story_godot_export import decode
from story_portrait_roster_plan import Draft, closed, require, valid_sha, write_draft

MAX_INTAKE = 16_000
PROFILE = "yerel-portre-isleri-durum-1"


def check_intake(raw, approved, draft):
    require(len(raw) <= MAX_INTAKE, "Teslim seçimi dosyası boyut sınırını aştı.")
    check_approval(raw, approved)
    item = closed(decode(raw), ("surum", "taslak_sha256", "teslimler"), "İncelenecek yerel teslimler")
    require(type(item["surum"]) is int and item["surum"] == 1 and item["taslak_sha256"] == draft.approved(),
            "Teslim seçimi yalnız bu tam onaylı iş sırasına bağlanmalı.")
    selected = item["teslimler"]
    actors = draft.rows()
    require(type(selected) is list and len(selected) <= len(actors), "Teslim listesi seçili karakterlerden oluşmalı.")
    pins = {}
    for entry in selected:
        one = closed(entry, ("karakter", "makbuz_sha256"), "Yerel teslim")
        actor = native._id(one["karakter"], "Teslim karakteri geçersiz.")
        require(actor in actors and actor not in pins, "Yalnız bu taslaktaki tekil karakter teslimleri seçilebilir.")
        pins[actor] = valid_sha(one["makbuz_sha256"])
    return pins


def directory_fingerprint(fd):
    observed = os.fstat(fd)
    return observed.st_dev, observed.st_ino


def validated_workspace(root: Path):
    # This is the same local-only directory mode as the actual production
    # provider. Never fall back to listing a parent or trusting symlinks.
    require(sys.platform == "linux", "Yerel üretim teslimleri şu anda yalnız Linux üzerinde doğrulanabilir.")
    path = root.absolute()
    identity = native._private_directory(path)
    return path, identity


def verify_job(workspace, workspace_fd, selection, digest, expected_projection):
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    try:
        job_fd = os.open(selection.job, flags, dir_fd=workspace_fd)
    except FileNotFoundError:
        raise ValueError(f"{selection.actor}: seçilen yerel teslim bulunamadı.") from None
    try:
        run = os.fstat(job_fd)
        require(stat.S_ISDIR(run.st_mode) and run.st_uid == os.geteuid() and run.st_mode & (stat.S_IWGRP | stat.S_IWOTH) == 0,
                "Yerel üretim paketi sahibine ait ve başkasının yazmasına kapalı olmalı.")
        receipt_raw = native._read_regular(native._RECEIPT_NAME, native.MAX_MANIFEST, dir_fd=job_fd)
        check_approval(receipt_raw, digest)
        receipt = decode(receipt_raw)
        require(type(receipt) is dict, "Yerel üretim makbuzu kapalı bir JSON nesnesi olmalı.")
        destination = valid_sha(receipt.get("destination"))
        projection = native._preview_source(selection)
        require(sha(projection) == expected_projection, "Taslak seçili karakterin üretim öyküsüne uymuyor.")
        # Verify the actual chosen actor+room files, complete digests, exact
        # options, and authored plan using the SAME checks as the Gateway.
        # We intentionally do NOT read .aura-uretim-onay-izi or claim that a
        # token is approved/consumed. Only the normal authorized UI can.
        actual = native._receipt(workspace / selection.job, selection, destination, projection, directory_fd=job_fd)
        require(json.dumps(receipt, sort_keys=True) == json.dumps(actual, sort_keys=True),
                f"{selection.actor}: seçilen makbuz gerçek yerel paketle birebir eşleşmiyor.")
        same_name = os.stat(selection.job, dir_fd=workspace_fd, follow_symlinks=False)
        require(directory_fingerprint(job_fd) == (same_name.st_dev, same_name.st_ino),
                "Yerel teslim denetim sırasında değişti.")
        require(native._read_regular(native._RECEIPT_NAME, native.MAX_MANIFEST, dir_fd=job_fd) == receipt_raw,
                "Yerel üretim makbuzu denetim sırasında değişti.")
        return {"makbuz_sha256": digest, "bildirim_sha256": actual["manifest_sha256"],
                "dosya_adedi": len(actual["files"])}
    finally:
        os.close(job_fd)


def status(draft, workspace, raw_intake, approved):
    pins = check_intake(raw_intake, approved, draft)
    root, identity = validated_workspace(workspace)
    descriptor = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        require(directory_fingerprint(descriptor) == identity, "Yerel üretim konumu denetim sırasında değişti.")
        reports = []
        for actor, row in draft.rows().items():
            basis = {"karakter": actor, "cikti_adi": row["cikti_adi"], "secenekler": row["secenekler"]}
            if actor in pins:
                proof = verify_job(root, descriptor, draft.selection(actor), pins[actor], row["izdusus_sha256"])
                reports.append({**basis, "durum": "dosyalar_eslesti", **proof})
            else:
                reports.append({**basis, "durum": "teslim_secilmedi"})
        require(native._private_directory(root) == identity, "Yerel üretim konumu denetim sırasında değişti.")
    finally:
        os.close(descriptor)
    return {"surum": 1, "profil": PROFILE, "taslak_sha256": draft.approved(), "teslim_secimi_sha256": approved,
            "kapsam": "yerel_makbuz_ve_dosyalar_onay_durumu_degildir", "isler": reports}


def read_status(draft, workspace, received, exact_receipts):
    return status(draft, workspace, regular(received, MAX_INTAKE), exact_receipts)


def remaining(draft, observed):
    require(observed["taslak_sha256"] == draft.approved(), "Kalan liste yalnız aynı tam taslağa bağlı olmalı.")
    pending = {item["karakter"] for item in observed["isler"] if item["durum"] == "teslim_secilmedi"}
    if not pending:
        return None
    metadata = {**draft.metadata, "asama": "kalan", "kaynak_taslak_sha256": draft.approved(),
                "teslim_secimi_sha256": observed["teslim_secimi_sha256"],
                "isler": [row for row in draft.metadata["isler"] if row["karakter"] in pending]}
    return Draft(metadata, draft.story_raw, {actor: raw for actor, raw in draft.portraits.items() if actor in pending})


def write_remaining(draft, workspace, intake, approved, output, excluded):
    first = read_status(draft, workspace, intake, approved)
    staged = remaining(draft, first)
    if staged is None:
        return None
    require(first == read_status(draft, workspace, intake, approved), "Yerel teslimler kalan taslak hazırlanırken değişti.")
    return write_draft(staged, output, excluded=(*excluded, workspace))

def verify_remaining(received, initial, workspace, intake, approved):
    expected = remaining(initial, read_status(initial, workspace, intake, approved))
    require(expected is not None, "Onaylı teslimlerin dışında kalan iş yok.")
    require(received == expected, "Kalan liste onaylı ilk taslak ve doğrulanan teslimlerden gelmiyor.")
    return expected
