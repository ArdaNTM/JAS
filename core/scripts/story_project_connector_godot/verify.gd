extends SceneTree
# Original packed scenes and real InputEvents, not a configured metadata-only test.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA paket geçidi: ",reason)
    quit(3)

func tap(key: Key) -> void:
    await press(key,true)
    await press(key,false)

func press(key: Key,down: bool) -> void:
    var event:=InputEventKey.new()
    event.keycode=key
    event.physical_keycode=key
    event.pressed=down
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    await process_frame

func approach(scene: Node3D,target: Vector3) -> void:
    for axis in [0,2]:
        var goal:float=target[axis]
        var pos:float=scene.actor.global_position[axis]
        if absf(goal-pos)<.12:continue
        var control:Key=KEY_RIGHT if axis==0 else KEY_DOWN
        if goal<pos:control=KEY_LEFT if axis==0 else KEY_UP
        await press(control,true)
        for t in 36:
            scene._process(.10)
            var now:float=scene.actor.global_position[axis]
            if absf(now-goal)<.10:break
        await press(control,false)

func verify_ledger_pose(prop: Node3D,opened: bool,anchor: Vector3=Vector3.ZERO) -> bool:
    # Validate that the lid truly hinges above the still-mounted pages, rather
    # than accepting an observation-state string or merely toggling visibility.
    var lid:=prop.find_child("DefterKapagi",true,false) as Node3D
    var pages:=prop.find_child("GorunenDefterSayfalari",true,false) as Node3D
    var cover:=prop.find_child("UstKapak",true,false) as MeshInstance3D
    if not is_instance_valid(cover):
        for piece in lid.get_children() if is_instance_valid(lid) else []:
            if piece is MeshInstance3D and piece.name.begins_with("UstKapak"):
                cover=piece
                break
    if (not is_instance_valid(lid) or not is_instance_valid(pages) or not is_instance_valid(cover)
        or not cover.mesh is ArrayMesh or not lid.is_ancestor_of(cover) or lid.is_ancestor_of(pages)
        or not pages.visible or not cover.visible or prop.get_meta("aura_ledger_opened",null)!=opened):
        return false
    var expected:float=deg_to_rad(float(prop.get_meta("aura_ledger_angle")))
    if opened:
        return (absf(lid.rotation.z-expected)<.001 and cover.global_position.y>pages.global_position.y+.065
            and pages.global_position.is_equal_approx(anchor))
    return lid.rotation.is_zero_approx() and cover.global_position.y>pages.global_position.y

func light_pose(scene: Node3D) -> Dictionary:
    var readings:Dictionary={}
    if not is_instance_valid(scene.visit_light_rig):return readings
    var lamps:Node=scene.visit_light_rig.get_node("AURA_Isik_Duzeni")
    for lamp in lamps.get_children():
        if not lamp is OmniLight3D or not lamp.visible:return {}
        readings[lamp.name]={"position":lamp.global_position,"range":lamp.omni_range,
            "color":lamp.light_color,"energy":lamp.light_energy,"instance":lamp.get_instance_id()}
    return readings

func verify_light_transition(scene: Node3D,first: Dictionary,elapsed: bool) -> bool:
    var sampled:=light_pose(scene)
    if first.size()!=sampled.size() or sampled.size()!=scene.visit_light_targets.size():return false
    for name in first:
        if not sampled.has(name):return false
        var item:Dictionary=sampled[name]
        if (item["instance"]!=first[name]["instance"] or not item["position"].is_equal_approx(first[name]["position"])
            or not is_equal_approx(item["range"],first[name]["range"])):return false
        var goal:Dictionary=scene.visit_light_targets[name] if elapsed else {"renk":first[name]["color"],"guc":first[name]["energy"]}
        if not item["color"].is_equal_approx(goal["renk"]) or not is_equal_approx(item["energy"],goal["guc"]):return false
    return true

func collect_story(scene: Node3D,index: int) -> bool:
    var observations:Array=scene.room_observations(index)
    var multiple:bool=not scene.story_tracks.is_empty()
    if not scene.needs_story_clue() or scene.story_label.visible or observations.is_empty():return false
    if multiple:
        if scene.story_props.size()!=observations.size():return false
        for n in observations.size():
            var prop:Node3D=scene.story_props[n]
            var opt:Dictionary=observations[n]
            if (not is_instance_valid(prop) or not prop.visible
                or prop.get_meta("aura_observation_shape")!=opt["tur"]
                or not prop.global_position.is_equal_approx(scene.point(opt))):
                return false
            if prop.has_meta("aura_ledger_angle"):
                if opt["tur"]!="defter" or not verify_ledger_pose(prop,false):return false
            else:
                if prop.get_child_count()!=7:return false
                var child:=prop.get_child(3) as MeshInstance3D
                if (child==null or (opt["tur"]=="defter" and not child.mesh is BoxMesh)
                    or (opt["tur"]=="mercek" and not child.mesh is TorusMesh)
                    or (opt["tur"]=="numune" and not child.mesh is SphereMesh)):
                    return false
        if observations.size()>1:
            var locked:Node3D=scene.story_props[-1]
            await approach(scene,locked.global_position)
            await tap(KEY_E)
            if (scene.observed_count!=0 or scene.story_label.visible
                or locked.get_meta("aura_observation_state")!="locked"):
                return false
    var light_before:=light_pose(scene)
    if is_instance_valid(scene.visit_light_rig):
        if light_before.is_empty() or scene.visit_light_changed or not verify_light_transition(scene,light_before,false):
            return false
    for j in observations.size():
        var marker:Node3D=scene.story_marker
        var exact:Dictionary=observations[j]
        if (scene.observed_count!=j or not is_instance_valid(marker) or not marker.visible
            or not marker.global_position.is_equal_approx(scene.point(exact))):
            return false
        if not multiple and marker.get_child_count()!=2:return false
        var prior:String=scene.story_label.text
        var pages:=marker.find_child("GorunenDefterSayfalari",true,false) as Node3D
        var anchor:=pages.global_position if is_instance_valid(pages) else Vector3.ZERO
        await approach(scene,marker.global_position)
        if not scene.near_story_clue() or scene.action.disabled or scene.story_label.text!=prior:return false
        await tap(KEY_E)
        if (scene.stage!=index or scene.observed_count!=j+1 or not scene.story_label.visible
            or not exact["metin"] in scene.story_label.text):
            return false
        if (multiple and marker.get_meta("aura_observation_state")!="read") or (not multiple and marker.visible):
            return false
        if marker.has_meta("aura_ledger_angle"):
            await create_timer(.30).timeout
            if not verify_ledger_pose(marker,true,anchor):return false
            print("AURA_GOZLEM_MENTESE_OK: ",exact["ad"]," · ",marker.get_meta("aura_ledger_angle"))
        if not light_before.is_empty():
            var should_change:bool=j+1>=scene.visit_light_trigger
            if scene.visit_light_changed!=should_change:return false
            if j+1==scene.visit_light_trigger:await create_timer(.68).timeout
            if not verify_light_transition(scene,light_before,should_change):return false
            if j+1==scene.visit_light_trigger:
                print("AURA_MEKAN_ISIGI_DEGISTI: ",exact["ad"]," · ",light_before.size()," gerçek yerel ışık")
        if j+1<observations.size() and (scene.near_gate() or not scene.needs_story_clue()):
            return false
    return scene.story_collected

func resolve_decision(scene: Node3D,index: int) -> bool:
    var authored:Dictionary=scene.story_decision()
    if authored.is_empty():return true
    if (scene.stage!=index or not scene.needs_story_decision() or not scene.decision_panel.visible
        or scene.decision_done or scene.action.visible or scene.near_gate()
        or not authored["soru"] in scene.decision_prompt.text or scene.decision_buttons.size()!=2):
        return false
    if scene.uses_branch_story():
        var recall:Variant=authored["hatirla"]
        if recall==null:
            if scene.decision_memory.visible or not scene.decision_memory.text.is_empty():return false
        else:
            var earlier:=int(recall["onceki"])
            var remembered:int=scene.decision_trail[earlier]
            if not scene.decision_memory.visible or scene.decision_memory.text!=recall["yanitlar"][remembered]:
                return false
        var selected:=(index+int("branch-two" in OS.get_cmdline_user_args()))%2
        scene.decision_buttons[selected].grab_focus()
        await tap(KEY_SPACE)
        return (scene.stage==index and scene.decision_done and scene.decision_selection==selected
            and not scene.decision_panel.visible and scene.decision_reply.visible
            and scene.decision_reply.text==authored["sonuclar"][selected])
    var right:=int(authored["dogru"])
    var wrong:=1-right
    for observation in scene.room_observations(index):
        if not observation["metin"] in scene.decision_evidence.text:return false
    for i in 2:
        if scene.decision_buttons[i].text!=authored["secenekler"][i]:return false
    scene.decision_buttons[wrong].grab_focus()
    await tap(KEY_SPACE)
    if (scene.stage!=index or not scene.decision_panel.visible or not scene.needs_story_decision()
        or scene.decision_done or scene.near_gate() or scene.decision_reply.visible
        or scene.decision_feedback.text!=authored["yanlis_yanit"]):
        return false
    scene.cross()
    if scene.stage!=index:return false
    scene.decision_buttons[right].grab_focus()
    await tap(KEY_SPACE)
    return (scene.stage==index and scene.decision_done and not scene.decision_panel.visible
        and not scene.needs_story_decision() and scene.decision_reply.visible
        and scene.decision_reply.text==authored["dogru_yanit"])

func verify_diamond(scene: Node3D) -> bool:
    var args:=OS.get_cmdline_user_args()
    var chosen:=int("branch-two" in args)
    var expected_branch:Dictionary=scene.route[chosen]
    var expected_rejoin:Dictionary=scene.route[chosen+2]
    var saved_branch:=[chosen]
    var saved_join:=[chosen,1]
    if scene.rooms.size()!=4 or scene.route.size()!=4 or scene.checkpoint_scope.is_empty():return false
    if "diamond-invalid" in args:
        if not scene.resume_button.visible or not scene.resume_button.disabled:return false
        scene.resume_checkpoint()
        if scene.stage!=-1 or is_instance_valid(scene.actor) or is_instance_valid(scene.room):return false
        scene.delete_button.pressed.emit()
        scene.confirm_button.pressed.emit()
        if scene.checkpoint_exists(scene.checkpoint_scope):return false
        print("AURA_DIAMOND_CHECKPOINT_REJECTED")
        return true
    if "diamond-resume-join" in args:
        if not test_diamond_resume(scene,3,saved_join,expected_rejoin):return false
        await approach(scene,scene.point(scene.route[3-chosen]["varis"]))
        await tap(KEY_E)
        if scene.stage!=3 or scene.observed_count!=0 or not scene.action.disabled:return false
        if not await collect_story(scene,3) or not await resolve_decision(scene,3):return false
        if not "Öykü rotası tamamlandı" in scene.note.text:return false
        print("AURA_DIAMOND_RESUMED_JOIN: ",chosen)
        return true
    if "diamond-resume-branch" in args:
        if not test_diamond_resume(scene,chosen+1,saved_branch,expected_branch):return false
    else:
        scene.start_button.pressed.emit()
        var initial_actor:Node3D=scene.actor
        var initial_bones:Skeleton3D=scene.skeleton
        var initial_animator:AnimationPlayer=scene.player
        if scene.stage!=0 or not initial_actor or not initial_bones or not initial_animator or is_instance_valid(scene.gate):
            return false
        if scene.save_button.visible:return false
        var first:Node3D=scene.room
        if not await collect_story(scene,0) or not await resolve_decision(scene,0):return false
        if scene.stage!=0 or scene.room!=first or scene.active_edge()["kimlik"]!=expected_branch["kimlik"]:
            return false
        await approach(scene,scene.point(scene.route[1-chosen]["cikis"]))
        await tap(KEY_E)
        if scene.stage!=0 or scene.room!=first or scene.near_gate():return false
        await approach(scene,scene.gate.global_position)
        await tap(KEY_E)
        if (scene.stage!=chosen+1 or is_instance_valid(first) or scene.actor!=initial_actor
            or scene.skeleton!=initial_bones or scene.player!=initial_animator
            or not test_diamond_arrival(scene,expected_branch)):return false
    var actor:Node3D=scene.actor
    var bones:Skeleton3D=scene.skeleton
    var animator:AnimationPlayer=scene.player
    var branch_room:Node3D=scene.room
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if scene.stage!=chosen+1 or scene.room!=branch_room or scene.near_gate():return false
    if not await collect_story(scene,chosen+1) or not await resolve_decision(scene,chosen+1):return false
    if "diamond-save-branch" in args:
        # Saving after a local choice never saves that choice, local props or actor position.
        if not test_diamond_save(scene,chosen+1,saved_branch):return false
        print("AURA_DIAMOND_SAVED_BRANCH: ",chosen)
        return true
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if (scene.stage!=3 or is_instance_valid(branch_room) or scene.actor!=actor or scene.skeleton!=bones or scene.player!=animator
        or not test_diamond_arrival(scene,expected_rejoin) or is_instance_valid(scene.gate)
        or scene.decision_trail!=saved_join):
        return false
    if not await collect_story(scene,3) or not await resolve_decision(scene,3):return false
    await tap(KEY_E)
    if scene.stage!=3 or scene.action.visible or not "Öykü rotası tamamlandı" in scene.note.text:return false
    if "diamond-resume-branch" in args:
        if not test_diamond_save(scene,3,saved_join):return false
        print("AURA_DIAMOND_SAVED_JOIN: ",chosen)
    print("AURA_STORY_DIAMOND_OK: ",chosen," · ",expected_branch["varis"]["scene"]," -> ",expected_rejoin["varis"]["scene"])
    await tap(KEY_ESCAPE)
    return scene.stage==-1 and not is_instance_valid(actor) and scene.decision_trail.is_empty()

func test_diamond_arrival(scene: Node3D,edge: Dictionary) -> bool:
    return (scene.room.scene_file_path=="res://mekanlar/"+edge["varis"]["scene"]+".tscn"
        and scene.arrival_gate.global_position.is_equal_approx(scene.point(edge["varis"])))

func test_diamond_save(scene: Node3D,index: int,choices: Array) -> bool:
    if not scene.save_button.visible:return false
    scene.save_button.pressed.emit()
    return scene.current_checkpoint()=={"index":index,"choices":choices}

func test_diamond_resume(scene: Node3D,index: int,choices: Array,edge: Dictionary) -> bool:
    if not scene.resume_button.visible or scene.resume_button.disabled or scene.stage!=-1:return false
    if not edge["varis"]["ad"] in scene.checkpoint_summary.text:return false
    scene.resume_button.pressed.emit()
    return (scene.stage==index and scene.decision_trail==choices and test_diamond_arrival(scene,edge)
        and Vector2(scene.actor.global_position.x,scene.actor.global_position.z).is_equal_approx(
            Vector2(scene.arrival_gate.global_position.x,scene.arrival_gate.global_position.z))
        and scene.observed_count==0 and not scene.story_collected and not scene.decision_done
        and not scene.near_gate() and scene.needs_story_clue())

func verify() -> void:
    var file:=load("res://review.tscn") as PackedScene
    if not file:
        fail("Paketli geçit incelemesi eksik.");return
    var scene:=file.instantiate() as Node3D
    root.add_child(scene)
    await process_frame
    scene.set_process(false)
    if (not scene.approval_pending or not scene.start_button.disabled or scene.stage!=-1
        or is_instance_valid(scene.room) or is_instance_valid(scene.actor)
        or not "doğrulanıyor" in scene.note.text or scene.controls.visible):
        fail("Doğrulama sürerken yalnız bekleme bilgisi gösterilmeli.");return
    scene.start()
    if is_instance_valid(scene.room) or is_instance_valid(scene.actor):
        fail("Doğrulama sürerken doğrudan başlatma sahne açamadı denetimi başarısız.");return
    var accepted:bool=await scene.approval_finished
    if not accepted:
        if not scene.start_button.disabled or is_instance_valid(scene.room) or is_instance_valid(scene.actor):
            fail("Geçersiz doğrulama hiçbir sahneyi erişime açmamalı.");return
        fail("Somut onaylı oda, açık başlatma beklemeli.");return
    if not scene.has_method("start") or scene.stage!=-1 or scene.start_button.disabled:
        fail("Somut onaylı oda, açık başlatma beklemeli.");return
    if scene.uses_diamond():
        if not await verify_diamond(scene):
            fail("Yalnız seçilen fiziksel dal ve tam onaylı birleşim açılmalı.");return
        print("AURA_GODOT_OK: iki ayrı onaylı dal seçeneği ve tek birleşim.")
        scene.queue_free()
        quit()
        return
    var edges:Array=scene.route
    if edges.is_empty() or scene.rooms.size()!=edges.size()+1:
        fail("Onaylı geçit ve tam taşınabilir oda sırası uyuşmuyor.");return
    scene.start_button.pressed.emit()
    var first:Node3D=scene.room
    var person:Node3D=scene.actor
    var bones:Skeleton3D=scene.skeleton
    var animator:AnimationPlayer=scene.player
    if (scene.stage!=0 or not first or first.scene_file_path!="res://mekanlar/"+edges[0]["cikis"]["scene"]+".tscn"
        or not person or not bones or not animator or bones.get_bone_count()<16
        or person.scene_file_path!="res://karakterler/"+scene.data["oyuncu"]["kimlik"]+".tscn"
        or not scene.resident_in(first).is_empty() or scene.gate.get_child_count()!=5):
        fail("İlk gerçek mekân, tek orijinal oynanabilir kişi veya görünür eşik eksik.");return
    var initial_floor:=person.global_position.y
    for i in edges.size():
        var previous:Node3D=scene.room
        var edge:Dictionary=edges[i]
        if not scene.story_enabled():
            await tap(KEY_E)
            if scene.stage!=i or scene.room!=previous or not scene.action.disabled:
                fail("Uzak E veya varış işareti sonraki odayı atlamamalı.");return
        else:
            if not scene.story_decision().is_empty():
                scene.choose_story_decision(0)
                if scene.decision_done or scene.decision_panel.visible:
                    fail("Gözlemden önce karar açılmamalı.");return
            await approach(scene,scene.gate.global_position)
            await tap(KEY_E)
            scene.cross()
            if scene.stage!=i or scene.room!=previous or scene.story_collected or scene.near_gate():
                fail("İpucu alınmadan doğrudan veya E ile eşik geçilememeli.");return
            if not await collect_story(scene,i):
                fail("Onaylı fiziksel ipucu ayrı bir E etkileşimiyle açılmalı.");return
            if not await resolve_decision(scene,i):
                fail("Yalnız onaylı doğru karar mevcut eşiği açmalı.");return
        var target:Vector3=scene.gate.global_position
        var initial:Vector3=person.global_position
        var logical_key:Key=KEY_RIGHT if target.x>initial.x else KEY_LEFT
        await press(logical_key,true)
        scene._process(.10)
        if person.global_position.distance_to(initial)<.12 or animator.current_animation!="Adım":
            fail("Gerçek tuş hareketi rig yürüyüşünü sürmeli.");return
        await press(logical_key,false)
        await approach(scene,target)
        if not scene.near_gate() or scene.action.disabled:
            fail("Yürüyerek onaylı eşik açılamadı.");return
        await tap(KEY_E)
        if (scene.stage!=i+1 or is_instance_valid(previous) or scene.actor!=person or scene.skeleton!=bones or scene.player!=animator
            or scene.room.scene_file_path!="res://mekanlar/"+edge["varis"]["scene"]+".tscn"
            or not scene.resident_in(scene.room).is_empty() or not scene.note.text.contains(edge["varis"]["ad"])):
            fail("Geçiş tam onaylı sıradaki oda ve aynı gerçek oyuncuyla sonuçlanmalı.");return
        var expected:Vector3=scene.point(edge["varis"])
        var final:Vector3=person.global_position
        if (not is_equal_approx(final.x,expected.x) or not is_equal_approx(final.z,expected.z)
            or not is_equal_approx(final.y,initial_floor) or not is_instance_valid(scene.arrival_gate)
            or not scene.arrival_gate.global_position.is_equal_approx(expected)):
            fail("Oyuncu varsayılan veya çıkarılan konuma değil tam kayıtlı varışa gelmeli.");return
        if i+1<edges.size() and (not is_instance_valid(scene.gate)
            or not scene.gate.global_position.is_equal_approx(scene.point(edges[i+1]["cikis"]))
            or scene.arrival_gate==scene.gate or not scene.action.disabled):
            fail("Ara mekânda yalnız ayrı onaylı çıkış ilerletebilmeli.");return
    var last:Node3D=scene.room
    if scene.story_enabled():
        if not await collect_story(scene,edges.size()):
            fail("Son mekânın ayrıca yerel ve onaylı ipucu olmalı.");return
        if not await resolve_decision(scene,edges.size()):
            fail("Son mekân kararı da kaynak dayanağıyla açıkça eşleşmeli.");return
        if not "Öykü rotası tamamlandı" in scene.note.text or scene.action.visible:
            fail("Son ipucu sonrasında yeni bir çıkış olmamalı.");return
    await tap(KEY_E)
    if scene.stage!=edges.size() or scene.room!=last or scene.action.visible:
        fail("Son varıştan başka geçiş tahmin edilmemeli.");return
    await tap(KEY_ESCAPE)
    if scene.stage!=-1 or is_instance_valid(person) or is_instance_valid(last) or is_instance_valid(scene.arrival_gate):
        fail("Escape yalnız geçici önizlemeyi kapatmalı.");return
    scene.start_button.pressed.emit()
    if scene.stage!=0 or scene.room.scene_file_path!="res://mekanlar/"+edges[0]["cikis"]["scene"]+".tscn":
        fail("Baştan inceleme ilk onaylı dilime dönmeli.");return
    print("AURA_GODOT_OK: %d farklı özgün paket dilimi, %d onaylı eşik, aynı gerçek iskelet, ok/E eşiği ve tam varış." % [scene.rooms.size(),edges.size()])
    if scene.story_enabled():
        var count:=0
        for index in scene.rooms.size():count+=scene.room_observations(index).size()
        print("AURA_PROJECT_STORY_CLUES_OK: ",count," ayrı onaylı gözlem, gerçek ok/E, önce gözlem sonra eşik.")
    if not scene.story_decision().is_empty():
        print("AURA_PROJECT_STORY_CHOICES_OK: ",scene.rooms.size()," fiziksel gözlem sonrası ayrı açık karar.")
    if scene.uses_branch_story():
        print("AURA_PROJECT_STORY_BRANCH_OK: ", "ikinci dal" if "branch-two" in OS.get_cmdline_user_args() else "birinci dal",
              " · geçmiş seçime bağlı onaylı oda anlatısı.")
    scene.free()
    quit()
