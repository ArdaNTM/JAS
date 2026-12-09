extends SceneTree
# Independent test script. Uses only verified portable project components and
# a synthetic test profile, never a user's files/physical hardware.

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA ayrım kapsamı doğrulanamadı: ",reason)
    quit(3)

func tap(key: Key) -> void:
    var event:=InputEventKey.new()
    event.keycode=key
    event.physical_keycode=key
    event.pressed=true
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    await process_frame
    event.pressed=false
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    await process_frame

func verify() -> void:
    var args:=OS.get_cmdline_user_args()
    var packed := load("res://review.tscn") as PackedScene
    if packed==null or args.size()!=1 or args[0] not in ["empty","misfiled"]:
        fail("Yerel ayrım veya deneme kipi yanlış.");return
    var scene:=packed.instantiate() as Node3D
    root.add_child(scene)
    await process_frame
    scene.set_process(false)
    if not scene.approval_pending or not scene.start_button.disabled or is_instance_valid(scene.actor):
        fail("Onay doğrulanmadan oyuncu açıldı.");return
    var approved:bool=await scene.approval_finished
    if not approved or not scene.uses_diamond() or scene.rooms.size()!=4 or scene.stage!=-1:
        fail("İstenen ayrı V7 makbuzu açılmadı.");return
    if scene.checkpoint_exists(scene.checkpoint_scope)!=(args[0]=="misfiled"):
        fail("Tam ve yanlış yaprak kanıtı farklı olmalı.");return
    if scene.resume_button.visible and not scene.resume_button.disabled:
        fail("Önceki rota eski ayrımdan devam etmeye izin verdi.");return
    scene.resume_checkpoint()
    if scene.stage!=-1 or is_instance_valid(scene.actor) or is_instance_valid(scene.room):
        fail("Eski varış yeni seçimin önüne geçti.");return
    scene.start_button.pressed.emit()
    if scene.stage!=0 or not scene.needs_story_clue() or scene.story_label.visible or scene.save_button.visible        or is_instance_valid(scene.gate) or scene.decision_panel.visible:
        fail("Yeni ortak gözlemden önce kapı, karar veya kayıt açıldı.");return
    await tap(KEY_E)
    if scene.stage!=0 or scene.observed_count!=0 or scene.save_button.visible:
        fail("Uzaktan E yeni ortak gözlemi veya kayıt noktasını açtı.");return
    if scene.room_observations(0)[0]["ad"]!="Yeni ortak kayıt":
        fail("Yeni Godot paketi eski ortak ipucunu taşıdı.");return
    print("AURA_DIAMOND_FOREIGN_OK: ",args[0])
    quit()
