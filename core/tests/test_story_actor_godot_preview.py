"""One exact Derin profile, separate project slot, no tool launch."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import story_actor_godot_preview as preview


class ActorPreviewPolicy(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.art=self.root/"art"
        self.art.mkdir()
        self.project=self.root/"native"
        self.project.mkdir()
        self.plan=self.root/"plan.json"

    def test_scoped_metadata_is_not_execution_or_transplant_permission(self):
        self.assertEqual(preview.ACTOR,"derin-kurgu")
        self.assertEqual(set(preview.ASSETS),{"karakter.blend","karakter.glb","karakter.png"})
        self.assertIn(b"config_version=5",preview.PROJECT)
        self.assertNotIn(b"autoload",preview.PROJECT)
        self.assertNotIn(b"main_scene",preview.PROJECT)
        self.assertNotIn(b"plugins",preview.PROJECT)
        self.assertRegex(preview.POLICY_SHA,r"^[0-9a-f]{64}$")
        with patch.object(preview,"choose_art",side_effect=AssertionError("not reached")):
            with self.assertRaisesRegex(ValueError,"onaylı tek Derin"):
                preview.build(self.art,preview.RECEIPT_SHA,self.plan,self.project,"f"*64,"baska","p0001-hangar")

    def test_explicit_approval_is_the_exact_current_canonical_review(self):
        candidate=preview.Review({"karakter":preview.ACTOR,"uretim_yetkisi":False},b"")
        raw=preview.encode(candidate.data)
        self.plan.write_bytes(raw)
        preview.approve(candidate,self.plan,preview.digest(raw))
        with self.assertRaisesRegex(ValueError,"kesin yerel dosya izi"):
            preview.approve(candidate,self.plan,"a"*64)
        forged=preview.encode({**candidate.data,"uretim_yetkisi":True})
        self.plan.write_bytes(forged)
        with self.assertRaisesRegex(ValueError,"eski onay kullanılamaz"):
            preview.approve(candidate,self.plan,preview.digest(forged))

    def test_output_scope_is_immutable_and_output_never_contains_arbitrary_glb(self):
        candidate=preview.Review({"profil":preview.PROFILE,"politika_sha256":preview.POLICY_SHA,
                                   "uretim_yetkisi":False},b"not an approved asset")
        target=self.root/"new"
        with self.assertRaisesRegex(ValueError,"kesin doğrulanmış"):
            preview.prepare(candidate,target,(self.art,))
        self.assertFalse(target.exists())
        with patch.object(preview,"ASSETS",{"karakter.glb":(len(candidate.glb),preview.digest(candidate.glb))}):
            with self.assertRaisesRegex(ValueError,"üstüne yazılamaz"):
                preview.prepare(candidate,self.art/"new",(self.art,self.project))
            destination=self.root/"existing"
            destination.mkdir()
            alive=destination/"keep.txt"
            alive.write_text("değiştirme")
            with self.assertRaisesRegex(ValueError,"üzerine yazılmaz"):
                preview.prepare(candidate,destination,(self.art,self.project))
            self.assertEqual(alive.read_text(),"değiştirme")

    def test_unique_named_slot_never_selects_nearest_or_first(self):
        rows=[{"id":"derin-kurgu"},{"id":"onerilen"}]
        self.assertIs(preview.named(rows,"derin-kurgu","id"),rows[0])
        for wrong in ("Derin","derin","p0001-hangar"):
            with self.assertRaisesRegex(ValueError,"özgün öğe tek değil"):
                preview.named(rows,wrong,"id")
        with self.assertRaisesRegex(ValueError,"özgün öğe tek değil"):
            preview.named([*rows,rows[0]],"derin-kurgu","id")

    def test_incomplete_or_expanded_art_set_does_not_read_assets(self):
        for leaf in (*preview.ASSETS,preview.RECEIPT_LEAF,"oyku.json","fazladan.txt"):
            (self.art/leaf).write_bytes(b"fixture only")
        with patch.object(preview,"fixed_file",side_effect=AssertionError("not reached")):
            with self.assertRaisesRegex(ValueError,"izin listesi"):
                preview.choose_art(self.art,preview.RECEIPT_SHA)
            (self.art/"fazladan.txt").unlink()
            with self.assertRaisesRegex(ValueError,"ayrıca incelenmiş kesin Derin"):
                preview.choose_art(self.art,"0"*64)
