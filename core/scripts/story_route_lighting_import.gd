extends SceneTree
# Standard native KHR light importer; only fresh local Blender output.
const ROUTE=preload("res://review.gd")

func _initialize() -> void:
    run.call_deferred()

func fail(reason: String) -> void:
    printerr("Sahne ışığı ithalatı: ",reason)
    quit(3)

func run() -> void:
    var args:=OS.get_cmdline_user_args()
    if args.size()!=1 or not args[0].is_valid_int() or not (int(args[0]) in range(1,4)):
        fail("Işık düzeni sayısı 1–3 olmalı.");return
    # This file is written into the freshly-created native staging directory
    # by the first-party producer. Never use an asset filename from its JSON.
    var raw:=FileAccess.get_file_as_bytes("res://isik-kaynaklari/uretim-taslagi.json")
    if raw.is_empty() or raw.size()>12000:
        fail("Yerel ışık üretim girdisi eksik.");return
    var proposal:Variant=JSON.parse_string(raw.get_string_from_utf8())
    if not proposal is Dictionary or not proposal.get("mekanlar") is Array or proposal["mekanlar"].size()!=int(args[0]):
        fail("Kapalı ışık üretim girdisi eşleşmiyor.");return
    for i in proposal["mekanlar"].size():
        var token:="isik-%02d" % (i+1)
        var row:Variant=proposal["mekanlar"][i]
        if not row is Dictionary or row.get("kimlik")!=token or not row.get("isiklar") is Array:
            fail("Işık dosyasının adı oto üretilen adla eşleşmiyor.");return
        for phase in ["once","sonra"]:
            var name:=token+"-"+str(phase)
            var input:=FileAccess.open("res://isik-kaynaklari/"+name+".glb",FileAccess.READ)
            if input==null or input.get_length()>16384:
                fail("Gömülü normal ışık GLB dosyası yok.");return
            var packed:=ROUTE.unpack_story_lighting(input.get_buffer(input.get_length()),row["isiklar"],phase)
            if packed==null or ResourceSaver.save(packed,"res://isiklar/"+name+".tscn")!=OK:
                fail("Gerçek düzenlenebilir OmniLight3D sahnesi kaydedilemedi.");return
    print("AURA_SAHNE_ISIGI_IMPORT_OK: ",args[0])
    quit()
