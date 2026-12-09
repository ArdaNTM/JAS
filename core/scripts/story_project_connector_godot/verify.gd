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

func collect_story(scene: Node3D,index: int) -> bool:
    var observations:Array=scene.room_observations(index)
    var multiple:bool=not scene.story_tracks.is_empty()
    if not scene.needs_story_clue() or scene.story_label.visible or observations.is_empty():return false
    if multiple:
        if scene.story_props.size()!=observations.size():return false
        for n in observations.size():
            var prop:Node3D=scene.story_props[n]
            var opt:Dictionary=observations[n]
            if (not is_instance_valid(prop) or not prop.visible or prop.get_child_count()!=7
                or prop.get_meta("aura_observation_shape")!=opt["tur"]
                or not prop.global_position.is_equal_approx(scene.point(opt))):
                return false
            var child:MeshInstance3D=prop.get_child(3)
            if ((opt["tur"]=="defter" and not child.mesh is BoxMesh)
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
    for j in observations.size():
        var marker:Node3D=scene.story_marker
        var exact:Dictionary=observations[j]
        if (scene.observed_count!=j or not is_instance_valid(marker) or not marker.visible
            or not marker.global_position.is_equal_approx(scene.point(exact))):
            return false
        if not multiple and marker.get_child_count()!=2:return false
        var prior:String=scene.story_label.text
        await approach(scene,marker.global_position)
        if not scene.near_story_clue() or scene.action.disabled or scene.story_label.text!=prior:return false
        await tap(KEY_E)
        if (scene.stage!=index or scene.observed_count!=j+1 or not scene.story_label.visible
            or not exact["metin"] in scene.story_label.text):
            return false
        if (multiple and marker.get_meta("aura_observation_state")!="read") or (not multiple and marker.visible):
            return false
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
    if scene.rooms.size()!=4 or scene.route.size()!=4 or not scene.checkpoint_scope.is_empty():return false
    scene.start_button.pressed.emit()
    var actor:Node3D=scene.actor
    var bones:Skeleton3D=scene.skeleton
    var animator:AnimationPlayer=scene.player
    if scene.stage!=0 or not actor or not bones or not animator or is_instance_valid(scene.gate):
        return false
    var chosen:=int("branch-two" in OS.get_cmdline_user_args())
    var alternative:Dictionary=scene.route[1-chosen]
    var expected_branch:Dictionary=scene.route[chosen]
    var expected_rejoin:Dictionary=scene.route[chosen+2]
    var first:Node3D=scene.room
    if not await collect_story(scene,0) or not await resolve_decision(scene,0):return false
    if scene.stage!=0 or scene.room!=first or scene.active_edge()["kimlik"]!=expected_branch["kimlik"]:
        return false
    await approach(scene,scene.point(alternative["cikis"]))
    await tap(KEY_E)
    if scene.stage!=0 or scene.room!=first or scene.near_gate():return false
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if (scene.stage!=chosen+1 or is_instance_valid(first) or scene.actor!=actor or scene.skeleton!=bones or scene.player!=animator
        or scene.room.scene_file_path!="res://mekanlar/"+expected_branch["varis"]["scene"]+".tscn"
        or not scene.arrival_gate.global_position.is_equal_approx(scene.point(expected_branch["varis"]))):
        return false
    var branch_room:Node3D=scene.room
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if scene.stage!=chosen+1 or scene.room!=branch_room or scene.near_gate():return false
    if not await collect_story(scene,chosen+1) or not await resolve_decision(scene,chosen+1):return false
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if (scene.stage!=3 or is_instance_valid(branch_room) or scene.actor!=actor or scene.skeleton!=bones or scene.player!=animator
        or scene.room.scene_file_path!="res://mekanlar/"+expected_rejoin["varis"]["scene"]+".tscn"
        or not scene.arrival_gate.global_position.is_equal_approx(scene.point(expected_rejoin["varis"]))
        or is_instance_valid(scene.gate) or scene.decision_trail[0]!=chosen):
        return false
    if not await collect_story(scene,3) or not await resolve_decision(scene,3):return false
    await tap(KEY_E)
    if scene.stage!=3 or scene.action.visible or not "Öykü rotası tamamlandı" in scene.note.text:return false
    print("AURA_STORY_DIAMOND_OK: ",chosen," · ",expected_branch["varis"]["scene"]," -> ",expected_rejoin["varis"]["scene"])
    await tap(KEY_ESCAPE)
    return scene.stage==-1 and not is_instance_valid(actor) and scene.decision_trail.is_empty()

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
