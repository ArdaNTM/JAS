extends SceneTree

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA pantolon: ", reason)
    quit(3)

func verify() -> void:
    var polished := 0
    var colors: Dictionary = {}
    for actor: String in ["duru","koral","ipek"]:
        var scene := load("res://karakterler/"+actor+".tscn") as PackedScene
        if not scene:
            fail("Karakter sahnesi eksik: "+actor)
            return
        var person := scene.instantiate()
        root.add_child(person)
        var skels := person.find_children("*","Skeleton3D",true,false)
        var players := person.find_children("*","AnimationPlayer",true,false)
        if skels.size()!=1 or players.size()!=1:
            fail("Karakter iskeleti veya oynatıcısı eksik.")
            return
        var player := players[0] as AnimationPlayer
        var skeleton := skels[0] as Skeleton3D
        var walk := player.get_animation("Adım")
        if not walk or walk.length<1.9:
            fail("Adım klibi eksik.")
            return
        var verified := 0
        for candidate in person.find_children("*","MeshInstance3D",true,false):
            var m := candidate as MeshInstance3D
            if not str(m.name).begins_with("Bacak"):
                continue
            if not m.skin or m.mesh.get_surface_count()!=3:
                fail("Pantolonun üç farklı yüzeyi veya skin verisi eksik.")
                return
            var tracks := 0
            for i in range(3):
                var surface := m.mesh.surface_get_arrays(i)
                var mat := m.mesh.surface_get_material(i) as StandardMaterial3D
                if not mat or mat.roughness<.69 or mat.metallic>.01 or surface[Mesh.ARRAY_WEIGHTS].is_empty():
                    fail("Kumaş malzemesi veya gerçek ağırlıklar bulunamadı.")
                    return
                var name := str(mat.resource_name)
                if "Dokuma" in name:
                    tracks+=1
                    colors[name]=mat.albedo_color
            if tracks!=1:
                fail("Dokuma yüzeyi bulunamadı.")
                return
            verified+=1
        if verified!=2:
            fail("Sağ ve sol pantolon ağı gerekli: "+actor+" "+str(verified))
            return
        var knee := skeleton.find_bone("altBacak.L")
        if knee<0:
            fail("Diz kemiği bulunamadı.")
            return
        player.play("Adım")
        player.seek(.06,true)
        var rest := skeleton.get_bone_pose_rotation(knee)
        player.seek(1.48,true)
        if rest.angle_to(skeleton.get_bone_pose_rotation(knee))<.38:
            fail("Diz gerçek klipte hareket etmiyor.")
            return
        polished+=verified
        person.free()
    if colors.size()!=3:
        fail("Üç farklı dokuma stili aktarılmadı.")
        return
    print("PASS Godot: ", polished, " skinned trouser meshes, three fabric styles, separate material surfaces and live knee tracks.")
    quit()
