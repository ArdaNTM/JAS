extends "res://verify.gd"
# Uses actual review scene loading and physical actor controls. Never modifies
# source project files nor renders/open anything from a user path.

func verify_reset(scene: Node3D,previous: Node3D) -> bool:
    await tap(KEY_ESCAPE)
    if scene.stage!=-1 or is_instance_valid(previous) or is_instance_valid(scene.visit_light_rig):
        return false
    scene.start_button.pressed.emit()
    return (scene.stage==0 and scene.needs_story_clue() and not scene.visit_light_changed
        and not light_pose(scene).is_empty() and not scene.decision_panel.visible)

func check_editable_lights() -> bool:
    # Test the independently packed Godot edit targets, not the live in-memory
    # GLB loads. Their normal editor nodes retain the native imported values.
    for index in range(1,3):
        var poses:Array=[]
        for phase in ["once","sonra"]:
            var path:="res://isiklar/isik-%02d-%s.tscn" % [index,phase]
            var packed:=load(path) as PackedScene
            if packed==null:return false
            var scene:=packed.instantiate()
            var rig:=scene.get_node_or_null("AURA_Isik_Duzeni")
            if rig==null or rig.get_child_count()!= (2 if index==1 else 1):
                scene.free()
                return false
            var lights:Dictionary={}
            for lamp in rig.get_children():
                if not lamp is OmniLight3D or lamp.get_script()!=null or lamp.light_energy<=0.:
                    scene.free()
                    return false
                lights[lamp.name]=[lamp.position,lamp.omni_range,lamp.light_color,lamp.light_energy]
            poses.append(lights)
            scene.free()
        if poses[0].keys()!=poses[1].keys():return false
        for lamp in poses[0]:
            if (poses[0][lamp][0]!=poses[1][lamp][0] or poses[0][lamp][1]!=poses[1][lamp][1]
                or poses[0][lamp].slice(2)==poses[1][lamp].slice(2)):return false
    return true

func verify() -> void:
    var scene:Node3D=load("res://review.tscn").instantiate()
    root.add_child(scene)
    await process_frame
    scene.set_process(false)
    if not scene.approval_pending or not scene.start_button.disabled or is_instance_valid(scene.visit_light_rig):
        fail("Işık doğrulanmadan gerçek sahneye eklendi.");return
    if not await scene.approval_finished or not scene.uses_diamond() or scene.room_light_plans.size()!=2:
        fail("Yerel iki ışık düzeni doğrulanamadı.");return
    if not check_editable_lights():
        fail("Godot düzenleme dosyalarında gerçek ışık veya ikinci durum yok.");return
    var which:=int("branch-two" in OS.get_cmdline_user_args())
    if scene.checkpoint_exists(scene.checkpoint_scope):
        fail("Başka ışıktaki eski varış bu sahneye aktarıldı.");return
    scene.start_button.pressed.emit()
    if scene.stage!=0 or scene.visit_light_changed or scene.visit_light_trigger not in [1,2]:
        fail("Açılış ışığı doğru ortak odada değil.");return
    var old_lights:Node3D=scene.visit_light_rig
    var first_pose:=light_pose(scene)
    if first_pose.size()!=2 or old_lights.get_parent()!=scene.room:
        fail("İki gerçek ışık ortak oda ağacında değil.");return
    await tap(KEY_E)
    if scene.observed_count!=0 or scene.visit_light_changed or not verify_light_transition(scene,first_pose,false):
        fail("Uzak E veya sıradaki yanlış gözlem ışığı değiştirdi.");return
    if not await collect_story(scene,0) or not scene.visit_light_changed or not verify_light_transition(scene,first_pose,true):
        fail("Ortak ışık yalnız gerçek bağlı gözlemden sonra değişmeli.");return
    if not await resolve_decision(scene,0) or not verify_light_transition(scene,first_pose,true):
        fail("Gerçek dal kararı sırasında ışık durumu gereksiz sıfırlandı.");return
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if scene.stage!=which+1 or is_instance_valid(old_lights) or not light_pose(scene).is_empty() or scene.visit_light_changed:
        fail("Önceki odanın ışığı onaysız dalda taşındı.");return
    if not await collect_story(scene,which+1) or not await resolve_decision(scene,which+1):
        fail("Işığı olmayan özgün dalın gerçek oynanışı bozuldu.");return
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if scene.stage!=3 or scene.visit_light_changed or light_pose(scene).size()!=1 or scene.visit_light_rig.get_parent()!=scene.room:
        fail("Ortak birleşim kendi başlangıç ışığıyla açılmıyor.");return
    var final_lights:Node3D=scene.visit_light_rig
    var last_pose:=light_pose(scene)
    if not await collect_story(scene,3) or not await resolve_decision(scene,3) or not verify_light_transition(scene,last_pose,true):
        fail("Son mekânın gerçek E tepkisi doğrulanmadı.");return
    if not "Öykü rotası tamamlandı" in scene.note.text or not await verify_reset(scene,final_lights):
        fail("Rota tamamlanınca önceki ışık ziyareti sızdı.");return
    if not verify_light_transition(scene,light_pose(scene),false) or light_pose(scene)["sol"]["energy"]!=first_pose["sol"]["energy"]:
        fail("Yeni ziyaret başlangıç ışığı birebir dönmedi.");return
    print("AURA_ROUTE_LIGHT_SCOPE_OK: ",which," · ",scene.checkpoint_scope)
    quit()
