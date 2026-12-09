extends SceneTree
# Test the genuine exported scene and its live native review controls.
const REVIEW_MASK := 1 << 19
var failures: Array[String] = []

func _initialize() -> void:
    run.call_deferred()

func require(test: bool, message: String) -> void:
    if not test:
        failures.append(message)
        printerr(message)

func cast_index(viewer, identity: String) -> int:
    for i in viewer.cast_picker.item_count:
        if viewer.cast_picker.get_item_metadata(i)==identity:
            return i
    return -1

func visual_masks(container: Node) -> Dictionary:
    var snapshot: Dictionary={}
    for candidate in container.find_children("*","MeshInstance3D",true,false):
        snapshot[candidate]=candidate.layers
    return snapshot

func lamp_state(container: Node) -> Dictionary:
    var snapshot: Dictionary={}
    for lamp in container.find_children("*","Light3D",true,false):
        snapshot[lamp]=[lamp.light_energy, lamp.light_color, lamp.light_cull_mask, lamp.visible]
    return snapshot

func option(control: OptionButton, value: int) -> void:
    control.select(value)
    control.item_selected.emit(value)

func run() -> void:
    var packed := load("res://review.tscn") as PackedScene
    if not packed or DirAccess.dir_exists_absolute("res://incoming"):
        printerr("Bağımsız ve taşınabilir Godot inceleme paketi gerekli.")
        quit(2)
        return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var loc:=-1
    for i in viewer.data["locations"].size():
        viewer.show_location(i)
        if viewer.cast_nodes.has("ipek") and viewer.cast_nodes.size()>1:
            loc=i
            break
    var actor_idx:=cast_index(viewer,"ipek")
    if loc<0 or actor_idx<1:
        printerr("İpek ve ikinci bir oynanabilir rol aynı gerçek sahnede bulunmalı.")
        quit(3)
        return
    var actor:Node3D=viewer.cast_nodes["ipek"]
    var room:Node3D=viewer.active_room
    var masks:=visual_masks(room)
    var lamps:=lamp_state(room)
    viewer.select_cast(actor_idx)
    var portrait=viewer.portrait
    var studio=portrait.studio
    require(not studio.visible and not portrait.trigger.disabled,"Atölye yalnız portre yaklaştırmasıyla açılmalı.")
    portrait.trigger.pressed.emit()
    var face:MeshInstance3D=portrait.face
    var rig:Node3D=studio.rig
    if not is_instance_valid(rig) or not is_instance_valid(face):
        printerr("Seçilmiş gerçek yüz ve bağımsız geçici ışık grubu bulunamadı.")
        quit(4)
        return
    require(studio.visible and rig.get_parent()==actor and rig.get_child_count()==3,
        "Üç lambalı geçici grup yalnız İpek'in köküne bağlanmalı.")
    var bound:=0
    var unaffected:=0
    var untouched:MeshInstance3D
    for mesh in masks:
        if mesh.layers!=masks[mesh]:
            bound+=1
            require(actor.is_ancestor_of(mesh) and mesh.layers==(int(masks[mesh])|REVIEW_MASK),
                "İnceleme bayrağı yalnız yüz öğelerine eklenmeli, diğer katmanlar saklanmalı.")
        else:
            unaffected+=1
            if not actor.is_ancestor_of(mesh):
                untouched=mesh
    require(bound>=5 and unaffected>=5 and is_instance_valid(untouched) and (face.layers & REVIEW_MASK)!=0,
        "Yüz ve saç öğeleri ile test edilebilir bağımsız komşu ağlar bulunmalı.")
    var original_resource:Material=face.material_override
    var original_geometry:Mesh=face.mesh
    var original_skin:Skin=face.skin
    require(face.get_blend_shape_count()>=1,"Doğrulanmış yakın çekimde gerçek yüz mimikleri gerekli.")
    portrait.sliders["smile"].value=.62
    var expression:=face.get_blend_shape_value(0)
    require(expression>.59,"Gerçek ifade denetimi yüzün şekil ağırlığını değiştirmeli.")
    for light in rig.get_children():
        require(light.light_cull_mask==REVIEW_MASK and not light.visible and light.light_energy==0.,
            "İlk açılışta stüdyo ışığı kapalı olmalı.")
    for profile in range(1,5):
        option(studio.profiles,profile)
        require(not studio.compare.disabled and studio.intensity.editable,"Her gerçek profil incelemeye açık olmalı.")
        for light in rig.get_children():
            require(light.visible and light.light_energy>0. and light.position.is_finite(),
                "Seçilmiş profil, gerçek sonlu konumlu ışıkları etkinleştirmeli.")
        require(not rig.configure(0,NAN,false) and rig.state()["profil"]==profile,
            "Sonlu olmayan değer geçerli profili değiştirmemeli.")
    option(studio.profiles,2)
    var main_lamp:=rig.get_child(0) as OmniLight3D
    var left:=main_lamp.position
    var original_energy:=main_lamp.light_energy
    option(studio.profiles,3)
    var right:=main_lamp.position
    require(left.x<right.x-0.5 and is_equal_approx(left.y,right.y) and is_equal_approx(left.z,right.z),
        "Sol ve sağ aydınlatma ekseni yüzün iki farklı yanına alınmalı.")
    studio.intensity.value=.5
    require(is_equal_approx(main_lamp.light_energy,original_energy*.5),"Işık seviyesi gerçek enerjiyi yarıya indirmeli.")
    var initial_camera:Transform3D=viewer.camera.global_transform
    studio.compare.button_pressed=true
    require(not main_lamp.visible and main_lamp.light_energy==0. and
        viewer.camera.global_transform==initial_camera and is_equal_approx(expression,face.get_blend_shape_value(0)),
        "Sahne ışığı karşılaştırması mimik ve kamerayı bozmamalı.")
    studio.compare.button_pressed=false
    require(main_lamp.visible and is_equal_approx(main_lamp.light_energy,original_energy*.5),
        "Karşılaştırmadan dönmek önceki profili ve gücü korumalı.")
    require(lamp_state(room).size()==lamps.size()+3,"Sahne dışında beklenmedik ışık oluşmamalı.")
    var live_lamps:=lamp_state(room)
    for light in lamps:
        require(live_lamps[light]==lamps[light],"Odanın orijinal ışığına dokunulmamalı.")
    option(studio.surface,1)
    var neutral:=face.material_override as StandardMaterial3D
    require(neutral!=null and neutral!=original_resource and neutral.roughness>.8 and face.mesh==original_geometry and
        face.skin==original_skin and is_equal_approx(expression,face.get_blend_shape_value(0)),
        "Nötr inceleme yalnız görünümü değiştirmeli; özgün ağ, bağ, mimik korunmalı.")
    if not studio.surface.is_item_disabled(2):
        option(studio.surface,2)
        var paint:=face.material_override as StandardMaterial3D
        require(paint!=null and paint.vertex_color_use_as_albedo and paint.shading_mode==BaseMaterial3D.SHADING_MODE_UNSHADED,
            "Ten çalışması gerçek noktabaşı rengi ışıklandırmadan göstermeli.")
    option(studio.surface,0)
    require(face.material_override==original_resource,"Asıl malzeme kaynağı aynen dönmeli.")
    option(studio.views,1)
    var left_cam:Vector3=actor.to_local(viewer.camera.global_position)
    option(studio.views,2)
    var right_cam:Vector3=actor.to_local(viewer.camera.global_position)
    require(left_cam.x*right_cam.x<0.,"Karşılıklı üç çeyrek açılar seçili gerçek karakterin iki yanına bakmalı.")
    var ordinary_distance:float=viewer.radius
    option(studio.views,5)
    require(viewer.radius<=ordinary_distance and viewer.radius>=.26 and viewer.focus.is_finite(),
        "Göz kadrajı hedefi kaybetmeden yüz planından daha yakına gelebilmeli.")
    var valid_camera:Transform3D=viewer.camera.global_transform
    viewer.studio_portrait_frame(NAN,0.,"goz")
    require(viewer.camera.global_transform==valid_camera,"Geçersiz kamera çağrısı gerçek kamerayı bozmamalı.")
    studio.reset.pressed.emit()
    require(not main_lamp.visible and studio.profiles.selected==0 and viewer.camera.global_transform==valid_camera,
        "Işık sıfırlama seçili kadrajı değiştirmemeli.")
    option(studio.surface,1)
    portrait.trigger.pressed.emit()
    await process_frame
    await process_frame
    require(not studio.visible and not is_instance_valid(rig) and visual_masks(room)==masks and
        face.material_override==original_resource and lamp_state(room)==lamps,
        "Kapatma tüm geçici ışıkları, katmanları ve yüzeyi geri almalı.")
    if is_instance_valid(untouched):
        untouched.layers|=REVIEW_MASK
        portrait.trigger.pressed.emit()
        require(studio.visible and not is_instance_valid(studio.rig) and studio.profiles.disabled and
            studio.surface.disabled and not studio.views.disabled,
            "Meşgul katmanda ışık kapalı kalmalı fakat seçili yüzün kadrajı çalışmalı.")
        portrait.trigger.pressed.emit()
        untouched.layers=masks[untouched]
    portrait.trigger.pressed.emit()
    require(is_instance_valid(studio.rig),"Temizlenen katman tekrar kullanılabilmeli.")
    var retiring:Node3D=studio.rig
    viewer.select_cast(0)
    await process_frame
    await process_frame
    require(not is_instance_valid(retiring) and visual_masks(room)==masks,
        "Tüm kadroya geçmek önceki karakterin incelemesini temizlemeli.")
    viewer.select_cast(actor_idx)
    portrait.trigger.pressed.emit()
    retiring=studio.rig
    viewer.show_location((loc+1)%viewer.data["locations"].size())
    await process_frame
    await process_frame
    require(not is_instance_valid(retiring) and not is_instance_valid(room),
        "Mekân değişince önceki oda ve geçici inceleme nesneleri boşaltılmalı.")
    viewer.free()
    if failures.is_empty():
        print("AURA_GODOT_PORTRAIT_STUDIO_OK: gerçek İpek, dört ışık, kadraj ve bağımsız geri alma.")
    quit(0 if failures.is_empty() else 5)
