extends SceneTree

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA hareket: ", reason)
    quit(3)

func verify() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size() != 1:
        fail("Hareket test planının dosya yolu gerekli.")
        return
    var json = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
    if not json is Dictionary:
        fail("Hareket planı okunamadı.")
        return
    var scene := load("res://karakterler/" + str(json["karakter"]) + ".tscn") as PackedScene
    if not scene:
        fail("Karakter sahnesi açılamadı.")
        return
    var person := scene.instantiate()
    root.add_child(person)
    var skels := person.find_children("*","Skeleton3D",true,false)
    var players := person.find_children("*","AnimationPlayer",true,false)
    if skels.size() != 1 or players.size() != 1:
        fail("Düzenlenebilir iskelet veya animasyon oynatıcısı yok.")
        return
    var skeleton := skels[0] as Skeleton3D
    var player := players[0] as AnimationPlayer
    var clip := str(json["klip"])
    if not player.has_animation(clip):
        fail("Onaylı hareket klibi bulunamadı.")
        return
    var frames: Array = json["kareler"]
    var length := float(int(frames[-1]["kare"]) - 1) / 24.
    if absf(player.get_animation(clip).length - length) > .001:
        fail("Klip süresi Blender ana kareleriyle eşleşmiyor.")
        return
    player.play(clip)
    player.seek(0.,true)
    var rest: Array[Quaternion] = []
    for i in skeleton.get_bone_count():
        rest.append(skeleton.get_bone_pose_rotation(i))
    var largest := 0.
    for pose in frames:
        var time := float(int(pose["kare"])-1)/24.
        player.seek(time,true)
        for label in pose["kemikler"]:
            var index := skeleton.find_bone(label)
            if index < 0:
                fail("Kemik bulunamadı: " + label)
                return
            var angles: Array = pose["kemikler"][label]
            var q := Quaternion(Vector3.BACK,deg_to_rad(float(angles[2]))) * Quaternion(Vector3.UP,deg_to_rad(float(angles[1]))) * Quaternion(Vector3.RIGHT,deg_to_rad(float(angles[0])))
            var expected := Quaternion.IDENTITY.angle_to(q)
            var found := rest[index].angle_to(skeleton.get_bone_pose_rotation(index))
            if absf(expected-found) > .054:
                fail("Godot açısı eşleşmedi: %s @ %.3f (%.4f, %.4f)." % [label,time,expected,found])
                return
            largest=maxf(largest,found)
    if largest < .3:
        fail("Gerçek kemik hareketi ölçülmedi.")
        return
    print("PASS Godot: %d authored poses, exported editable %s animation, maximum bone rotation %.1f degrees." % [
        frames.size(),clip,rad_to_deg(largest)])
    person.free()
    quit(0)
