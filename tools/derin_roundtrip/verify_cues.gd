extends SceneTree

var control_meshes: Dictionary = {}
var rest: Dictionary = {}
var players: Array[AnimationPlayer] = []

func list_nodes(node: Node, report: Dictionary) -> void:
    if node is Skeleton3D:
        report["bones"] += node.get_bone_count()
    if node is AnimationPlayer:
        report["animations"].append_array(node.get_animation_list())
        players.append(node)
    if node is MeshInstance3D and node.mesh is ArrayMesh:
        for i in range(node.mesh.get_blend_shape_count()):
            var name := str(node.mesh.get_blend_shape_name(i))
            if not control_meshes.has(name):
                control_meshes[name] = []
            control_meshes[name].append([node, i])
            rest[[node.get_instance_id(), i]] = node.get_blend_shape_value(i)
    for child in node.get_children():
        list_nodes(child, report)

func set_control(name: String, value: float) -> bool:
    if not control_meshes.has(name) or not is_finite(value) or value < 0.0 or value > 1.0:
        return false
    for target in control_meshes[name]:
        target[0].set_blend_shape_value(target[1], value)
        if not is_equal_approx(target[0].get_blend_shape_value(target[1]), value):
            return false
    return true

func baked_positions(node: MeshInstance3D) -> PackedVector3Array:
    var baked := node.bake_mesh_from_current_blend_shape_mix()
    var result := PackedVector3Array()
    if baked != null:
        for i in range(baked.get_surface_count()):
            result.append_array(baked.surface_get_arrays(i)[Mesh.ARRAY_VERTEX])
    return result

func difference(a: PackedVector3Array, b: PackedVector3Array) -> Dictionary:
    var vertices := 0
    var peak := 0.0
    if a.is_empty() or a.size() != b.size():
        return {"vertices_changed": 0, "max_change_mm": 0.0, "valid": false}
    for i in range(a.size()):
        var d := a[i].distance_to(b[i])
        if d > 0.0000001:
            vertices += 1
            peak = maxf(peak, d)
    return {"vertices_changed": vertices, "max_change_mm": peak * 1000.0, "valid": true}

func _initialize() -> void:
    run.call_deferred()

func run() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 1:
        printerr("Expected absolute path of a GLB")
        quit(2)
        return
    var g := GLTFDocument.new()
    var s := GLTFState.new()
    var status := g.append_from_file(args[0], s)
    if status != OK:
        printerr("Cannot open GLB: ", status)
        quit(1)
        return
    var root := g.generate_scene(s)
    if root == null:
        printerr("GLB did not produce a scene")
        quit(1)
        return
    get_root().add_child(root)
    var report := {"bones": 0, "animations": []}
    list_nodes(root, report)
    report["controls"] = control_meshes.keys()
    if not control_meshes.has("auraOptionalIndependentLipClose"):
        print(JSON.stringify(report))
        root.free()
        quit(1)
        return
    var face: MeshInstance3D = control_meshes["auraOptionalIndependentLipClose"][0][0]
    var neutral := baked_positions(face)
    var jaw_found := set_control("jawOpen", .63)
    var jaw := baked_positions(face)
    var lip_found := set_control("auraOptionalIndependentLipClose", .42)
    var both := baked_positions(face)
    # Change one channel without overwriting the other.
    if jaw_found:
        for target in control_meshes["jawOpen"]:
            jaw_found = jaw_found and is_equal_approx(target[0].get_blend_shape_value(target[1]), .63)
    for name in control_meshes.keys():
        for target in control_meshes[name]:
            var value: float = rest[[target[0].get_instance_id(), target[1]]]
            target[0].set_blend_shape_value(target[1], value)
    report["jaw_geometry"] = difference(neutral,jaw)
    report["lip_over_jaw_geometry"] = difference(jaw,both)
    report["restored_geometry"] = difference(neutral,baked_positions(face))
    report["jaw_independent"] = jaw_found
    report["lip_control"] = lip_found
    var mouth_frames := []
    for player in players:
        for clip_name in player.get_animation_list():
            if clip_name == "RESET":
                continue
            var clip := player.get_animation(clip_name)
            if clip.length < .7:
                continue
            player.play(clip_name)
            for ratio in [0.0, .23, .43, .69, .99999]:
                player.seek(clip.length * ratio, true)
                var jaw_target: Array = control_meshes["jawOpen"][0]
                var lip_target: Array = control_meshes["auraOptionalIndependentLipClose"][0]
                mouth_frames.append({
                    "seconds": clip.length * ratio,
                    "jaw": jaw_target[0].get_blend_shape_value(jaw_target[1]),
                    "lip": lip_target[0].get_blend_shape_value(lip_target[1]),
                    "geometry": difference(neutral,baked_positions(face)),
                })
    report["timed_mouth_frames"] = mouth_frames
    report["synthetic_control_values_only"] = true
    var playback := false
    if mouth_frames.size() == 5:
        playback = (mouth_frames[0]["geometry"]["vertices_changed"] == 0
            and mouth_frames[1]["jaw"] > .3 and mouth_frames[1]["lip"] < .05
            and mouth_frames[2]["jaw"] > .3 and mouth_frames[2]["lip"] > .2
            and mouth_frames[2]["geometry"]["vertices_changed"] > 0
            and mouth_frames[4]["jaw"] < .01 and mouth_frames[4]["lip"] < .01)
    report["diagnostic_timeline_playback"] = playback
    print(JSON.stringify(report))
    root.free()
    quit(0 if playback and jaw_found and lip_found and report["bones"] > 0 and report["jaw_geometry"]["vertices_changed"] > 0 and report["lip_over_jaw_geometry"]["vertices_changed"] > 0 and report["restored_geometry"]["valid"] and report["restored_geometry"]["vertices_changed"] == 0 else 1)
