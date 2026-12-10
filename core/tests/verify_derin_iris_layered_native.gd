extends SceneTree
# Read-only actual importer witness. It deliberately does not install an eye
# shader, activate a camera, save a scene, or open either source for writing.
const SOURCE := "de34edb5b08198d08a13a3bc7e70078030cfc56618f779e4837524105bf23ccc"
const RESULT := "1564fa0b8f28a6a31dbbbfc6a520f7331418ec5fa7424b1a343b62737fa268d9"
const SOURCE_BYTES := 30608212
const RESULT_BYTES := 31377704
const ORIGINAL_EYE := "Derin • düzenlenebilir insan anatomisi.high-poly"
const IRIS := "Derin • düzenlenebilir iris stroma"
const SHELL := "AURA_CORNEA_COMPAT_OPT_IN"

func _initialize() -> void:
    compare.call_deferred()

func fail(reason: String) -> void:
    printerr(reason)
    quit(3)

func read_exact(path: String, pin: String, length: int) -> PackedByteArray:
    var file := FileAccess.open(path, FileAccess.READ)
    if not file or file.get_length() != length:
        return PackedByteArray()
    var bytes := file.get_buffer(length)
    var hash := HashingContext.new()
    if bytes.size() != length or hash.start(HashingContext.HASH_SHA256) != OK or hash.update(bytes) != OK:
        return PackedByteArray()
    return bytes if hash.finish().hex_encode() == pin else PackedByteArray()

func material_of(mesh: MeshInstance3D, surface: int) -> StandardMaterial3D:
    return mesh.mesh.surface_get_material(surface) as StandardMaterial3D

func vertex(arrays: Array, index: int) -> Array:
    var a: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
    var n: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
    var uv: PackedVector2Array = arrays[Mesh.ARRAY_TEX_UV]
    var joints: PackedInt32Array = arrays[Mesh.ARRAY_BONES]
    var weights: PackedFloat32Array = arrays[Mesh.ARRAY_WEIGHTS]
    var tans: PackedFloat32Array = arrays[Mesh.ARRAY_TANGENT]
    if not (index >= 0 and index < a.size() and index < n.size() and index < uv.size() and
            4*index+3 < joints.size() and 4*index+3 < weights.size() and 4*index+3 < tans.size()):
        return []
    return [a[index], n[index], uv[index], joints.slice(4*index,4*index+4),
            weights.slice(4*index,4*index+4), tans.slice(4*index,4*index+4)]

func face_inventory(mesh: MeshInstance3D, surface: int, expected: int, faces: Dictionary) -> bool:
    var arrays := mesh.mesh.surface_get_arrays(surface)
    var indices: PackedInt32Array = arrays[Mesh.ARRAY_INDEX]
    if indices.size() != expected * 3:
        return false
    for i in range(0, indices.size(), 3):
        var a := vertex(arrays, indices[i])
        var b := vertex(arrays, indices[i+1])
        var c := vertex(arrays, indices[i+2])
        if a.is_empty() or b.is_empty() or c.is_empty():
            return false
        # The hash is only used as a bucket for this native comparison. This
        # preserves triangle winding and every UV, tangent, bone and weight.
        var key := Marshalls.raw_to_base64(var_to_bytes([a,b,c]))
        faces[key] = faces.get(key, 0) + 1
    return true

func scene(bytes: PackedByteArray) -> Node:
    var document := GLTFDocument.new()
    var state := GLTFState.new()
    if document.append_from_buffer(bytes, "", state) != OK:
        return null
    return document.generate_scene(state)

func inventory(actor: Node, updated: bool) -> Dictionary:
    var rigs := actor.find_children("*","Skeleton3D",true,false)
    var meshes := actor.find_children("*","MeshInstance3D",true,false)
    if rigs.size() != 1 or meshes.size() != 9:
        return {}
    var rig := rigs[0] as Skeleton3D
    if not rig or rig.get_bone_count() != 53:
        return {}
    var bones: Array = []
    for i in rig.get_bone_count():
        bones.append([rig.get_bone_name(i),rig.get_bone_parent(i),rig.get_bone_rest(i),rig.get_bone_pose(i)])
    var mods: Dictionary = {}
    var faces: Dictionary = {}
    var eye_count := 0
    var names: Dictionary = {}
    var max_morphs := 0
    for child in meshes:
        var mesh := child as MeshInstance3D
        if not mesh.mesh or names.has(mesh.name):
            return {}
        names[mesh.name] = true
        var mat := material_of(mesh,0)
        if not mat:
            return {}
        var bindings: Array = []
        if mesh.skin:
            for i in mesh.skin.get_bind_count():
                bindings.append([mesh.skin.get_bind_name(i),mesh.skin.get_bind_bone(i),mesh.skin.get_bind_pose(i)])
        var skeleton := [mesh.transform, String(mesh.skeleton), bindings]
        if mat.resource_name in [ORIGINAL_EYE, IRIS]:
            eye_count += 1
            if mesh.get_blend_shape_count() != 0:
                return {}
            if not updated:
                if mesh.mesh.get_surface_count() != 1 or mat.resource_name != ORIGINAL_EYE:
                    return {}
                if not face_inventory(mesh,0,2040,faces):
                    return {}
            else:
                if mesh.mesh.get_surface_count() != 2 or mat.resource_name != IRIS:
                    return {}
                var top := material_of(mesh,1)
                if (not mat.albedo_texture or not mat.normal_texture or not mat.roughness_texture or
                    mat.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED or not top or
                    top.resource_name != SHELL or top.albedo_color.a != 0. or top.refraction_enabled or
                    top.transparency == BaseMaterial3D.TRANSPARENCY_DISABLED):
                    return {}
                if not face_inventory(mesh,0,1060,faces) or not face_inventory(mesh,1,980,faces):
                    return {}
            mods["eye"] = skeleton
        else:
            if mesh.mesh.get_surface_count() != 1 or not mat.albedo_texture:
                return {}
            var morphs: Array = []
            max_morphs = maxi(max_morphs,mesh.get_blend_shape_count())
            for i in mesh.get_blend_shape_count():
                morphs.append([mesh.mesh.get_blend_shape_name(i),mesh.get_blend_shape_value(i)])
            mods[String(mesh.name)] = [skeleton, mat.resource_name, mat.transparency, mat.albedo_color,
                mat.roughness, mat.metallic, mat.albedo_texture.get_image().get_data(),
                mesh.mesh.surface_get_arrays(0), mesh.mesh.surface_get_blend_shape_arrays(0), morphs]
    if eye_count != 1 or max_morphs != 7:
        return {}
    return {"bones":bones, "meshes":mods, "faces":faces}

func inspect(bytes: PackedByteArray, updated: bool) -> Dictionary:
    var actor := scene(bytes)
    if not is_instance_valid(actor):
        return {}
    var proof := inventory(actor,updated)
    actor.free()
    return proof

func compare() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 2:
        fail("İki sabit yerel göz denemesi girdisi gerekli.")
        return
    var initial := read_exact(args[0],SOURCE,SOURCE_BYTES)
    var changed := read_exact(args[1],RESULT,RESULT_BYTES)
    if initial.is_empty() or changed.is_empty():
        fail("Onaylı kaynak veya deneme izi farklı.")
        return
    var a := inspect(initial,false)
    var b := inspect(changed,true)
    if a.is_empty() or b.is_empty() or a != b:
        fail("Godot aktarmasında kemik, yüzey, morf veya göz bağlantısı eşleşmedi.")
        return
    print(JSON.stringify({"kemik":53,"ag":9,"mimik":7,"iris_ucgenleri":1060,"kornea_ucgenleri":980,
        "kornea_pasif":true,"gorsel_kabul":false}))
    quit()
