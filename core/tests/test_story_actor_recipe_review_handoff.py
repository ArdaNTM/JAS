"""The snapshot never executes files, even when every pinned source matches."""
import json
from pathlib import Path
import struct
import sys
import zlib
from unittest.mock import patch

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import story_actor_recipe_preflight as prior
import story_actor_recipe_review_handoff as handoff


NARRATIVE = {
    "title": "Derin ve Gece Kaydı",
    "premise": "Özgün kurgusal bir istasyonda Derin, gece seferinin ses kayıtlarını inceler.",
    "characters": [{"id": "derin-kurgu", "name": "Derin", "role": "Gece kayıt görevlisi",
                    "goal": "Gece seferinin kayıp kaydını bulur.", "location": "kayit-odasi",
                    "prop": "tabletlite", "palette": "mavi", "height": 1.68, "shoulders": .23, "arms": .32}],
    "locations": [{"id": "kayit-odasi", "label": "Kayıt odası", "kind": "workshop",
                   "hook": "Kaybolan anonsu yeniden dinler."}],
}


def png_bytes(pixels=b"\x18\x29\x48\x9f\x52\x10", level=6, color=2, encoding=0, width=2):
    def chunk(name, data):
        body = name + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, 1, 8, color, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes([encoding]) + pixels, level)) + chunk(b"IEND", b""))


class Sample:
    def __init__(self, path):
        self.path = path
        self.source = path / "kaynak"
        self.out = path / "teslim"
        self.out.mkdir()
        self.etc = path / "secim"
        self.etc.mkdir()
        self.story = self.etc / "oyku.json"
        self.story.write_bytes(prior.encode(NARRATIVE))
        self.still = self.etc / "karakter.png"
        self.still.write_bytes(png_bytes())
        self.browser = self.etc / handoff.BROWSER_LEAF
        self.ticket = self.etc / handoff.HANDOFF_LEAF
        self.files = {leaf: (name + " gözden geçirildi").encode()
                      for leaf, name in [("karakter.blend", "blend"), ("karakter.glb", "glb")]}
        for leaf, data in self.files.items():
            (self.out / leaf).write_bytes(data)
        self.source_files = {
            "arsivler": {"demo.zip": b"PK\x03\x04 sabit sentetik veri"},
            "tarif": {"tanim.py": b"raise RuntimeError('No execution in unit tests!')"},
        }
        self.pins = {}
        for group, rows in self.source_files.items():
            folder = self.source / group
            folder.mkdir(parents=True)
            self.pins[group] = {}
            for leaf, data in rows.items():
                (folder / leaf).write_bytes(data)
                self.pins[group][leaf] = prior.Pin(prior.digest(data), 256)
        self.scene = {"kemik": 53, "ag": 9, "mimik": 7}
        self.write_browser()

    def stamps(self, folder):
        return {leaf: prior.open_regular(folder / leaf, 256)[0] for leaf in self.files}, self.scene

    def write_browser(self):
        self.browser.write_text(json.dumps(prior.browser_receipt({"karakter": prior.ACTOR,
            "oyku_sha256": prior.digest(self.story.read_bytes()), "ciktilar": self.stamps(self.out)[0]}, self.still,
            prior.digest(self.still.read_bytes())), indent=3, ensure_ascii=False), encoding="utf-8")

    def review(self, browser_hash=None, png_hash=None, actor=prior.ACTOR, output=None, angles=None):
        with patch.object(handoff, "PINS", self.pins), patch.object(handoff, "collect_outputs", self.stamps):
            return handoff.make_handoff(self.story, actor, self.source, output or self.out, self.still,
                png_hash or prior.digest(self.still.read_bytes()), self.browser,
                browser_hash or prior.digest(self.browser.read_bytes()), angles)

    def save(self, value):
        self.ticket.write_bytes(prior.encode(value))
        return prior.digest(self.ticket.read_bytes())

    def entry(self, action):
        return [action, "--oyku", str(self.story), "--karakter", prior.ACTOR,
                "--kaynak", str(self.source), "--teslim", str(self.out), "--goruntu", str(self.still),
                "--goruntu-onayi", prior.digest(self.still.read_bytes()), "--inceleme", str(self.browser),
                "--inceleme-onayi", prior.digest(self.browser.read_bytes())]


def test_frozen_current_verifies_without_any_dispatch(tmp_path):
    s = Sample(tmp_path)
    before = {p: p.read_bytes() for p in tmp_path.rglob("*") if p.is_file()}
    first = s.review()
    assert first["kaynak_durumu"] == "sabit-izler-eslesti"
    assert first["eksik_arsivler"] == []
    assert first["uretim_yetkisi"] is False
    assert first["politika_sha256"] == handoff.POLICY_SHA
    expected = s.save(first)
    with patch("subprocess.Popen", side_effect=AssertionError("no process")), \
         patch("socket.socket", side_effect=AssertionError("no network")):
        handoff.verify_handoff(s.review(), s.ticket, expected, s.source, s.out)
        handoff.verify_handoff(s.review(), s.ticket, expected, s.source, s.out)
    assert {p: p.read_bytes() for p in before} == before


def test_partial_archive_is_visible_and_new_archive_retires_old_review(tmp_path):
    s = Sample(tmp_path)
    leaf = s.source / "arsivler/demo.zip"
    leaf.unlink()
    before = s.review()
    assert before["kaynak_durumu"] == "eksik-arsiv"
    assert before["eksik_arsivler"] == ["demo.zip"]
    assert before["kaynaklar"]["arsivler"] == {"demo.zip": {"durum": "eksik"}}
    assert before["uretim_yetkisi"] is False
    pin = s.save(before)
    handoff.verify_handoff(s.review(), s.ticket, pin, s.source, s.out)
    leaf.write_bytes(s.source_files["arsivler"]["demo.zip"])
    with pytest.raises(ValueError, match="yeniden incele"):
        handoff.verify_handoff(s.review(), s.ticket, pin, s.source, s.out)


def test_sources_fail_closed_on_tamper_missing_required_or_surplus(tmp_path):
    s = Sample(tmp_path)
    recipe = s.source / "tarif/tanim.py"
    recipe.write_bytes(b"not the pinned file")
    with pytest.raises(ValueError, match="sabit kaynak izi"):
        s.review()
    recipe.unlink()
    with pytest.raises(ValueError, match="tarif eksik"):
        s.review()
    recipe.write_bytes(s.source_files["tarif"]["tanim.py"])
    (s.source / "tarif/foreign.py").write_bytes(b"unexpected\n")
    with pytest.raises(ValueError, match="listelenmemiş"):
        s.review()


def test_wrong_story_actor_png_or_browser_pin_is_rejected(tmp_path):
    s = Sample(tmp_path)
    with pytest.raises(ValueError, match="Derin"):
        s.review(actor="baska")
    with pytest.raises(ValueError, match="belgenin izi"):
        s.review(browser_hash="0" * 64)
    with pytest.raises(ValueError, match="PNG ayrı"):
        s.review(png_hash="0" * 64)
    s.story.write_bytes(s.story.read_bytes() + b"\n")
    with pytest.raises(ValueError, match="tarayıcı incelemesiyle"):
        s.review()


def test_declared_new_paths_effects_authority_or_json_type_are_rejected(tmp_path):
    s = Sample(tmp_path)
    good = s.review()
    for key in ("yol", "url", "program", "komut"):
        altered = {**good, key: "bir başka uygulama"}
        pin = s.save(altered)
        with pytest.raises(ValueError, match="fazladan alan"):
            handoff.verify_handoff(good, s.ticket, pin, s.source, s.out)
    for authority in (True, 1, None):
        changed = {**good, "uretim_yetkisi": authority}
        pin = s.save(changed)
        with pytest.raises(ValueError, match="yetkisi içeremez"):
            handoff.verify_handoff(good, s.ticket, pin, s.source, s.out)
    current_browser = json.loads(s.browser.read_bytes())
    s.browser.write_bytes(prior.encode({**current_browser, "surum": True}))
    with pytest.raises(ValueError, match="tarayıcı incelemesiyle"):
        s.review()


def test_new_output_cannot_inherit_review_even_with_same_name_and_fresh_browser(tmp_path):
    s = Sample(tmp_path)
    value = s.review()
    pin = s.save(value)
    (s.out / "karakter.blend").write_bytes(b"same name; different exact output")
    with pytest.raises(ValueError, match="tarayıcı incelemesiyle"):
        s.review()
    s.write_browser()
    with pytest.raises(ValueError, match="yeniden incele"):
        handoff.verify_handoff(s.review(), s.ticket, pin, s.source, s.out)


def test_excluded_roots_bad_leaf_and_alias_are_not_accepted(tmp_path):
    s = Sample(tmp_path)
    with pytest.raises(ValueError, match="farklı klasör"):
        s.review(output=s.source)
    bad = s.source / handoff.HANDOFF_LEAF
    bad.write_bytes(prior.encode(s.review()))
    with pytest.raises(ValueError, match="gömülemez"):
        handoff.verify_handoff({}, bad, prior.digest(bad.read_bytes()), s.source, s.out)
    wrong = s.etc / "different.json"
    wrong.write_bytes(s.browser.read_bytes())
    with pytest.raises(ValueError, match="sabit adlı"):
        handoff.pinned_json(wrong, prior.digest(wrong.read_bytes()), handoff.BROWSER_LEAF)


def test_cli_both_modes_use_explicit_args_and_never_grant_execution(tmp_path, capsys):
    s = Sample(tmp_path)
    with patch.object(handoff, "PINS", s.pins), patch.object(handoff, "collect_outputs", s.stamps), \
         patch("subprocess.Popen", side_effect=AssertionError("no process")), \
         patch("socket.socket", side_effect=AssertionError("no network")):
        with patch.object(sys, "argv", ["aura", *s.entry("goster")]):
            handoff.main()
        raw = capsys.readouterr().out.encode()
        assert json.loads(raw)["uretim_yetkisi"] is False
        s.ticket.write_bytes(raw)
        with patch.object(sys, "argv", ["aura", *s.entry("dogrula"), "--belge", str(s.ticket), "--onay", prior.digest(raw)]):
            handoff.main()
        assert "üretim yetkisi" in capsys.readouterr().out


def set_angle(sample, raw_png, *, replace=None):
    second = sample.etc / handoff.ANGLE_PNG
    second.write_bytes(raw_png)
    angle = sample.etc / handoff.ANGLE_LEAF
    w, h = prior.still_dimensions(raw_png)
    stamp, _, _ = prior.open_regular(second, 8_000_000)
    value = {"surum": 1, "profil": handoff.ANGLE_PROFILE, "karakter": prior.ACTOR,
             "oyku_sha256": prior.digest(sample.story.read_bytes()),
             "teslim_sha256": prior.digest(sample.browser.read_bytes()),
             "uc_ceyrek": {"dosya": handoff.ANGLE_PNG, **stamp, "genislik": w, "yukseklik": h}}
    if replace:
        value.update(replace)
    angle.write_bytes(prior.encode(value))
    return (angle, prior.digest(angle.read_bytes()), second, stamp["sha256"])


def test_two_exact_different_angles_selected_and_pinned_separately(tmp_path):
    sample = Sample(tmp_path)
    angle = set_angle(sample, png_bytes(b"\x67\x22\x11\x55\x22\x11"))
    joint = sample.review(angles=angle)
    assert joint["ikinci_aci"]["belge_sha256"] == angle[1]
    assert joint["ikinci_aci"]["uc_ceyrek"] == {"dosya": handoff.ANGLE_PNG,
           "genislik": 2, "yukseklik": 1, "bayt": angle[2].stat().st_size, "sha256": angle[3]}
    assert joint["uretim_yetkisi"] is False
    pin = sample.save(joint)
    with pytest.raises(ValueError, match="yeniden incele"):
        handoff.verify_handoff(sample.review(), sample.ticket, pin, sample.source, sample.out)
    with pytest.raises(ValueError, match="ayrı izleri"):
        sample.review(angles=(*angle[:3], "f" * 64))
    with pytest.raises(ValueError, match="belgenin izi"):
        sample.review(angles=(angle[0], "f" * 64, *angle[2:]))


def test_recompressed_or_other_rgb_packing_does_not_fake_a_second_pose(tmp_path):
    s = Sample(tmp_path)
    actual = s.still.read_bytes()
    same_colors = png_bytes(level=0)
    assert actual != same_colors
    rg = png_bytes(b"\x18\x29\x48\xff\x9f\x52\x10\xff", color=6)
    assert handoff.pixel_signature(actual) == handoff.pixel_signature(rg)
    for variant in (same_colors, rg):
        angle = set_angle(s, variant)
        with pytest.raises(ValueError, match="aynı pikseller"):
            s.review(angles=angle)


def test_png_filters_and_transparent_hidden_colors_do_not_split_same_pose():
    front = png_bytes()
    px = b"\x18\x29\x48\x9f\x52\x10"
    for mode in (0, 1, 2, 3, 4):
        filtered = bytearray(px)
        for i in range(3, len(px)):
            if mode in (1, 4):
                filtered[i] = (px[i] - px[i-3]) & 255
            elif mode == 3:
                filtered[i] = (px[i] - px[i-3] // 2) & 255
        assert handoff.pixel_signature(png_bytes(bytes(filtered), encoding=mode)) == handoff.pixel_signature(front)
    first = png_bytes(b"\xff\x00\x00\x00\x9f\x52\x10\xff", color=6)
    other = png_bytes(b"\x00\x00\xff\x00\x9f\x52\x10\xff", color=6)
    assert handoff.pixel_signature(first) == handoff.pixel_signature(other)
    with pytest.raises(ValueError, match="PNG satır filtresi"):
        handoff.pixel_signature(png_bytes(encoding=9))
    with pytest.raises(ValueError, match="izinli boyut"):
        handoff.pixel_signature(png_bytes(b"abcdefghi"))


def test_cross_actor_scope_and_different_size_refused(tmp_path):
    sample = Sample(tmp_path)
    raw = png_bytes(b"\x67\x22\x11\x55\x22\x11")
    for key, wrong in (("karakter", "baska"), ("oyku_sha256", "d" * 64), ("teslim_sha256", "c" * 64)):
        angle = set_angle(sample, raw, replace={key: wrong})
        with pytest.raises(ValueError, match="öykü ve seçili teslim"):
            sample.review(angles=angle)
    different = set_angle(sample, png_bytes(b"\x50\x10\x20", width=1))
    with pytest.raises(ValueError, match="aynı boyutta"):
        sample.review(angles=different)


def test_cli_never_treats_partial_optional_scope_as_single_view(tmp_path, capsys):
    sample = Sample(tmp_path)
    angle = set_angle(sample, png_bytes(b"\x67\x22\x11\x55\x22\x11"))
    in_args = ["aura", *sample.entry("goster"), "--aci-belgesi", str(angle[0])]
    with patch.object(sys, "argv", in_args), patch.object(handoff, "make_handoff") as make:
        with pytest.raises(SystemExit) as wrong:
            handoff.main()
        assert wrong.value.code == 1
        make.assert_not_called()
    assert "her ikisinin ayrı izini seç" in capsys.readouterr().err
