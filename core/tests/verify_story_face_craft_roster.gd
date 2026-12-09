extends SceneTree
# Select real packaged roles through the reviewer's picker and exercise each
# close-up. Imported selection metadata alone never counts as native playback.
var issues:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(condition:bool,note:String)->void:
    if not condition:
        issues.append(note)
        printerr(note)

func scene_actor(viewer:Node,role:String)->int:
    for loc:int in viewer.data["locations"].size():
        if role not in viewer.data["locations"][loc]["cast"]:continue
        viewer.show_location(loc)
        for option:int in viewer.cast_picker.item_count:
            if viewer.cast_picker.get_item_metadata(option)==role:return option
    return -1

func active_head_mesh(studio:Node,key:String)->MeshInstance3D:
    return studio.ears.get(key) as MeshInstance3D

func inspect_role(viewer:Node,role:String,chosen:bool)->void:
    var position:=scene_actor(viewer,role)
    need(position>=1,"Paketli gerçek karakter eksik: "+role)
    if position<1:return
    var picker:OptionButton=viewer.cast_picker
    picker.select(position)
    picker.item_selected.emit(position)
    var portrait:Node=viewer.portrait
    var trigger:Button=portrait.trigger
    need(not trigger.disabled,"Yüz incelemesi açılamıyor: "+role)
    if trigger.disabled:return
    var original_position:Vector3=viewer.cast_nodes[role].global_position
    trigger.pressed.emit()
    var studio:Node=portrait.studio
    var shots:OptionButton=studio.views
    need(shots.item_count==(8 if chosen else 6),"Yakın kadraj yetkisi onaylı karakterle eşleşmiyor: "+role)
    var before:Transform3D=viewer.camera.global_transform
    if chosen:
        var ear:=active_head_mesh(studio,"R")
        var opposite:=active_head_mesh(studio,"L")
        need(is_instance_valid(ear) and is_instance_valid(opposite),
            "Onaylı karakterin iki gerçek kıkırdak ağı eksik: "+role)
        if is_instance_valid(ear) and is_instance_valid(opposite):
            need(ear.skin!=null and opposite.skin!=null and ear.mesh.get_surface_count()==1
                and opposite.mesh.get_surface_count()==1 and ear.get_aabb().has_volume(),
                "Kıkırdak ağları gerçek başa bağlı olmalı: "+role)
            shots.select(7)
            shots.item_selected.emit(7)
            var focus:Vector3=viewer.focus
            var bounds:AABB=ear.global_transform * ear.get_aabb()
            need(focus.is_equal_approx(bounds.get_center()) and viewer.camera.global_transform!=before
                and viewer.camera.fov<=32.,"Sağ kulak kadrajı bu karakterin gerçek konumuna bakmıyor: "+role)
            shots.select(6)
            shots.item_selected.emit(6)
            bounds=opposite.global_transform * opposite.get_aabb()
            focus=viewer.focus
            need(focus.is_equal_approx(bounds.get_center()),"Sol kulak başka karakterin konumunu aldı: "+role)
    else:
        studio.request_frame(7)
        need(viewer.camera.global_transform==before and studio.ears.is_empty(),
            "Seçilmemiş karakterin gelişmiş yakın kadrajı açılmamalı: "+role)
    trigger.pressed.emit()
    need(viewer.cast_nodes[role].global_position.is_equal_approx(original_position),
        "Portre incelemesi düzenlenebilir karakterin yerini değiştirmemeli: "+role)

func run()->void:
    var selected:=["kisi-1","kisi-11","kisi-25"]
    var ordinary:=["kisi-2","kisi-14","kisi-24"]
    var root_scene:=load("res://review.tscn") as PackedScene
    if not root_scene:
        printerr("Bağımsız yerel Godot inceleme sahnesi eksik.")
        quit(2)
        return
    var viewer:Node=root_scene.instantiate()
    root.add_child(viewer)
    await process_frame
    need(viewer.data["characters"].size()==25,"Godot’ta 25 onaylı karakterin tamamı bulunmalı.")
    var full:bool="--tum-roller" in OS.get_cmdline_user_args()
    for role in [selected[0],ordinary[0],selected[1],ordinary[1],selected[2],ordinary[2]]:
        inspect_role(viewer,role,full or role in selected)
        await process_frame
    viewer.free()
    if issues.is_empty():
        print("AURA_FACE_CRAFT_ROSTER_OK: 25 gerçek rol, "+("tüm kadronun onayı." if full else "üç bağımsız seçim ve üç olağan portre."))
    quit(0 if issues.is_empty() else 5)
