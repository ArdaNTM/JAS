extends SceneTree
# Closed output from our first-party Blender script, never user-supplied meshes.

func _initialize() -> void:
    run.call_deferred()

func fail(reason: String) -> void:
    printerr("Yerel defter ithalatı: ",reason)
    quit(3)

func verify_nodes(node: Node, parts: Dictionary) -> bool:
    if node.get_script()!=null or (not node is Node3D):return false
    if node.name in ["GozlemDefteri","DefterKapagi","GorunenDefterSayfalari","DefterSehpasi"]:
        if parts.has(node.name):return false
        parts[node.name]=node
    if node is MeshInstance3D:
        parts["meshes"]=parts.get("meshes",0)+1
        if not node.mesh is ArrayMesh or node.mesh.get_surface_count()<1:return false
    for child in node.get_children():
        if not verify_nodes(child,parts):return false
    return true

func assign_owner(node: Node,top: Node) -> void:
    for child in node.get_children():
        child.owner=top
        assign_owner(child,top)

func run() -> void:
    var args:=OS.get_cmdline_user_args()
    if args.size()!=1 or not args[0].is_valid_int() or not (int(args[0]) in range(1,7)):
        fail("Kapalı defter sayısı 1–6 olmalı.");return
    for i in range(1,int(args[0])+1):
        var token:="defter-%02d" % i
        var path:="res://dekor-kaynaklari/"+token+".glb"
        var raw:=FileAccess.get_file_as_bytes(path)
        if raw.size()<80 or raw.size()>650000 or raw.slice(0,4).get_string_from_ascii()!="glTF":
            fail("Üretim GLB sayfası yok veya izinli sınır dışı.");return
        var gltf:=GLTFDocument.new()
        var state:=GLTFState.new()
        if gltf.append_from_buffer(raw,"",state)!=OK:
            fail("Kendi üretim GLB'si açılamadı.");return
        var authored:=gltf.generate_scene(state)
        var verified:Dictionary={}
        if authored==null or not verify_nodes(authored,verified) or verified.get("meshes",0)<25             or not verified.has_all(["GozlemDefteri","DefterKapagi","GorunenDefterSayfalari","DefterSehpasi"]):
            if is_instance_valid(authored):authored.free()
            fail("Düzenlenebilir menteşe, ayrı kâğıt ve sehpa ağaçta yok.");return
        if verified["DefterKapagi"].get_parent()!=verified["GozlemDefteri"] or verified["DefterKapagi"].get_child_count()<4:
            authored.free()
            fail("Kapak alt parçaları bağımsız gerçek menteşeye bağlı değil.");return
        assign_owner(authored,authored)
        var scene:=PackedScene.new()
        if scene.pack(authored)!=OK or ResourceSaver.save(scene,"res://dekorlar/"+token+".tscn")!=OK:
            authored.free()
            fail("Ayrı düzenlenebilir yerel sahne kaydedilemedi.");return
        authored.free()
    print("AURA_GOZLEM_DEFTERI_IMPORT_OK: ",args[0])
    quit()
