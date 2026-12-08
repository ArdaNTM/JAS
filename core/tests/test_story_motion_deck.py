"""Local motion deck input contracts; no Blender execution in these unit tests."""
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest

SCRIPTS=Path(__file__).resolve().parents[1]/"scripts"
sys.path.insert(0,str(SCRIPTS))
from story_motion_deck import digest, snapshot, png_dimensions  # noqa: E402


def pack(doc):
    value=json.dumps(doc).encode()
    value+=b" "*(-len(value)%4)
    return (struct.pack("<4sIIII",b"glTF",2,28+len(value)+4,len(value),0x4e4f534a)+value+
            struct.pack("<I4s",4,b"BIN\0")+bytes(4))


class DeckTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.motion_file=self.root/"hareket.json"
        self.motion={"karakter":"ipek","klip":"Selamlama","kareler":[
            {"kare":tick,"kemikler":{"bas":[0,0,angle]}} for tick,angle in [(1,0),(13,8),(25,0)]]}
        motion_raw=json.dumps(self.motion).encode()
        self.sha=digest(motion_raw)
        self.motion_file.write_bytes(motion_raw)
        self.doc={"asset":{"version":"2.0"},"buffers":[{"byteLength":4}],
                  "nodes":[{"extras":{"aura_story_id":"ipek","aura_authored_motion_clip":"Selamlama",
                                      "aura_authored_motion_sha256":self.sha}}],
                  "meshes":[{}],"skins":[{}],"animations":[{"name":n} for n in ["Selamlama","Bekleme","Adım"]],
                  "accessors":[{"count":3}]}
        self.meta={"mode":"parametric-game-blockout","organic_generation":False,"external_upload":False,
                   "characters":[{"id":"ipek","name":"İpek","local_motion_plan":{"sha256":self.sha,"plan":self.motion}}]}
        self.glb=self.root/"karakter-ipek.glb"
        self.manifest=self.root/"manifest.json"

    def link(self):
        raw=pack(self.doc)
        self.glb.write_bytes(raw)
        self.meta["characters"][0]["files"]={"glb":{"file":self.glb.name,"bytes":len(raw),"sha256":digest(raw)}}
        source=json.dumps(self.meta).encode()
        self.manifest.write_bytes(source)
        return digest(source)

    def test_selected_package_motion_and_character_pin(self):
        manifest_sha=self.link()
        index,motion,glb=snapshot(self.root,self.motion_file,self.sha,manifest_sha)
        self.assertEqual(index["oyku_paketi_sha256"],manifest_sha)
        self.assertEqual(index["glb_sha256"],digest(glb))
        self.assertEqual(motion,self.motion)
        with self.assertRaisesRegex(ValueError,"bildirimi verilen izle"):
            snapshot(self.root,self.motion_file,self.sha,"0"*64)
        with self.assertRaisesRegex(ValueError,"dosyası onay iziyle"):
            snapshot(self.root,self.motion_file,"0"*64,manifest_sha)
        self.glb.write_bytes(b"tampered")
        with self.assertRaisesRegex(ValueError,"bildirime uymuyor"):
            snapshot(self.root,self.motion_file,self.sha,manifest_sha)

    def test_first_party_geometry_scope_and_path(self):
        self.doc["nodes"][0]["extras"]["uri"]="https://example.invalid"
        with self.assertRaisesRegex(ValueError,"harici kaynak"):
            snapshot(self.root,self.motion_file,self.sha,self.link())
        self.doc["nodes"][0]["extras"].pop("uri")
        self.doc["images"]=[{"bufferView":0,"mimeType":"image/png"}]
        with self.assertRaisesRegex(ValueError,"gömülü görsel içermeyen"):
            snapshot(self.root,self.motion_file,self.sha,self.link())
        self.doc.pop("images")
        self.doc["nodes"][0]["extras"]["aura_authored_motion_clip"]="Bekleme"
        with self.assertRaisesRegex(ValueError,"iskeleti hareket planına"):
            snapshot(self.root,self.motion_file,self.sha,self.link())
        self.doc["nodes"][0]["extras"]["aura_authored_motion_clip"]="Selamlama"
        self.doc["accessors"][0]["count"]=120001
        with self.assertRaisesRegex(ValueError,"animasyon sınırı"):
            snapshot(self.root,self.motion_file,self.sha,self.link())
        self.doc["accessors"][0]["count"]=3
        manifest_sha=self.link()
        saved=self.root/"gercek.glb"
        self.glb.rename(saved)
        try:
            self.glb.symlink_to(saved)
        except (NotImplementedError,PermissionError):
            return
        with self.assertRaisesRegex(ValueError,"normal dosya değil"):
            snapshot(self.root,self.motion_file,self.sha,manifest_sha)

    def test_png_guard(self):
        with self.assertRaisesRegex(ValueError,"geçerli PNG değil"):
            png_dimensions(bytes(33))
        png=b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"+struct.pack(">II",400,460)+bytes(9)
        self.assertEqual(png_dimensions(png),(400,460))


if __name__=="__main__":
    unittest.main()
