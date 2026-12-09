extends SceneTree
# Read and operate on the stock portable Godot reviewer, never on a stub mesh.
const PROFILE:="kulak-kikirdak-1"
const MASK_20:=1 << 19
var failures:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(condition:bool,receipt:String)->void:
    if not condition:
        failures.append(receipt)
        printerr(receipt)

func picked(control:OptionButton,index:int)->void:
    control.select(index)
    control.item_selected.emit(index)

func find_actor(viewer:Node,actor_id:String)->int:
    for loc:int in viewer.data["locations"].size():
        viewer.show_location(loc)
        for option:int in viewer.cast_picker.item_count:
            if viewer.cast_picker.get_item_metadata(option)==actor_id:
                return option
    return -1

func capture(root_node:Node)->Dictionary:
    var snapshot:Dictionary={}
    for candidate in root_node.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        snapshot[mesh]=[mesh.mesh,mesh.material_override,mesh.skin,mesh.transform,mesh.layers]
    return snapshot

func matches(snapshot:Dictionary)->bool:
    for mesh in snapshot:
        if not is_instance_valid(mesh) or snapshot[mesh]!=[mesh.mesh,mesh.material_override,mesh.skin,mesh.transform,mesh.layers]:
            return false
    return true

func open_profile(viewer:Node,position:int,actor_id:String)->Node:
    if position<0:
        need(false,"Onaylı örnek kadroda "+actor_id+" eksik.")
        return null
    picked(viewer.cast_picker,position)
    var portrait:Node=viewer.portrait
    if portrait.trigger.disabled:
        need(false,"Gerçek seçili yüz Portreye yaklaş yoluyla açılamadı.")
        return null
    portrait.trigger.pressed.emit()
    return portrait

func study_original(viewer:Node,old:bool)->void:
    # Old onaylı v2 source, or another unselected character in the new output.
    var role:="ipek" if old else "su"
    var initial:=find_actor(viewer,role)
    var portrait:=open_profile(viewer,initial,role)
    if not is_instance_valid(portrait):return
    var studio:Node=portrait.studio
    need(studio.views.item_count==6,
        "Kulak çalışması olmayan eski veya seçilmemiş aktöre yakın kadraj açılamaz.")
    var state:Transform3D=viewer.camera.global_transform
    studio.request_frame(6)
    viewer.studio_portrait_frame(-79.,3.,"kulak-sol")
    need(viewer.camera.global_transform==state and studio.surface_target==portrait.face,
        "Eksik kulak işareti için gerçek kameraya veya malzemeye dokunulmaz.")
    picked(studio.views,2)
    need(viewer.camera.global_transform!=state and is_equal_approx(viewer.camera.fov,43.),
        "Arşiv ve diğer seçilmemiş yüzler altı önceki görünümü kullanabilmeli.")
    portrait.trigger.pressed.emit()

func inspect_ear(node:MeshInstance3D,side:String,actor:Node3D)->bool:
    if not is_instance_valid(node) or not actor.is_ancestor_of(node):return false
    var extra=node.get_meta("extras",{})
    return (extra.get("aura_ear_sculpt")==PROFILE and extra.get("aura_face_side")==side
        and node.mesh!=null and node.mesh.get_surface_count()==1 and node.skin!=null
        and node.get_aabb().has_volume() and node.mesh.surface_get_arrays(0)[Mesh.ARRAY_COLOR] is PackedColorArray)

func study_close(viewer:Node)->void:
    var idx:=find_actor(viewer,"ipek")
    if idx<0:
        need(false,"İpek gerçek paketli sahnede yok.")
        return
    var actor:Node3D=viewer.cast_nodes["ipek"]
    var snapshot:=capture(actor)
    var room_snapshot:=capture(viewer.active_room)
    var origin:Transform3D=actor.global_transform
    var portrait:=open_profile(viewer,idx,"ipek")
    if not is_instance_valid(portrait):return
    var studio:Node=portrait.studio
    var left:MeshInstance3D=studio.ears.get("L")
    var right:MeshInstance3D=studio.ears.get("R")
    if not inspect_ear(left,"L",actor) or not inspect_ear(right,"R",actor):
        need(false,"İki gerçek, boyalı ve başa bağlı kulak ağı bulunmalı.")
        return
    need(studio.views.item_count==8 and not studio.views.is_item_disabled(6) and not studio.views.is_item_disabled(7),
        "İki doğrulanmış yakın kulak kadrajı kullanılabilmeli.")
    need((left.layers&MASK_20)!=0 and (right.layers&MASK_20)!=0,"Sahne ışıklarından ayrı çalışma katmanı eksik.")
    var face:MeshInstance3D=portrait.face
    var rig:Node3D=studio.rig
    var light:=rig.get_child(0) as OmniLight3D
    picked(studio.profiles,2)
    var face_light:Vector3=light.position
    var face_aperture:float=viewer.camera.fov
    var face_mat:=face.material_override
    var left_mat:=left.material_override
    var right_mat:=right.material_override
    portrait.sliders["smile"].value=.47
    var smile:float=face.get_blend_shape_value(0)
    picked(studio.surface,1)
    need(face.material_override!=face_mat and left.material_override==left_mat,
        "Nötr biçim incelemesi başlangıçta yalnız yüze uygulanmalı.")
    picked(studio.views,6)
    var left_bounds:=left.global_transform * left.get_aabb()
    var left_orbit:=actor.to_local(viewer.camera.global_position)-actor.to_local(viewer.focus)
    var left_lamp:Vector3=light.position
    need(viewer.focus.is_equal_approx(left_bounds.get_center()) and left_orbit.x<-.24 and
        viewer.camera.fov<face_aperture and viewer.camera.fov>=14. and viewer.camera.fov<=32.,
        "Sol seçili kabuk gerçek kamera hedefi ve ayrı yandan yakın alan olmalı.")
    need(face.material_override==face_mat and left.material_override!=left_mat and right.material_override==right_mat
        and studio.surface_label.text=="Sol kulak yüzeyi",
        "Yüz malzemesini önce geri alıp nötr görünümü yalnız sol kulağa taşımalı.")
    need(not face_light.is_equal_approx(left_lamp) and light.omni_range<.66 and light.light_cull_mask==MASK_20,
        "Işık erişimi gerçek seçili bölgenin boyutuna ve konumuna göre yeniden merkezlenmeli.")
    picked(studio.surface,2)
    var lightless:=left.material_override as StandardMaterial3D
    need(lightless and lightless.vertex_color_use_as_albedo and lightless.shading_mode==BaseMaterial3D.SHADING_MODE_UNSHADED,
        "Işıksız kulak görünümü orijinal GLB noktabaşı pigmentini kullanmalı.")
    picked(studio.views,7)
    var right_bounds:=right.global_transform * right.get_aabb()
    var right_orbit:=actor.to_local(viewer.camera.global_position)-actor.to_local(viewer.focus)
    need(viewer.focus.is_equal_approx(right_bounds.get_center()) and right_orbit.x>.24 and
        left.material_override==left_mat and right.material_override!=right_mat and face.material_override==face_mat,
        "Sağ yakın çalışma bağımsız materyal hedefi ve karşı kamera yörüngesi olmalı.")
    need(light.position.distance_to(left_lamp)>.10 and studio.surface_label.text=="Sağ kulak yüzeyi",
        "Sağ ve sol kulak aynı aydınlatma merkezine bakmamalı.")
    studio.compare.button_pressed=true
    var shot:Transform3D=viewer.camera.global_transform
    need(not light.visible and right.material_override!=right_mat and viewer.camera.global_transform==shot,
        "Sahne ışığı karşılaştırması kadraj veya geçici pigment modunu değiştirmez.")
    studio.compare.button_pressed=false
    picked(studio.views,0)
    need(is_equal_approx(viewer.camera.fov,43.) and face.material_override!=face_mat and
        left.material_override==left_mat and right.material_override==right_mat and studio.surface_label.text=="Yüz yüzeyi",
        "Tam yüz görünümüne dönünce kulaklar ve normal görüş açısı geri yüklenmeli.")
    need(is_equal_approx(smile,face.get_blend_shape_value(0)) and actor.global_transform==origin,
        "Yakın kulak incelemesi seçili karakteri oynatmaz veya mimiği sürmez.")
    picked(studio.views,7)
    portrait.trigger.pressed.emit()
    await process_frame
    await process_frame
    need(matches(snapshot) and matches(room_snapshot) and not is_instance_valid(rig)
        and is_equal_approx(viewer.camera.fov,43.),
        "Çıkış tüm seçili ve komşu ağ kaynaklarını/kamera sınırını temiz geri almalı.")

func run()->void:
    var old:=OS.get_cmdline_user_args().has("--arsiv")
    var packed := load("res://review.tscn") as PackedScene
    if not packed or DirAccess.dir_exists_absolute("res://incoming"):
        printerr("Sadece kaynağından bağımsız Godot teslimini çalıştır.")
        quit(2)
        return
    var viewer:=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    study_original(viewer,old)
    if not old:
        await study_close(viewer)
    viewer.free()
    if failures.is_empty():
        print("AURA_EAR_GODOT_OK: ", "arşivde altı eski kadraj" if old else "iki gerçek kulak, profil kamerası ve yerel yüzey geri yükleme")
    quit(0 if failures.is_empty() else 5)
