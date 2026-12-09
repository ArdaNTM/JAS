"""Fixed local review policy; real artist output is exercised by the optional native harness."""
import hashlib
import os
from pathlib import Path
import struct
import sys
import tempfile
import unittest
import zlib
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import story_actor_recipe_preflight as recipe


def story():
    return {"title":"Derin ve Gece Kaydı","premise":"Özgün kurgusal bir istasyonda Derin, gece seferinin ses kayıtlarını inceler.",
            "characters":[{"id":"derin-kurgu","name":"Derin","role":"Gece kayıt görevlisi",
              "goal":"Gece seferinin kayıp kaydını bulur.","location":"kayit-odasi","prop":"tabletlite",
              "palette":"mavi","height":1.68,"shoulders":.23,"arms":.32}],
            "locations":[{"id":"kayit-odasi","label":"Kayıt odası","kind":"workshop",
              "hook":"Kaybolan anonsu yeniden dinler."}]}


class RecipePreflight(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root=Path(work.name)
        self.source=self.root/"kaynak"
        self.output=self.root/"ayrik"
        self.source.mkdir()
        self.output.mkdir()
        self.narrative=self.root/"oyku.json"
        self.narrative.write_bytes(recipe.encode(story()))

    def test_only_exact_registries_and_stage_folders(self):
        self.assertEqual(set(recipe.PINS),{"arsivler","tarif"})
        self.assertEqual(set(recipe.PINS["arsivler"]),{"mpfb.zip","face.zip","system.zip"})
        self.assertEqual(set(recipe.OUTPUTS),{"karakter.blend","karakter.glb"})
        stages={"arsivler":{"test.zip":b"PK\x03\x04 sentetik veri"},
                "tarif":{"fixture.py":b"Bu yalniz veri; calistirilmaz."}}
        for group,rows in stages.items():
            (self.source/group).mkdir()
            for name,data in rows.items():(self.source/group/name).write_bytes(data)
        pins={group:{name:recipe.Pin(recipe.digest(data),128) for name,data in rows.items()} for group,rows in stages.items()}
        with patch.object(recipe,"PINS",pins):
            before=recipe.collect_sources(self.source)
            (self.source/"arsivler/fazladan.txt").write_text("Bu dosyaya izin verilmedi.")
            with self.assertRaisesRegex(ValueError,"izin listesi"):
                recipe.collect_sources(self.source)
            (self.source/"arsivler/fazladan.txt").unlink()
            (self.source/"tarif/fixture.py").write_bytes(b"Exact same location, different bytes.")
            with self.assertRaisesRegex(ValueError,"sabit kaynak izi"):
                recipe.collect_sources(self.source)
            (self.source/"tarif/fixture.py").write_bytes(stages["tarif"]["fixture.py"])
            self.assertEqual(before,recipe.collect_sources(self.source))

    def test_link_and_tree_alias_rejected(self):
        data=self.source/"data.bin"
        data.write_bytes(b"original")
        alias=self.root/"other"
        if os.name!="nt":
            alias.symlink_to(data)
            with self.assertRaisesRegex(ValueError,"tek bağlantılı"):
                recipe.open_regular(alias,100)
            alias.unlink()
            os.link(data,alias)
            with self.assertRaisesRegex(ValueError,"tek bağlantılı"):
                recipe.open_regular(data,100)
            alias.unlink()
            alias.symlink_to(self.source,target_is_directory=True)
            with self.assertRaisesRegex(ValueError,"bağlantı"):
                recipe.open_regular(alias/data.name,100)
        sub=self.source/"ayrik"
        sub.mkdir()
        with self.assertRaisesRegex(ValueError,"farklı klasör"):
            recipe.inspect(self.narrative,recipe.ACTOR,self.source,sub)

    def test_file_limits_normal_before_reads(self):
        big=self.source/"uzun.bin"
        big.write_bytes(b"n"*200)
        with self.assertRaisesRegex(ValueError,"izinli boyutta"):
            recipe.open_regular(big,199)
        empty=self.source/"bos.bin"
        empty.touch()
        with self.assertRaisesRegex(ValueError,"izinli boyutta"):
            recipe.open_regular(empty,128)
        if hasattr(os,"mkfifo"):
            fifo=self.source/"pipe"
            os.mkfifo(fifo)
            with self.assertRaisesRegex(ValueError,"normal"):
                recipe.open_regular(fifo,128)
        real,head,raw=recipe.open_regular(big,200,True)
        self.assertEqual((real["bayt"],real["sha256"],head,raw),(200,hashlib.sha256(raw).hexdigest(),b"n"*16,b"n"*200))

    def test_profile_does_not_infer_actor_or_accept_more_than_one(self):
        with patch.object(recipe,"collect_sources",return_value={}) as sources,             patch.object(recipe,"collect_outputs",return_value=({},{})):
            good=recipe.inspect(self.narrative,recipe.ACTOR,self.source,self.output)
            self.assertEqual(good["oyku_sha256"],recipe.digest(self.narrative.read_bytes()))
            sources.reset_mock()
            with self.assertRaisesRegex(ValueError,"yalnız özgün"):
                recipe.inspect(self.narrative,"farkli",self.source,self.output)
            doc=story()
            doc["characters"].append({**doc["characters"][0],"id":"ikinci","name":"Başka kişi"})
            self.narrative.write_bytes(recipe.encode(doc))
            with self.assertRaisesRegex(ValueError,"seçilen tek karakter"):
                recipe.inspect(self.narrative,recipe.ACTOR,self.source,self.output)
            doc=story()
            doc["characters"][0]["name"]="Başka kişi"
            self.narrative.write_bytes(recipe.encode(doc))
            with self.assertRaisesRegex(ValueError,"seçilen tek karakter"):
                recipe.inspect(self.narrative,recipe.ACTOR,self.source,self.output)
            sources.assert_not_called()

    def test_exact_canonical_approval_and_wrong_schema(self):
        manifest={"surum":1,"profil":recipe.PROFILE,"karakter":recipe.ACTOR,"oyku_sha256":"a"*64,
                  "kaynaklar":{},"ciktilar":{},"sahne":{}}
        file=self.root/"damga.json"
        raw=recipe.encode(manifest)
        file.write_bytes(raw)
        self.assertEqual(recipe.read_approval(file,recipe.digest(raw)),(raw,manifest))
        for bad,expected in (
            (raw+b" ","sabit ve kanonik"),
            (b'{"surum":1,'+raw[1:],"yinelenen"),
            (recipe.encode({**manifest,"komut":"yasak"}),"sabit ve kanonik"),
            (recipe.encode({**manifest,"surum":True}),"sabit ve kanonik"),
            (b"\xff","UTF-8"),
        ):
            file.write_bytes(bad)
            with self.assertRaisesRegex(ValueError,expected):
                recipe.read_approval(file,recipe.digest(bad))
        file.write_bytes(raw)
        with self.assertRaisesRegex(ValueError,"kesin dosya baytlarıyla"):
            recipe.read_approval(file,"f"*64)

    def test_sparse_editable_shape_uses_actual_binary(self):
        b=struct.pack("<3H3f",1,2,4,0.,.1,.2)
        doc={"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":6},
                            {"buffer":0,"byteOffset":6,"byteLength":12}],
             "images":[],"accessors":[{"count":5,"componentType":5126,"type":"SCALAR",
               "sparse":{"count":3,"indices":{"bufferView":0,"componentType":5123},"values":{"bufferView":1}}}]}
        recipe.binary_access(doc,memoryview(b))
        malformed=struct.pack("<3H3f",1,4,2,0.,.1,.2)
        with self.assertRaisesRegex(ValueError,"sırasız"):
            recipe.binary_access(doc,memoryview(malformed))
        outside=struct.pack("<3H3f",0,2,5,0.,.1,.2)
        with self.assertRaisesRegex(ValueError,"olmayan bir gerçek"):
            recipe.binary_access(doc,memoryview(outside))
        doc["bufferViews"][1]["byteLength"]=11
        with self.assertRaisesRegex(ValueError,"ikili veri sınırı"):
            recipe.binary_access(doc,memoryview(b))

    def test_browser_projection_requires_separate_png_identity_and_dimensions(self):
        def chunk(name,data):
            return struct.pack(">I",len(data))+name+data+struct.pack(">I",zlib.crc32(name+data)&0xffffffff)
        png_header=b"\x89PNG\r\n\x1a\n"
        ihdr=chunk(b"IHDR",struct.pack(">IIBBBBB",2,1,8,2,0,0,0))
        idat=chunk(b"IDAT",zlib.compress(bytes((0,124,111,135,100,150,180))))
        iend=chunk(b"IEND",b"")
        raw=png_header+ihdr+idat+iend
        exact=self.root/"karakter.png"
        exact.write_bytes(raw)
        outputs={name:{"bayt":20,"sha256":"a"*64} for name in recipe.OUTPUTS}
        native={"karakter":recipe.ACTOR,"oyku_sha256":"b"*64,"ciktilar":outputs}
        visual=recipe.browser_receipt(native,exact,recipe.digest(raw))
        self.assertEqual(visual,{"surum":1,"profil":"tek-karakter-yerel-teslim-1","karakter":"derin-kurgu",
            "oyku_sha256":"b"*64,"dosyalar":{
                "blend":{"dosya":"karakter.blend",**outputs["karakter.blend"]},
                "glb":{"dosya":"karakter.glb",**outputs["karakter.glb"]},
                "goruntu":{"dosya":"karakter.png","bayt":len(raw),"sha256":recipe.digest(raw),"genislik":2,"yukseklik":1}}})
        with self.assertRaisesRegex(ValueError,"ayrı inceleme izi"):
            recipe.browser_receipt(native,exact,"b"*64)
        with self.assertRaisesRegex(ValueError,"sabit adlı"):
            recipe.browser_receipt(native,self.root/"baska.png",recipe.digest(raw))
        for ancillary in (
            chunk(b"tEXt",b"file\0private"),
            chunk(b"acTL",struct.pack(">II",1,0)),
            chunk(b"pHYs",b"x"*10),
            chunk(b"eXIf",b"private"),
        ):
            new=png_header+ihdr+ancillary+idat+iend
            exact.write_bytes(new)
            with self.assertRaisesRegex(ValueError,"özel üst veri"):
                recipe.browser_receipt(native,exact,recipe.digest(new))
        damaged=raw[:-1]+bytes([raw[-1]^1])
        exact.write_bytes(damaged)
        with self.assertRaisesRegex(ValueError,"CRC"):
            recipe.browser_receipt(native,exact,recipe.digest(damaged))

    def test_blender_container_checks_blocks_not_just_header(self):
        def chunk(name,data):
            return struct.pack("<4sI16x",name,len(data))+data
        start=b"BLENDER-v403"
        typed=[chunk(b"OB\0\0",b"fixture"),chunk(b"ME\0\0",b"fixture"),chunk(b"DNA1",b"SDNANAME")]
        end=chunk(b"ENDB",b"")
        recipe.blender_blocks(start+b"".join(typed)+end)
        for malformed,response in (
            (start+typed[0]+end,"düzenlenebilir bloklar eksik"),
            (start+b"".join(typed)+end+b"\n","düzenlenebilir bloklar eksik"),
            (start+b"".join(typed)+(end[:-1]),"sınır dışında"),
            (start+b"".join(typed)+typed[-1]+end,"düzenleme şeması"),
        ):
            with self.subTest(response=response),self.assertRaisesRegex(ValueError,response):
                recipe.blender_blocks(malformed)

    def test_output_scope_is_complete_and_closed(self):
        def chunk(name,payload):
            return struct.pack("<4sI16x",name,len(payload))+payload
        blend=b"BLENDER-v403"+chunk(b"OB\0\0",b"fixture")+chunk(b"ME\0\0",b"fixture")+chunk(b"DNA1",b"SDNANAME")+chunk(b"ENDB",b"")
        (self.output/"karakter.blend").write_bytes(blend)
        with self.assertRaisesRegex(ValueError,"eksik"):
            recipe.collect_outputs(self.output)
        (self.output/"karakter.glb").write_bytes(b"stub")
        with self.assertRaises(recipe.StoryExportError):
            recipe.collect_outputs(self.output)
        (self.output/"uygulanmayan.png").write_bytes(b"stub")
        with self.assertRaisesRegex(ValueError,"izin listesi"):
            recipe.collect_outputs(self.output)
