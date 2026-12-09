extends SceneTree
# Standalone V3 acceptance across separate local processes with one test profile.

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA paket ipucu: ",reason)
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
        var control:Key=KEY_RIGHT if goal>pos else KEY_LEFT
        if axis==2:control=KEY_DOWN if goal>pos else KEY_UP
        await press(control,true)
        for t in 36:
            scene._process(.10)
            var now:float=scene.actor.global_position[axis]
            if absf(now-goal)<.10:break
        await press(control,false)

func collect_exact(scene: Node3D,index: int,target: int=-1) -> bool:
    if scene.stage!=index or not scene.needs_story_clue() or scene.story_label.visible:return false
    var observations:Array=scene.room_observations(index)
    var limit:=observations.size() if target<0 else target
    for j in limit:
        var marker:Node3D=scene.story_marker
        var clue:Dictionary=observations[j]
        if scene.observed_count!=j:return false
        var previous:String=scene.story_label.text
        await approach(scene,marker.global_position)
        if not scene.near_story_clue() or previous!=scene.story_label.text:return false
        await tap(KEY_E)
        if (scene.stage!=index or scene.observed_count!=j+1 or not scene.story_label.visible
            or not clue["metin"] in scene.story_label.text):return false
    return scene.observed_count==limit and scene.story_collected==(limit==observations.size())

func decide_exact(scene: Node3D,index: int) -> bool:
    var authored:Dictionary=scene.story_decision()
    if authored.is_empty():return true
    if not scene.needs_story_decision() or not scene.decision_panel.visible:return false
    scene.cross()
    if scene.stage!=index or scene.decision_done:return false
    var expected:Variant
    var right:int
    if scene.uses_branch_story():
        right=1 if index==0 else 0
        expected=authored["sonuclar"][right]
        var prior:Variant=authored["hatirla"]
        if prior!=null and (scene.decision_trail[0]!=1 or not scene.decision_memory.visible
            or scene.decision_memory.text!=prior["yanitlar"][1]):
            return false
    else:
        right=int(authored["dogru"])
        expected=authored["dogru_yanit"]
    scene.decision_buttons[right].grab_focus()
    await tap(KEY_SPACE)
    return (scene.stage==index and scene.decision_done and not scene.decision_panel.visible
        and scene.decision_reply.visible and scene.decision_reply.text==expected)

func save_middle(scene: Node3D) -> bool:
    scene.start_button.pressed.emit()
    if not await collect_exact(scene,0) or not await decide_exact(scene,0):return false
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if not scene.story_decision().is_empty():
        # Deliberately save after reaching a valid decision; a reopened room
        # only remembers the exact arrival, never the successful answer.
        if not await collect_exact(scene,1) or not await decide_exact(scene,1):return false
    else:
        if not await collect_exact(scene,1,1):return false
        if not scene.story_tracks.is_empty() and (scene.story_collected or scene.room_observations(1).size()<2):
            return false
    scene.save_button.pressed.emit()
    if scene.uses_branch_story():
        return scene.read_branch_checkpoint(scene.checkpoint_scope,scene.route.size())=={"index":1,"choices":[1]}
    return scene.read_checkpoint(scene.checkpoint_scope,scene.route.size())==1

func reopen_middle(scene: Node3D) -> bool:
    if scene.stage!=-1 or not scene.resume_button.visible:return false
    if scene.uses_branch_story():
        var path:="user://"+str(scene.checkpoint_leaf(scene.checkpoint_scope))
        var verified:=FileAccess.get_file_as_bytes(path)
        var malformed=[
            scene.checkpoint_text(scene.checkpoint_scope,1),
            scene.branch_checkpoint_text(scene.checkpoint_scope,1,[0]).replace(":0\n",":a\n"),
            scene.branch_checkpoint_text(scene.checkpoint_scope,1,[1]).replace(":1:1",":2:1"),
            scene.branch_checkpoint_text("d".repeat(64),1,[1])]
        for value in malformed:
            var changed:=FileAccess.open(path,FileAccess.WRITE)
            if changed==null:return false
            changed.store_string(value)
            changed.close()
            scene.refresh_checkpoint()
            if not scene.resume_button.disabled:return false
            scene.resume_checkpoint()
            if scene.stage!=-1 or is_instance_valid(scene.actor):return false
        var restored:=FileAccess.open(path,FileAccess.WRITE)
        if restored==null:return false
        restored.store_buffer(verified)
        restored.close()
        scene.refresh_checkpoint()
    scene.resume_button.pressed.emit()
    if (scene.stage!=1 or not scene.needs_story_clue() or scene.story_collected or scene.observed_count!=0
        or scene.story_label.visible or scene.actor.scene_file_path!="res://karakterler/"+scene.data["oyuncu"]["kimlik"]+".tscn"):
        return false
    if not scene.story_decision().is_empty() and (scene.decision_done or scene.decision_panel.visible or scene.decision_reply.visible):
        return false
    if scene.uses_branch_story() and (scene.decision_trail!=[1] or scene.decision_memory.visible):
        return false
    var person:Node3D=scene.actor
    var rig:Skeleton3D=scene.skeleton
    var old_room:Node3D=scene.room
    var arrival:Vector3=scene.arrival_gate.global_position
    var pos:Vector3=person.global_position
    if not Vector2(pos.x,pos.z).is_equal_approx(Vector2(arrival.x,arrival.z)):return false
    await approach(scene,scene.gate.global_position)
    scene.cross()
    await tap(KEY_E)
    if scene.stage!=1 or not scene.needs_story_clue() or scene.room!=old_room:return false
    if not await collect_exact(scene,1) or not await decide_exact(scene,1):return false
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if (scene.stage!=2 or scene.actor!=person or scene.skeleton!=rig or is_instance_valid(old_room)
        or not scene.needs_story_clue() or scene.story_label.visible or "tamamlandı" in scene.note.text):
        return false
    if not await collect_exact(scene,2) or not await decide_exact(scene,2):return false
    var total:=0
    for i in scene.rooms.size():total+=scene.room_observations(i).size()
    if "%d/%d" % [total,total] not in scene.note.text or scene.action.visible:return false
    await tap(KEY_ESCAPE)
    if scene.stage!=-1 or is_instance_valid(scene.story_marker):return false
    scene.delete_button.pressed.emit()
    scene.confirm_button.pressed.emit()
    return not scene.checkpoint_exists(scene.checkpoint_scope)

func refuse_foreign_checkpoint(scene: Node3D, deliberately_misfiled: bool) -> bool:
    if scene.stage!=-1 or not scene.start_button.visible or scene.start_button.disabled:
        return false
    if scene.checkpoint_exists(scene.checkpoint_scope)!=deliberately_misfiled:
        return false
    if scene.resume_button.visible and not scene.resume_button.disabled:
        return false
    scene.resume_checkpoint()
    if scene.stage!=-1 or is_instance_valid(scene.actor) or is_instance_valid(scene.story_marker):
        return false
    scene.start_button.pressed.emit()
    return scene.stage==0 and scene.needs_story_clue() and not scene.story_collected

func verify() -> void:
    var mode:=OS.get_cmdline_user_args()
    var packed := load("res://review.tscn") as PackedScene
    if packed==null or mode.size()!=1:
        fail("Yerel bağımsız paket veya test kipi eksik.");return
    var scene:=packed.instantiate() as Node3D
    root.add_child(scene)
    await process_frame
    scene.set_process(false)
    if not scene.approval_pending or not scene.start_button.disabled or is_instance_valid(scene.story_marker):
        fail("Doğrulamadan önce hiçbir ipucu veya oynanabilir sahne açılmamalı.");return
    var approved:bool=await scene.approval_finished
    if not approved or not scene.story_enabled() or scene.rooms.size()!=3 or scene.stage!=-1 or is_instance_valid(scene.story_marker):
        fail("Tam onaylı V3 ipuçları başlamadan oluşmamalı.");return
    var passed:bool
    match mode[0]:
        "save":passed=await save_middle(scene)
        "resume":passed=await reopen_middle(scene)
        "foreign":passed=refuse_foreign_checkpoint(scene,false)
        "misfiled":passed=refuse_foreign_checkpoint(scene,true)
        _:passed=false
    scene.queue_free()
    if not passed:
        fail("Kayıttan açılan mekânın ipucu gerçek E eylemini yeniden gerektirmeli: "+mode[0]);return
    print("AURA_PROJECT_STORY_RESUME_OK: ",mode[0])
    quit()
