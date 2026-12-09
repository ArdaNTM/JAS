extends SceneTree
# Pass "save", "resume", or "delete" after --. Use the same isolated XDG_DATA_HOME
# across two different Godot processes. Run only on a fresh fixture project.
const MOVE_TIMEOUT=60
var expected_actor:="jale"
var combined_craft:=false

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA görev kaydı: ",reason)
    quit(3)

func tap(quest: Node,key: Key) -> void:
    var input:=InputEventKey.new()
    input.physical_keycode=key
    input.pressed=true
    quest.route_input(input)
    input.pressed=false
    quest.route_input(input)

func advance_axis(quest: Node,target: float,axis: int) -> void:
    var positive:=KEY_RIGHT if axis==0 else KEY_DOWN
    var negative:=KEY_LEFT if axis==0 else KEY_UP
    var input:=InputEventKey.new()
    input.physical_keycode=negative if quest.avatar.global_position[axis]>target else positive
    input.pressed=true
    quest.route_input(input)
    for i in MOVE_TIMEOUT:
        if absf(quest.avatar.global_position[axis]-target)<=.14:break
        quest.tick(.10)
    input.pressed=false
    quest.route_input(input)

func approach(quest: Node,point: Vector3) -> void:
    advance_axis(quest,point.x,0)
    advance_axis(quest,point.z,2)

func save(quest: Node) -> bool:
    var route=load("res://quest_route.gd")
    if quest.state!="idle" or quest.checkpoint_resume.visible or route.save_exists(quest.checkpoint_scope):
        return false
    quest.intro.pressed.emit()
    quest.save_checkpoint()
    if quest.cursor!=0 or quest.checkpoint_save.visible or route.save_exists(quest.checkpoint_scope):
        return false
    approach(quest,quest.anchor.global_position)
    tap(quest,KEY_E)
    if quest.state=="dialogue":
        quest.choice_buttons[int(quest.dialogue["dogru"])].pressed.emit()
    if quest.state!="exit-search" or quest.checkpoint_save.visible:return false
    approach(quest,quest.outbound["node"].global_position)
    tap(quest,KEY_E)
    if quest.cursor!=1 or quest.visited!=["avlu"] or not quest.checkpoint_save.visible:
        return false
    # Deliberately move away from the authored arrival before saving.
    quest.nudge(Vector2(1,0))
    if quest.avatar.global_position.is_equal_approx(quest.inbound["node"].global_position):
        return false
    if route.save_exists(quest.checkpoint_scope):return false
    quest.checkpoint_save.pressed.emit()
    if route.read_save(quest.checkpoint_scope,quest.ordered.size())!=1:return false
    # Same-stage overwrite must succeed, without a second path or temp files.
    quest.checkpoint_save.pressed.emit()
    if not "kaydedildi" in quest.checkpoint_status.text:return false
    quest.exit_button.pressed.emit()
    return quest.state=="idle" and quest.checkpoint_resume.visible and quest.visited.is_empty()

func resume(quest: Node) -> bool:
    var route=load("res://quest_route.gd")
    if quest.state!="idle" or not quest.checkpoint_resume.visible or quest.cursor!=-1:
        return false
    var scope:String=quest.checkpoint_scope
    var foreign:=str("başka kaynak").sha256_text()
    if route.read_save(foreign,quest.ordered.size())!=-1:return false
    var path:String=route.save_path(scope)
    var approved:=FileAccess.get_file_as_bytes(path)
    for damaged in [
        route.encode_save(foreign,1),
        route.encode_save(scope,99),
        route.encode_save(scope,1)+"fazladan alan",
        "x".repeat(300),
    ]:
        var file:=FileAccess.open(path,FileAccess.WRITE)
        if file==null:return false
        file.store_string(damaged)
        file.close()
        quest.checkpoint_resume.pressed.emit()
        if quest.state!="idle" or not quest.visited.is_empty() or quest.cursor!=-1:
            return false
    var file:=FileAccess.open(path,FileAccess.WRITE)
    if file==null:return false
    file.store_buffer(approved)
    file.close()
    quest.checkpoint_resume.pressed.emit()
    if (quest.cursor!=1 or quest.state!="search" or quest.visited!=["avlu"] or
        quest.inbound.get("id","")!="avlu-atolye" or quest.avatar.get_meta("aura_playable_actor","")!=expected_actor):
        return false
    if combined_craft and not reviewed_native_avatar(quest.avatar):
        return false
    var origin:Vector3=quest.inbound["node"].global_position
    var avatar:Vector3=quest.avatar.global_position
    if not Vector2(origin.x,origin.z).is_equal_approx(Vector2(avatar.x,avatar.z)):
        return false
    # Resuming cannot skip the saved room objective or its next physical exit.
    approach(quest,quest.outbound["node"].global_position)
    tap(quest,KEY_E)
    if quest.state!="search" or quest.cursor!=1:return false
    approach(quest,quest.anchor.global_position)
    tap(quest,KEY_E)
    if quest.state!="exit-search" or quest.visited!=["avlu","atolye"]:return false
    approach(quest,quest.outbound["node"].global_position)
    tap(quest,KEY_E)
    if quest.cursor!=2 or quest.state!="search":return false
    approach(quest,quest.anchor.global_position)
    tap(quest,KEY_E)
    quest.next_button.pressed.emit()
    if quest.state!="finished" or quest.visited!=["avlu","atolye","cati"]:return false
    quest.restart.pressed.emit()
    return quest.cursor==0 and quest.visited.is_empty() and quest.state=="search"

func discard(quest: Node) -> bool:
    var route=load("res://quest_route.gd")
    if (quest.state!="idle" or not quest.checkpoint_forget.visible or
        "2/3" not in quest.checkpoint_summary.text):return false
    var scope:String=quest.checkpoint_scope
    # Another manifest with exactly the same route must keep its own slot.
    var other:String=route.save_scope("farklı sahne bildirimi".sha256_text(),quest.host.data["quest_route"]["sha256"])
    if other==scope or not route.write_save(other,2):return false
    var own_path:String=route.save_path(scope)
    var other_path:String=route.save_path(other)
    var already:=FileAccess.get_file_as_bytes(own_path)
    var untouched:=FileAccess.get_file_as_bytes(other_path)
    quest.confirm_checkpoint_delete()
    if FileAccess.get_file_as_bytes(own_path)!=already:return false
    quest.checkpoint_forget.pressed.emit()
    await process_frame
    if not quest.checkpoint_confirmation.visible:return false
    quest.checkpoint_keep.pressed.emit()
    await process_frame
    if quest.checkpoint_confirmation.visible or FileAccess.get_file_as_bytes(own_path)!=already:return false
    quest.checkpoint_forget.pressed.emit()
    await process_frame
    if not quest.checkpoint_confirmation.visible:return false
    tap(quest,KEY_ESCAPE)
    if quest.checkpoint_confirmation.visible or FileAccess.get_file_as_bytes(own_path)!=already:return false
    # Even corrupt signed-scope records remain explicitly deletable and never
    # parsed for content or allowed to mount a room.
    var damaged:=FileAccess.open(own_path,FileAccess.WRITE)
    if damaged==null:return false
    damaged.store_string("okunamayan deneme kaydı")
    damaged.close()
    quest.refresh()
    if not quest.checkpoint_resume.disabled or not quest.checkpoint_forget.visible:return false
    quest.checkpoint_forget.pressed.emit()
    await process_frame
    if not quest.checkpoint_confirmation.visible:return false
    quest.checkpoint_confirm.pressed.emit()
    await process_frame
    var directory:=DirAccess.open("user://")
    if directory==null:return false
    var names:=directory.get_files()
    var part:=Array(names).any(func(name: String)->bool:return name.ends_with(".part"))
    if (quest.checkpoint_confirmation.visible or FileAccess.file_exists(own_path) or part or
        quest.checkpoint_resume.visible or quest.checkpoint_forget.visible or
        FileAccess.get_file_as_bytes(other_path)!=untouched or quest.state!="idle"):
        return false
    # Test cleanup removes only the synthetic independently created slot.
    return route.delete_save(other) and not FileAccess.file_exists(other_path)

func reviewed_native_avatar(avatar: Node3D) -> bool:
    var staged=load("res://staging.gd")
    var scalp_rigs:=0
    var ears:=0
    for node in staged.below(avatar):
        var extras:Dictionary=node.get_meta("extras",{})
        if extras.get("aura_role")=="character-rig":
            if extras.get("aura_story_id")!=expected_actor or extras.get("aura_haircraft_attachment_status")!="uygulandi":
                return false
            scalp_rigs+=1
        if node is MeshInstance3D and node.mesh and node.skin and node.name.begins_with("Kulak"):
            ears+=1
    return scalp_rigs==1 and ears>=2

func verify() -> void:
    var packed := load("res://review.tscn") as PackedScene
    if packed==null:
        fail("Bağımsız 3B inceleme sahnesi eksik.");return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    viewer.set_process(false)
    var options:=OS.get_cmdline_user_args()
    var quest:Node=viewer.quest
    if options.size()==3 and options[2]=="--onayli-kadro":
        combined_craft=true
        expected_actor=options[1]
        if viewer.data["characters"].size()!=25 or quest.playable_id!=expected_actor:
            fail("Birleşik yerel testte onaylı 25 rol veya geliştirilmiş oynanabilir karakter eksik.");return
    if (options.size()!=1 and not combined_craft) or quest.passages.size()!=2 or quest.checkpoint_scope.is_empty():
        fail("Bu kanıt iki geçitli özgün üç mekân paketi gerektiriyor.");return
    var passed:=false
    match options[0]:
        "save":passed=save(quest)
        "resume":passed=resume(quest)
        "delete":passed=await discard(quest)
    viewer.free()
    if not passed:
        fail("Açık üretimden gelen kayıt veya ikinci oturumdaki rota koşulları sağlanmadı: "+options[0]);return
    print("AURA_QUEST_CHECKPOINT_OK: ",options[0])
    quit()
