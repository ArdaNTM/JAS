extends SceneTree

const FINISH := {"kanvas":Vector2(.82,.89),"kece":Vector2(.96,.96),"mumlu-kumas":Vector2(.56,.71)}
const STITCHES := {"yalin":0,"cift-dikis":2,"baklava":4}
const CUTS := {"saha-ceketi":"Saha ceketi","atolye-onlugu":"Atölye önlüğü","gozlem-pelerini":"Gözlem pelerini"}

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA kıyafet: ",reason)
    quit(3)

func near(a: Color, b: Color) -> bool:
    return absf(a.r-b.r)+absf(a.g-b.g)+absf(a.b-b.b)<.008

func verify() -> void:
    var args := OS.get_cmdline_user_args()
    if args.size()!=1:
        fail("Kıyafet deneme planı gerekli."); return
    var json = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
    if not json is Dictionary:
        fail("Kıyafet deneme planı okunamadı."); return
    var count := 0
    var pins := 0
    for row in json["kiyafetler"]:
        var scene := load("res://karakterler/"+str(row["karakter"])+".tscn") as PackedScene
        if not scene:
            fail("Karakter sahnesi eksik: "+str(row["karakter"])); return
        var person := scene.instantiate()
        root.add_child(person)
        var skels := person.find_children("*","Skeleton3D",true,false)
        var players := person.find_children("*","AnimationPlayer",true,false)
        if skels.size()!=1 or players.size()!=1:
            fail("Karakter animasyonu eksik."); return
        var rig := skels[0] as Skeleton3D
        var player := players[0] as AnimationPlayer
        var expected: Vector2 = FINISH[row["kumas"]]
        var pigment := Color.html(str(row["ana_renk"]))
        var accent := Color.html(str(row["ayrinti_rengi"]))
        var main := 0
        var stripe_count := 0
        var backing_count := 0
        for child in person.find_children("*","MeshInstance3D",true,false):
            var mesh := child as MeshInstance3D
            var name := str(mesh.name)
            var outer := name.begins_with(CUTS[row["kiyafet"]])
            var pattern := name.begins_with("Öykü dikişi")
            if not outer and not pattern:
                continue
            var under := pattern and "dokuma zemin" in name
            if mesh.mesh.get_surface_count()!=1 or not mesh.skin:
                fail("Ayrı kıyafet yüzeyi ve kemik ağırlıkları bekleniyordu: "+name); return
            var surface := mesh.mesh.surface_get_arrays(0)
            if surface[Mesh.ARRAY_WEIGHTS].is_empty():
                fail("Kumaşın gerçek skin ağırlıkları eksik."); return
            var mat := mesh.mesh.surface_get_material(0) as StandardMaterial3D
            if not mat or mat.metallic>.002:
                fail("Mat kumaş yüzeyi bulunamadı."); return
            var is_trim := pattern and not under
            var expected_color := accent if is_trim else pigment
            var expected_rough := expected.y if is_trim else expected.x
            if not near(mat.albedo_color,expected_color) or absf(mat.roughness-expected_rough)>.002:
                fail("Motor kumaş yüzeyi değişti: "+name+" "+str(mat.albedo_color)+" != "+str(expected_color)); return
            if outer:
                main+=1
            if under:
                backing_count+=1
            elif pattern:
                stripe_count+=1
        if main!=1 or stripe_count!=STITCHES[row["desen"]] or backing_count!=(0 if row["desen"]=="yalin" else 1):
            fail("Kesim veya ayrı dikiş parçaları eksik: "+str(row["karakter"])); return
        var torso := rig.find_bone("govde")
        if torso<0 or not player.has_animation("Bekleme"):
            fail("Kostümün gövde bağlantısı veya gerçek klibi eksik."); return
        player.play("Bekleme")
        player.seek(.06,true)
        var rest := rig.get_bone_pose_rotation(torso)
        player.seek(.95,true)
        if rest.angle_to(rig.get_bone_pose_rotation(torso))<.035:
            fail("Gövde klibinde hareket ölçülmedi."); return
        count+=main
        pins+=stripe_count
        person.free()
    print("PASS Godot costume review: ",count," actor garments, ",pins," separate skinned decorative stitches, exact authored pigment/finish and torso animation.")
    quit()
