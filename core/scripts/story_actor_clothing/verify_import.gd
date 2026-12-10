extends SceneTree
# Load only after the offline Python witness has validated both fixed SHA pins.
# This witness checks Godot's actual importer; it is not a GPU render/benchmark.
const SOURCE := "e9caf34b7294d3da7a7be23a7d1a83a82f3d9d818496c2b7670d087f526a664d"
const RESULT := "f3684b516cf5b6858c010ac33497713bd8fb2eaad06aa45d9c561600c8cd72c2"
const TARGETS := ["shoes04", "female_casualsuit02"]
const INPUT_LIMIT := 25025460

func _initialize() -> void:
    compare.call_deferred()

func fail(reason: String) -> void:
    printerr(reason)
    quit(3)

func read_exact(path: String, pin: String, length: int) -> PackedByteArray:
    var file := FileAccess.open(path, FileAccess.READ)
    if not file or file.get_length() != length or length > INPUT_LIMIT:
        return PackedByteArray()
    var bytes := file.get_buffer(length)
    var hash := HashingContext.new()
    if bytes.size() != length or hash.start(HashingContext.HASH_SHA256) != OK or hash.update(bytes) != OK:
        return PackedByteArray()
    return bytes if hash.finish().hex_encode() == pin else PackedByteArray()

func inventory(bytes: PackedByteArray) -> Dictionary:
    var document := GLTFDocument.new()
    var state := GLTFState.new()
    # Parse the exact pinned bytes in memory, not a second path lookup.
    if document.append_from_buffer(bytes, "", state) != OK:
        return {}
    var actor := document.generate_scene(state)
    if not is_instance_valid(actor):
        return {}
    var result := inspect_actor(actor)
    actor.free()
    return result

func inspect_actor(actor: Node) -> Dictionary:
    var rigs := actor.find_children("*", "Skeleton3D", true, false)
    var objects := actor.find_children("*", "MeshInstance3D", true, false)
    if rigs.size() != 1 or objects.size() != 9:
        return {}
    var rig := rigs[0] as Skeleton3D
    if not rig or rig.get_bone_count() != 53:
        return {}
    var bones: Array = []
    for i in rig.get_bone_count():
        bones.append([rig.get_bone_name(i), rig.get_bone_parent(i), rig.get_bone_rest(i),
            rig.get_bone_pose(i)])
    var surfaces: Dictionary = {}
    for object in objects:
        var mesh := object as MeshInstance3D
        if not mesh or not mesh.mesh or mesh.mesh.get_surface_count() != 1:
            return {}
        var mat := mesh.mesh.surface_get_material(0) as StandardMaterial3D
        if not mat or not mat.albedo_texture or surfaces.has(mat.resource_name):
            return {}
        var image := mat.albedo_texture.get_image()
        if not image or image.is_empty():
            return {}
        var binding: Array = []
        if mesh.skin:
            for i in mesh.skin.get_bind_count():
                binding.append([mesh.skin.get_bind_name(i), mesh.skin.get_bind_bone(i), mesh.skin.get_bind_pose(i)])
        var shape_weights: Array = []
        for i in mesh.get_blend_shape_count():
            shape_weights.append([mesh.mesh.get_blend_shape_name(i), mesh.get_blend_shape_value(i)])
        surfaces[mat.resource_name] = {
            "name": String(mesh.name),
            "transform": mesh.transform,
            "skeleton": String(mesh.skeleton),
            "material": [mat.cull_mode, mat.albedo_color, mat.roughness, mat.metallic],
            "arrays": mesh.mesh.surface_get_arrays(0),
            "blend_arrays": mesh.mesh.surface_get_blend_shape_arrays(0),
            "blend_weights": shape_weights,
            "binding": binding,
            "image": image.get_data(),
            "transparency": mat.transparency,
        }
    return {"bones": bones, "surfaces": surfaces}

func compare() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 2:
        fail("Başlangıç ve sonuç için iki yerel GLB yolu gerekli.")
        return
    var source_bytes := read_exact(args[0], SOURCE, 25025456)
    var result_bytes := read_exact(args[1], RESULT, 25025460)
    if source_bytes.is_empty() or result_bytes.is_empty():
        fail("Başlangıç ve sonuç için yalnız iki doğrulanmış GLB kullanılabilir.")
        return
    var a := inventory(source_bytes)
    var b := inventory(result_bytes)
    if a.is_empty() or b.is_empty() or a["bones"] != b["bones"] or a["surfaces"].keys() != b["surfaces"].keys():
        fail("Godot aktarmasında kemik, yüzey veya yüzey adı değişti.")
        return
    var changed: Array = []
    for id in a["surfaces"]:
        var first: Dictionary = a["surfaces"][id]
        var second: Dictionary = b["surfaces"][id]
        var prior := int(first["transparency"])
        var next := int(second["transparency"])
        first.erase("transparency")
        second.erase("transparency")
        if first != second:
            fail("Godot aktarmasında ağ, doku veya iskelet bağlantısı değişti: " + id)
            return
        if prior == next:
            continue
        if id.get_slice(".", id.get_slice_count(".") - 1) not in TARGETS:
            fail("Kapsam dışı malzeme: " + id)
            return
        if prior != BaseMaterial3D.TRANSPARENCY_ALPHA_DEPTH_PRE_PASS or next != BaseMaterial3D.TRANSPARENCY_DISABLED:
            fail("Beklenen saydamlık geçişi yok: " + id)
            return
        changed.append(id)
    if changed.size() != 2:
        fail("İki giysi yüzeyinin de yeni çizim kipi gerekli.")
        return
    print(JSON.stringify({"kemik": 53, "ag": 9, "degisen_yuzeyler": changed, "goruntu_uretilmedi": true}))
    quit()
