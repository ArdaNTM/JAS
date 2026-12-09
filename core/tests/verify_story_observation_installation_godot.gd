extends "res://verify.gd"
# Exercise actual mounted geometry through real keys plus exact saved scope.

func assert_start(scene:Node3D) -> bool:
    scene.start_button.pressed.emit()
    if scene.stage!=0 or not scene.needs_story_clue() or scene.story_props.size()<1:return false
    var first:Node3D=scene.story_props[0]
    if not first.has_meta("aura_ledger_angle") or not verify_ledger_pose(first,false):return false
    if scene.save_button.visible or scene.decision_panel.visible:return false
    await tap(KEY_E)
    return scene.observed_count==0 and not scene.story_label.visible and not first.get_meta("aura_ledger_opened")

func verify() -> void:
    var scene:Node3D=load("res://review.tscn").instantiate()
    root.add_child(scene)
    await process_frame
    scene.set_process(false)
    if not scene.approval_pending or not scene.start_button.disabled or not scene.story_props.is_empty():
        fail("Doğrulamadan önce hiçbir nesne ya da oynama açılmamalı.");return
    if not await scene.approval_finished or not scene.uses_diamond() or scene.ledger_decor.size()!=2:
        fail("İki ayrı fiziksel dekor doğru onayla açılamadı.");return
    var args:=OS.get_cmdline_user_args()
    var target:=int("branch-two" in args)
    if scene.checkpoint_exists(scene.checkpoint_scope) or not await assert_start(scene):
        fail("Başlangıçtan önce veya uzaktan E ile dekor açıldı.");return
    var initial:Node3D=scene.story_props[0]
    if not await collect_story(scene,0) or not initial.get_meta("aura_ledger_opened"):
        fail("İlk fiziksel defter E gözlemiyle açılmadı.");return
    if not await resolve_decision(scene,0):
        fail("Yerel fiziksel gözlem yeni ayrımı açmadı.");return
    if not initial.get_meta("aura_ledger_opened") or not initial.visible:
        fail("Seçim sırasında ilk defter tekrar kapandı.");return
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if scene.stage!=target+1 or is_instance_valid(initial) or scene.story_props[0].has_meta("aura_ledger_angle"):
        fail("Aynı dekor başka dilime taşındı.");return
    if not await collect_story(scene,target+1) or not await resolve_decision(scene,target+1):
        fail("Dekorsuz dalın özgün gözlemi veya kararı değişti.");return
    await approach(scene,scene.gate.global_position)
    await tap(KEY_E)
    if scene.stage!=3 or not scene.story_props[0].has_meta("aura_ledger_angle") or not verify_ledger_pose(scene.story_props[0],false):
        fail("Ortak varışın fiziksel defteri kapalı ve bağımsız başlamadı.");return
    var final:Node3D=scene.story_props[0]
    if not await collect_story(scene,3) or not await resolve_decision(scene,3):
        fail("İkinci fiziksel dekor sonunda açılmadı.");return
    if not final.get_meta("aura_ledger_opened") or not "Öykü rotası tamamlandı" in scene.note.text:
        fail("Yürünebilir asıl rota ve açık nesne durumu birlikte kalmalı.");return
    await tap(KEY_ESCAPE)
    if scene.stage!=-1 or is_instance_valid(final):
        fail("Eski ziyaretin nesnesi kapandıktan sonra kaldı.");return
    if not await assert_start(scene):
        fail("Yeni ziyaret eski açık kapak durumunu devraldı.");return
    print("AURA_PHYSICAL_LEDGER_SCOPE_OK: ",target," · ",scene.checkpoint_scope)
    quit()
