extends SceneTree

const Staging = preload("res://staging.gd")
const Lights = preload("res://practical_lights.gd")
const Bench = preload("res://workbench.gd")
const Rack = preload("res://wall_rack.gd")
const Quest = preload("res://quest_route.gd")
const Gates = preload("res://quest_passages.gd")
const EarPigment = preload("res://ear_pigment.gd")

func _initialize() -> void:
    verify.call_deferred()

func reject(message: String):
    printerr("AURA Godot: ", message)
    quit(3)

func nodes_below(start: Node) -> Array[Node]:
    var nodes: Array[Node] = [start]
    var index := 0
    while index < nodes.size():
        nodes.append_array(nodes[index].get_children())
        index += 1
    return nodes

func load_scene(path: String) -> Node3D:
    var packed := ResourceLoader.load(path, "PackedScene", ResourceLoader.CACHE_MODE_IGNORE) as PackedScene
    return packed.instantiate() as Node3D if packed != null else null

func verify_character(row: Dictionary) -> bool:
    var person := load_scene("res://karakterler/" + row["id"] + ".tscn")
    if person == null:
        return false
    root.add_child(person)
    var skeleton: Skeleton3D = null
    var player: AnimationPlayer = null
    var face: MeshInstance3D = null
    for node in nodes_below(person):
        if node is Skeleton3D:
            skeleton = node
        if node is AnimationPlayer:
            player = node
        if node is MeshInstance3D and node.get_meta("extras", {}).get("aura_portrait_part") == "face":
            face = node
    var crafted:bool=row.get("face_craft","")=="ten-mimik-1"
    var valid := (skeleton != null and player != null and face != null
                  and face.get_blend_shape_count() == (3 if crafted else 1))
    if valid and crafted:
        var paint:=face.get_surface_override_material(0) as StandardMaterial3D
        valid=(paint!=null and paint.vertex_color_use_as_albedo
               and face.mesh.get_blend_shape_name(1)=="Yanak kaldırma"
               and face.mesh.get_blend_shape_name(2)=="Çene gerilimi")
    if valid:
        valid = EarPigment.verify_saved(person,crafted)
    if valid:
        for clip in row["clips"]:
            valid = valid and player.has_animation(clip)
    if valid:
        player.play("Selamlama")
        player.seek(0., true)
        var rotations: Array[Quaternion] = []
        for j in skeleton.get_bone_count():
            rotations.append(skeleton.get_bone_pose_rotation(j))
        player.seek(player.get_animation("Selamlama").length * 0.42, true)
        var moved := false
        for j in skeleton.get_bone_count():
            moved = moved or absf(rotations[j].dot(skeleton.get_bone_pose_rotation(j))) < 0.999
        face.set_blend_shape_value(0, 0.65)
        valid = moved and skeleton.get_bone_count() == int(row["bones"]) and is_equal_approx(face.get_blend_shape_value(0), 0.65)
    if valid and int(row["bones"]) == 36:
        player.play("Kavrama")
        player.seek(0., true)
        var opening: Dictionary = {}
        for j in skeleton.get_bone_count():
            var bone_name := skeleton.get_bone_name(j)
            if bone_name.ends_with("R") and (
                bone_name.begins_with("serce") or bone_name.begins_with("yuzuk") or
                bone_name.begins_with("orta") or bone_name.begins_with("isaret") or
                bone_name.begins_with("basparmak")
            ):
                opening[j] = skeleton.get_bone_pose_rotation(j)
        player.seek(player.get_animation("Kavrama").length * 0.6, true)
        var closed := 0
        for j in opening:
            if absf(opening[j].dot(skeleton.get_bone_pose_rotation(j))) < 0.999:
                closed += 1
        valid = opening.size() == 10 and closed >= 5
    person.free()
    return valid

func is_scene_mesh(node: Node, room: Node) -> bool:
    if not node is MeshInstance3D or node.mesh == null:
        return false
    var ancestor := node.get_parent()
    while ancestor != null and ancestor != room:
        if ancestor.has_meta("aura_spawned_character"):
            return false
        ancestor = ancestor.get_parent()
    return true

func verify_location(row: Dictionary) -> bool:
    var room := load_scene("res://mekanlar/" + row.get("scene_id",row["id"]) + ".tscn")
    if room == null:
        return false
    var seen: Dictionary = {}
    var mesh_count := 0
    var textured := false
    var valid := true
    for node in nodes_below(room):
        if node.has_meta("aura_spawned_character"):
            var key: String = node.get_meta("aura_spawned_character")
            var parent: Node = node.get_parent()
            var source: String = node.scene_file_path
            if (seen.has(key) or not row["cast"].has(key)
                or source != "res://karakterler/" + key + ".tscn"
                or parent.get_meta("extras", {}).get("aura_character_id") != key):
                valid = false
            seen[key] = true
        elif is_scene_mesh(node, room):
            mesh_count += 1
            for i in node.mesh.get_surface_count():
                var mat: Material = node.mesh.surface_get_material(i)
                if mat is StandardMaterial3D and mat.albedo_texture != null:
                    textured = true
    var staged_view:=Staging.inspect(room,row)
    valid = (valid and not staged_view.is_empty() and not Lights.inspect(room,row,true).is_empty()
             and not Bench.inspect(room,row).is_empty() and not Rack.inspect(room,row).is_empty() and not Quest.inspect(room,row).is_empty()
             and not Gates.inspect(room,row).is_empty())
    for shot in staged_view.get("shots",[]):
        valid = valid and Staging.packed_camera(shot)!=null
    room.free()
    return valid and seen.size() == row["cast"].size() and mesh_count >= 6 and (not row["textured"] or textured)

func verify_review(input: Dictionary) -> bool:
    var scene := load_scene("res://review.tscn")
    if scene == null:
        return false
    root.add_child(scene)
    var valid: bool = scene.active_room != null and scene.picker.item_count == input["locations"].size()
    if valid:
        for i in range(input["locations"].size()):
            # Exercise the actual connected user controls, not a second rendering implementation.
            scene.picker.select(i)
            scene.picker.item_selected.emit(i)
            var room: Node = scene.active_room
            if room == null or room.scene_file_path != "res://mekanlar/" + input["locations"][i].get("scene_id",input["locations"][i]["id"]) + ".tscn":
                valid = false
                break
            var clip_button: Button = null
            var rotate_button: Button = null
            for node in nodes_below(scene):
                if node is Button and node.text == "Selamlama":
                    clip_button = node
                if node is Button and node.text == "Sağa dön":
                    rotate_button = node
            if clip_button == null or rotate_button == null:
                valid = false
                break
            var before: Vector3 = scene.camera.position
            rotate_button.pressed.emit()
            clip_button.pressed.emit()
            var playing := 0
            for node in nodes_below(room):
                if node is AnimationPlayer and node.current_animation == "Selamlama":
                    playing += 1
            if before.is_equal_approx(scene.camera.position) or playing != input["locations"][i]["cast"].size():
                valid = false
                break
            if scene.cast_picker.item_count <= 1:
                continue
            before = scene.camera.position
            scene.cast_picker.select(1)
            scene.cast_picker.item_selected.emit(1)
            if before.is_equal_approx(scene.camera.position) or scene.timeline.editable:
                valid = false
                break
            clip_button.pressed.emit()
            if scene.active_players.size() != 1:
                valid = false
                break
            var actor: AnimationPlayer = scene.active_players[0]
            var duration := actor.get_animation("Selamlama").length
            scene.timeline.value = 0.60
            if (actor.is_playing() or absf(actor.current_animation_position - 0.60 * duration) > 0.02
                or scene.playback_button.text != "Sürdür"):
                valid = false
                break
            scene.playback_button.pressed.emit()
            if not actor.is_playing() or absf(actor.current_animation_position - 0.60 * duration) > 0.02:
                valid = false
                break
            if actor.has_animation("Kavrama"):
                if not scene.grip_button.visible or scene.grip_button.text != "Kavrama":
                    valid = false
                    break
                scene.grip_button.pressed.emit()
                if actor.current_animation != "Kavrama":
                    valid = false
                    break
            elif scene.grip_button.visible:
                valid = false
                break
    scene.free()
    return valid

func verify() -> void:
    var input = JSON.parse_string(FileAccess.get_file_as_string("res://aura-story.json"))
    for row in input["characters"]:
        if not verify_character(row):
            reject("Karakter yeniden açma, gerçek kemik pozu veya yüz şekli başarısız: " + row["id"])
            return
    for row in input["locations"]:
        if not verify_location(row):
            reject("Kaydedilen mekân, doku veya karakter yerleşimi yeniden açılamadı: " + row["id"])
            return
    if not verify_review(input):
        reject("Yerel sahne inceleyicisinde mekân, kamera veya animasyon denetimi başarısız.")
        return
    print("AURA_GODOT_OK: karakter, animasyon, yüz şekli, bağımsız mekân ve doku yeniden açıldı.")
    quit()
