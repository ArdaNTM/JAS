extends SceneTree
# Stock GLTFDocument, only a named exact verified GLB staged by native harness.
const FACE: Array[String] = [
    "cheekSquintLeft","cheekSquintRight","eyeBlinkLeft","eyeBlinkRight",
    "jawOpen","mouthSmileLeft","mouthSmileRight",
]

func branch(node: Node) -> Array[Node]:
    var seen: Array[Node] = [node]
    var cursor := 0
    while cursor < seen.size():
        for child in seen[cursor].get_children():
            seen.append(child)
        cursor += 1
    return seen

func inspect(root_node: Node3D) -> Dictionary:
    var rigs: Array[Skeleton3D] = []
    var meshes: Array[MeshInstance3D] = []
    var body: MeshInstance3D = null
    for node in branch(root_node):
        if node is Skeleton3D:
            rigs.append(node)
        if node is MeshInstance3D:
            meshes.append(node)
            if node.mesh != null and node.get_blend_shape_count()==FACE.size():
                if body != null:
                    return {}
                body=node
    if rigs.size()!=1 or rigs[0].get_bone_count()!=53 or meshes.size()!=9 or body==null:
        return {}
    var skeleton:=rigs[0]
    var bone_names: Array[String] = []
    for i in skeleton.get_bone_count():
        bone_names.append(skeleton.get_bone_name(i))
    bone_names.sort()
    var total_vertices:=0
    for item in meshes:
        if item.mesh==null or not item.mesh is ArrayMesh or item.skin==null or item.skin.get_bind_count()!=53             or item.get_node_or_null(item.skeleton)!=skeleton:
            return {}
        for surface in item.mesh.get_surface_count():
            var positions: PackedVector3Array = item.mesh.surface_get_arrays(surface)[Mesh.ARRAY_VERTEX]
            var joints: PackedInt32Array = item.mesh.surface_get_arrays(surface)[Mesh.ARRAY_BONES]
            var weights: PackedFloat32Array = item.mesh.surface_get_arrays(surface)[Mesh.ARRAY_WEIGHTS]
            if positions.size()<3 or joints.size()!=weights.size() or joints.size()<positions.size()*4:
                return {}
            total_vertices+=positions.size()
    var colors: Material = body.mesh.surface_get_material(0)
    if not colors is StandardMaterial3D or colors.albedo_texture==null or not colors.normal_enabled         or colors.normal_texture==null or colors.roughness_texture==null:
        return {}
    var base: PackedVector3Array = body.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
    var faces: Array = body.mesh.surface_get_blend_shape_arrays(0)
    var motion: Dictionary = {}
    if faces.size()!=FACE.size():
        return {}
    for i in body.get_blend_shape_count():
        var name:=String(body.mesh.get_blend_shape_name(i))
        if not FACE.has(name) or motion.has(name):
            return {}
        var target: PackedVector3Array = faces[i][Mesh.ARRAY_VERTEX]
        if target.size()!=base.size():
            return {}
        var altered:=0
        var strength:=0.0
        var relative:bool=body.mesh.blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
        for j in target.size():
            var delta:Vector3=target[j] if relative else target[j]-base[j]
            if not delta.is_finite():
                return {}
            if delta.length_squared()>.0000000001:
                altered+=1
                strength=maxf(strength,delta.length())
        if altered<20 or strength<.0003:
            return {}
        body.set_blend_shape_value(i,.35)
        if not is_equal_approx(body.get_blend_shape_value(i),.35):
            return {}
        body.set_blend_shape_value(i,0.)
        motion[name]=[altered,strength]
    return {"kemikler":bone_names,"ag_sayisi":meshes.size(),"nokta_kayitlari":total_vertices,"mimik":motion}

func run(args: PackedStringArray) -> bool:
    if args.size()!=2 or args[0].get_file()!="karakter.glb":
        return false
    var folder:String=args[1]
    var state:=GLTFState.new()
    var importer:=GLTFDocument.new()
    if importer.append_from_file(args[0],state)!=OK:
        return false
    var scene:=importer.generate_scene(state) as Node3D
    if scene==null:
        return false
    root.add_child(scene)
    var first:=inspect(scene)
    if first.is_empty():
        print("Onaylı GLB için yerel ilk açılış denetimi başarısız.")
        return false
    var packed:=PackedScene.new()
    if packed.pack(scene)!=OK or ResourceSaver.save(packed,folder.path_join("karakter.tscn"))!=OK:
        return false
    scene.free()
    var new_pack := ResourceLoader.load(folder.path_join("karakter.tscn"), "PackedScene",ResourceLoader.CACHE_MODE_IGNORE) as PackedScene
    if new_pack==null:
        return false
    var reopened:=new_pack.instantiate() as Node3D
    root.add_child(reopened)
    var again:=inspect(reopened)
    if first!=again:
        print("Yeniden açılan kayıt onaylı GLB iskeleti ve mimiklerle eşleşmedi.")
        return false
    var report:=FileAccess.open(folder.path_join("godot-yerel-kanit.json"),FileAccess.WRITE)
    if report==null:
        return false
    report.store_string(JSON.stringify(again)+"\n")
    report.close()
    print("AURA_ONE_RECIPE_OFFLINE_GODOT_OK: ",again["ag_sayisi"]," ag, ",again["kemikler"].size()," kemik, ",again["mimik"].size()," mimik")
    return true

func _initialize() -> void:
    call_deferred("_start")

func _start() -> void:
    quit(0 if run(OS.get_cmdline_user_args()) else 2)
