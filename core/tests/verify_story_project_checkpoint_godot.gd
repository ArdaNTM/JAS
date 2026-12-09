extends SceneTree
# Independent checks on exact portable V2 scenes across separate processes.
# Modes share only one disposable engine profile, never a project input path.

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA paket-geçidi kaydı: ",reason)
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

func at_arrival(scene: Node3D,index: int) -> bool:
    if scene.stage!=index or not is_instance_valid(scene.room) or not is_instance_valid(scene.actor):
        return false
    var entry:Dictionary=scene.route[index-1]["varis"]
    var target:Vector3=scene.point(entry)
    var avatar:Vector3=scene.actor.global_position
    return (scene.room.scene_file_path=="res://mekanlar/"+entry["scene"]+".tscn"
        and scene.actor.scene_file_path=="res://karakterler/"+scene.data["oyuncu"]["kimlik"]+".tscn"
        and scene.skeleton is Skeleton3D and scene.skeleton.get_bone_count()>=16
        and scene.player is AnimationPlayer and scene.player.current_animation=="Bekleme"
        and scene.resident_in(scene.room).is_empty() and is_instance_valid(scene.arrival_gate)
        and scene.arrival_gate.global_position.is_equal_approx(target)
        and Vector2(avatar.x,avatar.z).is_equal_approx(Vector2(target.x,target.z)))

func save_first(scene: Node3D) -> bool:
    var scope:String=scene.checkpoint_scope
    if scene.stage!=-1 or scene.resume_button.visible or scene.checkpoint_exists(scope):return false
    scene.start_button.pressed.emit()
    scene.save_checkpoint()
    if scene.stage!=0 or scene.save_button.visible or scene.checkpoint_exists(scope):return false
    await tap(KEY_E)
    if scene.stage!=0:return false
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if not at_arrival(scene,1) or not scene.save_button.visible:return false
    scene.move_once(Vector2(1,0),.18)
    if at_arrival(scene,1) or scene.checkpoint_exists(scope):return false
    scene.save_button.pressed.emit()
    scene.save_button.pressed.emit() # Atomic overwrite of exactly the current slot.
    if scene.read_checkpoint(scope,2)!=1 or not "kaydedildi" in scene.checkpoint_message.text:
        return false
    await tap(KEY_ESCAPE)
    return scene.stage==-1 and scene.resume_button.visible and "2/3" in scene.checkpoint_summary.text

func recover_and_continue(scene: Node3D) -> bool:
    if scene.stage!=-1 or not scene.resume_button.visible or scene.resume_button.disabled:return false
    var scope:String=scene.checkpoint_scope
    var game_sha:String=scene.data["calisma_sha256"]
    var another_world:String=scene.route_checkpoint_scope("ikinci örnek çalışma".sha256_text(),scene.expected_sha)
    var another_route:String=scene.route_checkpoint_scope(game_sha,"ikinci örnek geçit".sha256_text())
    if (another_world==scope or another_route==scope or another_world==another_route
        or not scene.write_checkpoint(another_world,2,2) or not scene.write_checkpoint(another_route,2,2)):
        return false
    var path:="user://"+str(scene.checkpoint_leaf(scope))
    var exact:=FileAccess.get_file_as_bytes(path)
    for invalid in [scene.checkpoint_text(another_world,1),scene.checkpoint_text(another_route,1),
                    scene.checkpoint_text(scope,2)+"fazladan",scene.checkpoint_text(scope,0),
                    scene.checkpoint_text(scope,3),"x".repeat(150)]:
        var file:=FileAccess.open(path,FileAccess.WRITE)
        if file==null:return false
        file.store_string(invalid)
        file.close()
        scene.refresh_checkpoint()
        if not scene.resume_button.disabled or not scene.delete_button.visible:return false
        scene.resume_checkpoint()
        if scene.stage!=-1 or is_instance_valid(scene.actor):return false
    var restored:=FileAccess.open(path,FileAccess.WRITE)
    if restored==null:return false
    restored.store_buffer(exact)
    restored.close()
    scene.refresh_checkpoint()
    scene.resume_button.pressed.emit()
    if not at_arrival(scene,1) or not scene.action.visible or not scene.action.disabled:return false
    var original_actor:Node3D=scene.actor
    var original_skeleton:Skeleton3D=scene.skeleton
    var original_player:AnimationPlayer=scene.player
    await tap(KEY_E)
    if scene.stage!=1:return false
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if (not at_arrival(scene,2) or scene.actor!=original_actor or scene.skeleton!=original_skeleton
        or scene.player!=original_player or scene.action.visible or scene.read_checkpoint(scope,2)!=1):
        return false
    scene.save_button.pressed.emit()
    return scene.read_checkpoint(scope,2)==2

func final_and_delete(scene: Node3D) -> bool:
    if scene.stage!=-1 or not scene.resume_button.visible or "3/3" not in scene.checkpoint_summary.text:
        return false
    var scope:String=scene.checkpoint_scope
    var another_world:String=scene.route_checkpoint_scope("ikinci örnek çalışma".sha256_text(),scene.expected_sha)
    var another_route:String=scene.route_checkpoint_scope(scene.data["calisma_sha256"],"ikinci örnek geçit".sha256_text())
    scene.resume_button.pressed.emit()
    if not at_arrival(scene,2) or scene.action.visible or is_instance_valid(scene.gate):
        return false
    await tap(KEY_E)
    if scene.stage!=2:return false
    await tap(KEY_ESCAPE)
    scene.confirm_checkpoint_delete()
    if scene.read_checkpoint(scope,2)!=2:return false
    scene.delete_button.pressed.emit()
    if not scene.delete_panel.visible:return false
    await tap(KEY_ESCAPE)
    if scene.delete_panel.visible or scene.read_checkpoint(scope,2)!=2:return false
    scene.delete_button.pressed.emit()
    scene.keep_button.pressed.emit()
    if scene.delete_panel.visible or scene.read_checkpoint(scope,2)!=2:return false
    scene.delete_button.pressed.emit()
    scene.confirm_button.pressed.emit()
    if (scene.checkpoint_exists(scope) or scene.resume_button.visible or scene.delete_panel.visible
        or scene.read_checkpoint(another_world,2)!=2 or scene.read_checkpoint(another_route,2)!=2):
        return false
    if not scene.erase_checkpoint(another_world) or not scene.erase_checkpoint(another_route):return false
    scene.start_button.pressed.emit()
    return scene.stage==0 and not scene.save_button.visible

func verify() -> void:
    var mode:=OS.get_cmdline_user_args()
    var packed := load("res://review.tscn") as PackedScene
    if packed==null or mode.size()!=1:
        fail("Yerel bağımsız paket veya test kipi eksik.");return
    var scene:=packed.instantiate() as Node3D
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
    var ok:=false
    if mode[0]=="legacy":
        ok=(scene.route.size()==1 and scene.checkpoint_scope.is_empty()
            and not is_instance_valid(scene.save_button) and not is_instance_valid(scene.resume_button))
    elif scene.route.size()==2 and not scene.checkpoint_scope.is_empty() and not scene.start_button.disabled:
        match mode[0]:
            "save":ok=await save_first(scene)
            "resume":ok=await recover_and_continue(scene)
            "delete":ok=await final_and_delete(scene)
    scene.queue_free()
    if not ok:
        fail("Açık eylem veya onaylı devam koşulu karşılanmadı: "+mode[0]);return
    print("AURA_PROJECT_CHECKPOINT_OK: ",mode[0])
    quit()
