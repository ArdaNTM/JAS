extends SceneTree
# Run only against the offline redistributable Godot project from the V3 package.
func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA rehber sohbeti: ",reason)
    quit(3)

func key(code: Key,down: bool) -> void:
    var event:=InputEventKey.new()
    event.keycode=code
    event.physical_keycode=code
    event.pressed=down
    Input.parse_input_event(event)
    Input.flush_buffered_events()
    await process_frame

func tap(code: Key) -> void:
    await key(code,true)
    await key(code,false)

func approach(quest: Node) -> bool:
    var destination: Vector3=quest.anchor.global_position
    for axis in [0,2]:
        var goal:float=destination[axis]
        var pos:float=quest.avatar.global_position[axis]
        if absf(goal-pos)<.12:continue
        var control:Key=KEY_RIGHT if axis==0 else KEY_DOWN
        if goal<pos:control=KEY_LEFT if axis==0 else KEY_UP
        await key(control,true)
        for t in 36:
            quest.tick(.10)
            var now:float=quest.avatar.global_position[axis]
            if absf(now-goal)<.14:break
        await key(control,false)
    return quest.near_marker()

func verify() -> void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        fail("Doğrulama bağımsız paket üzerinde çalışmalı.");return
    var packed := load("res://review.tscn") as PackedScene
    if not packed:
        fail("Paketli inceleme sahnesi eksik.");return
    var viewer=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    viewer.set_process(false)
    var quest=viewer.quest
    var plan:Dictionary=viewer.data["quest_route"]["plan"]
    if int(plan["surum"])!=3 or quest.state!="idle" or quest.choices.visible:
        fail("Sohbeti ancak açık V3 rota başlatabilmeli.");return
    quest.intro.pressed.emit()
    var encountered:=0
    var first_dialogue_step:=-1
    for index in plan["adimlar"].size():
        var step:Dictionary=plan["adimlar"][index]
        if quest.cursor!=index or quest.state!="search" or quest.choices.visible:
            fail("Sonraki mekân eski sohbet durumunu taşıyamaz.");return
        var authored:Variant=step["sohbet"]
        if quest.near_marker() or quest.read_button.disabled==false:
            fail("Rehber konuşması başlangıçta erişilebilir olmamalı.");return
        await tap(KEY_E)
        if quest.state!="search" or quest.visited.size()!=index:
            fail("Uzaktan E, konuşma/ilerleme açmamalı.");return
        if not (await approach(quest)):
            fail("Gerçek ok girişi ile ipucuna yaklaşılamadı.");return
        await tap(KEY_E)
        if authored!=null:
            encountered+=1
            if first_dialogue_step<0:first_dialogue_step=index
            var guide:Node3D=viewer.cast_nodes.get(step["karakter"])
            if (quest.state!="dialogue" or not quest.choices.is_visible_in_tree()
                or not is_instance_valid(guide) or quest.dialogue_guide!=guide or not guide.visible
                or guide==quest.avatar or guide.get_meta("aura_spawned_character")!=step["karakter"]
                or not quest.question_label.text.ends_with(authored["soru"])
                or not quest.choice_buttons[0].has_focus() or quest.next_button.visible):
                fail("Gerçek rehber, odak ve soru etiketleri eşleşmiyor.");return
            var before:Vector3=quest.avatar.global_position
            await key(KEY_RIGHT,true)
            quest.tick(.10)
            await key(KEY_RIGHT,false)
            await tap(KEY_E)
            if quest.avatar.global_position!=before or quest.state!="dialogue" or quest.visited.size()!=index:
                fail("Hareket/E, sohbet yanıtını veya ilerlemeyi atlamamalı.");return
            var wrong:=1-int(authored["dogru"])
            var correct:=int(authored["dogru"])
            if quest.choice_buttons[wrong].text!=authored["secenekler"][wrong]:
                fail("Onaylı seçenek metni değişti.");return
            quest.choice_buttons[wrong].grab_focus()
            await tap(KEY_SPACE)
            if quest.state!="dialogue" or quest.choice_feedback.text.is_empty() or quest.visited.size()!=index:
                fail("Yanlış seçenek cevaplandırılsa bile ipucunu açmamalı.");return
            quest.close_dialogue()
            if quest.state!="search" or quest.visited.size()!=index:
                fail("Sohbeti kapatma aramaya dönmeli, ilerleme yazmamalı.");return
            await tap(KEY_E)
            if not quest.choice_feedback.text.is_empty():
                fail("Yeniden açıldığında önceki yanlış seçimin etiketi temizlenmeli.");return
            quest.choice_buttons[correct].grab_focus()
            await tap(KEY_SPACE)
            if (quest.state!="found" or not quest.next_button.has_focus()
                or not quest.clue_label.text.begins_with(authored["yanit"]+"\n")):
                fail("Doğru seçenek yazarın yanıtını açmalı ve sıradaki düğmeye odak taşımalı.");return
        elif quest.state!="found" or quest.choices.visible:
            fail("Sohbetsiz adım doğrudan ipucunu açmalı.");return
        if quest.visited.count(step["mekan"])!=1 or not quest.clue_label.text.ends_with(step["ipucu"]):
            fail("Her onaylı ipucu yalnızca bir kez okunmalı.");return
        quest.next_button.pressed.emit()
    if encountered==0 or quest.state!="finished" or quest.choices.visible:
        fail("Onaylı konuşmalı rota gerçek sahnelerde tamamlanmadı.");return
    quest.restart.pressed.emit()
    for i in first_dialogue_step:
        if not (await approach(quest)):
            fail("Yeniden başlatılan rota bu sahneye ulaşamadı.");return
        await tap(KEY_E)
        quest.next_button.pressed.emit()
    if not (await approach(quest)):
        fail("Yeniden başlatılan rehbere ulaşılamadı.");return
    await tap(KEY_E)
    if quest.state!="dialogue":
        fail("Yeniden oynatma sohbeti çözülmüş saymamalı.");return
    await tap(KEY_ESCAPE)
    if quest.state!="idle" or is_instance_valid(quest.avatar) or quest.choices.visible:
        fail("Escape sohbeti ve geçici oyuncuyu bırakmalı.");return
    print("AURA_GODOT_DIALOGUE_OK: ",encountered,
          " gerçek rehber, ok/E/Boşluk, yanlış seçenek, tekrar deneme, doğru yanıt, ipucu, oda geçişi ve Escape.")
    viewer.free()
    quit()
