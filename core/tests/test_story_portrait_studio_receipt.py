"""Reject unrelated, aliased or tampered evidence before the native portrait tools run."""
from hashlib import sha256
import json
from pathlib import Path
import tempfile
import unittest

from verify_story_portrait_studio import capture_study, digest, snapshot, validate_approved_pair


class PortraitStudioReceiptTest(unittest.TestCase):
    def make_pair(self, parent, *, different_story=False):
        roots=[]
        for label in ("once","sonra"):
            root=Path(parent)/label
            root.mkdir()
            roots.append(root)
            record={}
            for suffix in ("blend","glb"):
                file=root/f"karakter-ipek.{suffix}"
                file.write_bytes(f"{label}.{suffix}".encode())
                record[suffix]={"file":file.name,"sha256":digest(file)}
            (root/"manifest.json").write_text(json.dumps({
                "characters":[{"id":"ipek","files":record}],
                "brief_sha256":sha256((label if different_story else "story").encode()).hexdigest(),
            }))
        return tuple(roots)

    def test_hash_binding_is_for_same_story_but_distinct_editable_assets(self):
        with tempfile.TemporaryDirectory() as work:
            pair=self.make_pair(work)
            data=tuple(map(snapshot,pair))
            out=validate_approved_pair(pair,data,"ipek")
            self.assertEqual(out,sha256(b"story").hexdigest())
            self.assertNotEqual(data[0]["karakter-ipek.glb"],data[1]["karakter-ipek.glb"])
            with self.assertRaisesRegex(ValueError,"farklı iki gerçek"):
                validate_approved_pair((pair[0],pair[0]),(data[0],data[0]),"ipek")

    def test_foreign_story_is_rejected_before_launching_tools(self):
        with tempfile.TemporaryDirectory() as work:
            before,after=self.make_pair(work,different_story=True)
            out=Path(work)/"outputs"
            with self.assertRaisesRegex(ValueError,"Aynı öyküye ait"):
                capture_study(before,after,out,"unavailable","unavailable")
            self.assertFalse(out.exists())

    def test_swapping_native_blob_with_same_size_is_detected_before_launch(self):
        with tempfile.TemporaryDirectory() as work:
            before,after=self.make_pair(work)
            target=after/"karakter-ipek.blend"
            raw=target.read_bytes()
            target.write_bytes(b"X"+raw[1:])
            with self.assertRaisesRegex(ValueError,"blend.*eşleşmiyor"):
                capture_study(before,after,Path(work)/"new","unavailable","unavailable")

    def test_source_links_and_project_import_cache_are_not_portable_evidence(self):
        with tempfile.TemporaryDirectory() as work:
            before,after=self.make_pair(work)
            (after/"bag").symlink_to(before,target_is_directory=True)
            with self.assertRaisesRegex(ValueError,"sembolik"):
                snapshot(after)
            with self.assertRaisesRegex(ValueError,"Sınırların"):
                digest(after/"karakter-ipek.glb",3)
            project=Path(work)/"project"
            project.mkdir()
            (project/"project.godot").write_text("config_version=5")
            (project/".godot").mkdir()
            (project/".godot"/"editor-cache.bin").write_bytes(b"only cache")
            self.assertEqual(set(snapshot(project,project=True)),{"project.godot"})
            (project/"incoming").mkdir()
            with self.assertRaisesRegex(ValueError,"içe aktarma"):
                snapshot(project,project=True)

    def test_writeback_location_inside_input_is_rejected(self):
        with tempfile.TemporaryDirectory() as work:
            before,after=self.make_pair(work)
            with self.assertRaisesRegex(ValueError,"dizini ayrı olmalı"):
                capture_study(before,after,before/"deneme","unavailable","unavailable")
            self.assertFalse((before/"deneme").exists())


if __name__=="__main__":
    unittest.main()
