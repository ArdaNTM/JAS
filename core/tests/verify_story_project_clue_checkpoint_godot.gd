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

func collect_exact(scene: Node3D,index: int) -> bool:
    if scene.stage!=index or not scene.needs_story_clue() or scene.story_label.visible:return false
    var marker:Node3D=scene.story_marker
    var clue:Dictionary=scene.story_clues[index]
    await approach(scene,marker.global_position)
    if not scene.near_story_clue() or scene.story_label.visible:return false
    await tap(KEY_E)
    return (scene.stage==index and scene.story_collected and scene.story_label.visible
        and not marker.visible and clue["metin"] in scene.story_label.text)

func save_middle(scene: Node3D) -> bool:
    scene.start_button.pressed.emit()
    if not await collect_exact(scene,0):return false
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if not await collect_exact(scene,1):return false
    scene.save_button.pressed.emit()
    return scene.read_checkpoint(scene.checkpoint_scope,scene.route.size())==1

func reopen_middle(scene: Node3D) -> bool:
    if scene.stage!=-1 or not scene.resume_button.visible:return false
    scene.resume_button.pressed.emit()
    if (scene.stage!=1 or not scene.needs_story_clue() or scene.story_collected
        or scene.story_label.visible or scene.actor.scene_file_path!="res://karakterler/"+scene.data["oyuncu"]["kimlik"]+".tscn"):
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
    if not await collect_exact(scene,1):return false
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if (scene.stage!=2 or scene.actor!=person or scene.skeleton!=rig or is_instance_valid(old_room)
        or not scene.needs_story_clue() or scene.story_label.visible or "tamamlandı" in scene.note.text):
        return false
    if not await collect_exact(scene,2):return false
    if "3/3 ipucu" not in scene.note.text or scene.action.visible:return false
    await tap(KEY_ESCAPE)
    if scene.stage!=-1 or is_instance_valid(scene.story_marker):return false
    scene.delete_button.pressed.emit()
    scene.confirm_button.pressed.emit()
    return not scene.checkpoint_exists(scene.checkpoint_scope)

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
    if not approved or scene.story_clues.size()!=3 or scene.stage!=-1 or is_instance_valid(scene.story_marker):
        fail("Tam onaylı V3 ipuçları başlamadan oluşmamalı.");return
    var passed:bool=await save_middle(scene) if mode[0]=="save" else mode[0]=="resume" and await reopen_middle(scene)
    scene.queue_free()
    if not passed:
        fail("Kayıttan açılan mekânın ipucu gerçek E eylemini yeniden gerektirmeli: "+mode[0]);return
    print("AURA_PROJECT_STORY_RESUME_OK: ",mode[0])
    quit()
