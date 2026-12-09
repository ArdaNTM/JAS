"""Protect measured A/B evidence from duplicated, altered and empty render artifacts."""
from __future__ import annotations

from pathlib import Path
import tempfile
import unittest

from verify_story_hair_attachment import HEIGHT, WIDTH, PNG_FILES, agreement, images, mask, review
from story_portrait_review_sheets_png import write_rgb


def tile(pigment=(134,75,60), horizontal_shift=0, width=100, *, empty=False):
    base=(16,18,24)
    rows=[]
    for y in range(HEIGHT):
        rgb=[]
        for x in range(WIDTH):
            inside=not empty and 92<=y<=224 and 92+horizontal_shift<=x<=92+horizontal_shift+width
            rgb.extend(pigment if inside else base)
        rows.append(bytes(rgb))
    return rows


def fill(root:Path,rows):
    raw=write_rgb(rows,WIDTH,HEIGHT)
    for name in PNG_FILES:
        (root/name).write_bytes(raw)


class HairComparisonTests(unittest.TestCase):
    def roots(self,work):
        paths=tuple(Path(work)/name for name in ("once","sonra","tekrar"))
        for path in paths:
            path.mkdir()
        return paths

    def test_mask_preserves_shape_and_is_independent_of_real_pigment_changes(self):
        old=tile()
        new=tile((149,97,77))
        self.assertNotEqual(old,new)
        self.assertEqual(len(mask(old)),133*101)
        self.assertEqual(agreement(mask(old),mask(new)),1.)
        self.assertLess(agreement(mask(old),mask(tile(width=75))),.8)
        with self.assertRaisesRegex(ValueError,"Boş"):
            agreement(mask(tile(empty=True)),mask(tile(empty=True)))

    def test_real_colour_change_with_repeatable_contour_is_independent_for_every_view(self):
        with tempfile.TemporaryDirectory() as work:
            old,new,repeated=self.roots(work)
            fill(old,tile())
            fill(new,tile((149,97,77)))
            fill(repeated,tile((147,99,77)))
            evidence=images(old,new,repeated)
            self.assertEqual([row["kare"] for row in evidence],list(PNG_FILES))
            self.assertTrue(all(row["eskiyle_siluet"]==row["tekrar_silueti"]==1. for row in evidence))
            self.assertTrue(all(row["renk_bileseni_farki"]>WIDTH*4 for row in evidence))

    def test_digest_alone_is_not_progress_and_repeated_crop_must_match(self):
        with tempfile.TemporaryDirectory() as work:
            old,new,repeated=self.roots(work)
            fill(old,tile())
            fill(new,tile())
            fill(repeated,tile())
            with self.assertRaisesRegex(ValueError,"ayırt"):
                images(old,new,repeated)
            fill(new,tile((149,91,67)))
            fill(repeated,tile((149,91,67),horizontal_shift=4))
            with self.assertRaisesRegex(AssertionError,"yinelenebilir"):
                images(old,new,repeated)

    def test_output_inside_approved_input_is_rejected_before_hardware_or_tools(self):
        with tempfile.TemporaryDirectory() as work:
            old,new,_=self.roots(work)
            artifact=old/"yasak"
            with self.assertRaisesRegex(ValueError,"dışında"):
                review(old,new,old/"oyku.json","ipek",artifact,"missing-blender","missing-godot")
            self.assertFalse(artifact.exists())


if __name__=="__main__":
    unittest.main()
