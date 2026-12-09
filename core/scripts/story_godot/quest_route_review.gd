extends VBoxContainer
## Bounded scene game. Checkpoints are local and explicitly written or resumed.
const Route = preload("res://quest_route.gd")
const Gates = preload("res://quest_passages.gd")
const StoryActor = preload("res://quest_actor.gd")
const MOVES={
    KEY_LEFT:Vector2(-1,0),KEY_A:Vector2(-1,0),
    KEY_RIGHT:Vector2(1,0),KEY_D:Vector2(1,0),
    KEY_UP:Vector2(0,-1),KEY_W:Vector2(0,-1),
    KEY_DOWN:Vector2(0,1),KEY_S:Vector2(0,1),
}
var host:Node3D
var ordered:Array=[]
var passages:Array=[]
var inbound:Dictionary={}
var outbound:Dictionary={}
var gate_display:Node3D
var arrival_label:=Label.new()
var checkpoint_resume:=Button.new()
var checkpoint_save:=Button.new()
var checkpoint_status:=Label.new()
var checkpoint_summary:=Label.new()
var checkpoint_forget:=Button.new()
var checkpoint_confirmation:=VBoxContainer.new()
var checkpoint_confirm:=Button.new()
var checkpoint_keep:=Button.new()
var queued_checkpoint_delete:=""
var checkpoint_scope:=""
var title_text:=""
var cursor:=-1
var state:="idle"
var entering:=false
var held:Dictionary={}
var visited:Array=[]
var tokens:Node3D
var avatar:Node3D
var playable_id:=""
var play_mount:Dictionary={}
var tap_pose_time:=0.
var beacon:MeshInstance3D
var anchor:Node3D
var dialogue_guide:Node3D
var dialogue:Dictionary={}
var question_label:=Label.new()
var choice_feedback:=Label.new()
var choices:=VBoxContainer.new()
var choice_buttons:Array[Button]=[]
var intro:=Button.new()
var restart:=Button.new()
var exit_button:=Button.new()
var read_button:=Button.new()
var next_button:=Button.new()
var motion_row:=HBoxContainer.new()
var objective_label:=Label.new()
var clue_label:=Label.new()
var feedback:=Label.new()

func _ready() -> void:
    name="GorevRotasi"
    var heading:=HBoxContainer.new()
    add_child(heading)
    add_button(heading,intro,"Görev rotasını başlat",start)
    add_button(heading,restart,"Baştan başla",start)
    add_button(heading,exit_button,"Rotadan çık",leave)
    var checkpoint_row:=HBoxContainer.new()
    add_child(checkpoint_row)
    add_button(checkpoint_row,checkpoint_resume,"Kayıttan devam",resume_checkpoint)
    add_button(checkpoint_row,checkpoint_save,"Mekân başlangıcını kaydet",save_checkpoint)
    add_button(checkpoint_row,checkpoint_forget,"Kaydı sil…",ask_checkpoint_delete)
    checkpoint_resume.tooltip_text="Bu yerel pakette kayıtlı mekânın başından aç."
    checkpoint_save.tooltip_text="Yalnız bu mekânın başlangıcı kaydolur; konum ve yarım konuşma kaydolmaz."
    checkpoint_status.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    checkpoint_summary.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    add_child(checkpoint_summary)
    add_child(checkpoint_status)
    add_child(checkpoint_confirmation)
    var warning:=Label.new()
    warning.text="Bu paketin yerel kaydı silinsin mi? Öykü, sahneler ve diğer kayıtlar değişmez."
    warning.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    checkpoint_confirmation.add_child(warning)
    var decision:=HBoxContainer.new()
    checkpoint_confirmation.add_child(decision)
    add_button(decision,checkpoint_keep,"Vazgeç",cancel_checkpoint_delete)
    add_button(decision,checkpoint_confirm,"Bu kaydı sil",confirm_checkpoint_delete)
    checkpoint_confirmation.hide()
    add_child(objective_label)
    add_child(clue_label)
    add_child(arrival_label)
    add_child(feedback)
    for label in [objective_label,clue_label,arrival_label,feedback]:
        label.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    add_child(choices)
    choices.add_child(question_label)
    choices.add_child(choice_feedback)
    for label in [question_label,choice_feedback]:
        label.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    for index in range(2):
        var option:=Button.new()
        option.custom_minimum_size.y=34.
        option.pressed.connect(answer_choice.bind(index))
        choices.add_child(option)
        choice_buttons.append(option)
    var back:=Button.new()
    back.text="Sohbeti kapat"
    back.custom_minimum_size.y=34.
    back.pressed.connect(close_dialogue)
    choices.add_child(back)
    add_child(motion_row)
    for move in [["Sol",Vector2(-1,0)],["Sağ",Vector2(1,0)],
                 ["İleri",Vector2(0,-1)],["Geri",Vector2(0,1)]]:
        add_button(motion_row,Button.new(),move[0],nudge.bind(move[1]))
    add_button(motion_row,read_button,"İpucunu incele",collect)
    add_button(motion_row,next_button,"Sonraki mekân",proceed)
    refresh()

func configure(view: Node3D, data: Dictionary) -> void:
    host=view
    var plan:Dictionary=data.get("plan",{})
    ordered=plan.get("adimlar",[])
    passages=plan.get("gecitler",[])
    title_text=plan.get("ad","")
    playable_id=plan.get("oyuncu","")
    visible=not ordered.is_empty()
    intro.tooltip_text=title_text
    checkpoint_scope=Route.save_scope(view.data.get("manifest_sha256",""),data.get("sha256",""))
    refresh()

func add_button(row: HBoxContainer,button: Button,title: String,on_press: Callable) -> void:
    button.text=title
    button.custom_minimum_size.y=34.
    button.pressed.connect(on_press)
    row.add_child(button)

func is_active() -> bool:
    return state!="idle"

func refresh() -> void:
    intro.visible=state=="idle"
    refresh_checkpoint()
    checkpoint_save.visible=can_checkpoint()
    checkpoint_status.visible=not checkpoint_status.text.is_empty()
    restart.visible=state in ["found","exit-search","finished"]
    exit_button.visible=state!="idle"
    motion_row.visible=state in ["search","exit-search","found"]
    objective_label.visible=state!="idle"
    clue_label.visible=state in ["found","exit-search","finished"]
    arrival_label.visible=is_active() and not arrival_label.text.is_empty()
    feedback.visible=state in ["search","exit-search"]
    choices.visible=state=="dialogue"
    read_button.visible=state in ["search","exit-search"]
    next_button.visible=state=="found"
    next_button.text="Rotayı tamamla" if cursor==ordered.size()-1 else "Sonraki mekân"
    read_button.disabled=not near_input()

func room_prefix(count: int) -> Array:
    var prefix:Array=[]
    for i in count:
        prefix.append(ordered[i]["mekan"])
    return prefix

func can_checkpoint() -> bool:
    # The current objective is deliberately not yet completed. No transient
    # position, dialogue, authored text, or player-provided path is persisted.
    return (not checkpoint_scope.is_empty() and state=="search" and cursor>0 and
        cursor<ordered.size() and visited==room_prefix(cursor) and is_instance_valid(avatar))

func refresh_checkpoint() -> void:
    var recorded:=state=="idle" and Route.save_exists(checkpoint_scope)
    checkpoint_resume.visible=recorded
    checkpoint_forget.visible=recorded
    checkpoint_summary.visible=recorded
    if not recorded:return
    var index:=Route.read_save(checkpoint_scope,ordered.size())
    checkpoint_resume.disabled=index<1
    checkpoint_summary.text=("Yerel kayıt · %d/%d. mekânın başı." % [index+1,ordered.size()] if index>=1 else
        "Bu paketin yerel kaydı okunamıyor. Silebilir veya rotaya baştan başlayabilirsin.")

func ask_checkpoint_delete() -> void:
    if state!="idle" or not Route.save_exists(checkpoint_scope):return
    queued_checkpoint_delete=checkpoint_scope
    checkpoint_confirmation.show()
    checkpoint_keep.grab_focus()

func cancel_checkpoint_delete() -> void:
    var was_open:=checkpoint_confirmation.visible
    queued_checkpoint_delete=""
    checkpoint_confirmation.hide()
    if was_open and checkpoint_forget.visible:checkpoint_forget.grab_focus()

func confirm_checkpoint_delete() -> void:
    var selected:=queued_checkpoint_delete if checkpoint_confirmation.visible else ""
    queued_checkpoint_delete=""
    checkpoint_confirmation.hide()
    if state!="idle" or selected.is_empty() or selected!=checkpoint_scope:return
    checkpoint_status.text=("Bu paketin yerel kaydı silindi." if Route.delete_save(selected) else
        "Bu paketin yerel kaydı silinemedi.")
    refresh()
    if not checkpoint_forget.visible:intro.grab_focus()

func save_checkpoint() -> void:
    if not can_checkpoint():return
    if Route.write_save(checkpoint_scope,cursor):
        checkpoint_status.text="Mekân başlangıcı bu cihaza kaydedildi · %d/%d." % [cursor+1,ordered.size()]
    else:
        checkpoint_status.text="Yerel görev kaydı yazılamadı. Oyun ilerlemesi değişmedi."
    refresh()
    # Do not keep a direction held if keyboard focus moves to a button.
    held.clear()

func resume_checkpoint() -> void:
    if state!="idle" or checkpoint_scope.is_empty():return
    cancel_checkpoint_delete()
    var index:=Route.read_save(checkpoint_scope,ordered.size())
    if index<1:
        checkpoint_status.text="Bu pakete ait geçerli bir görev kaydı bulunamadı."
        refresh()
        return
    var edge:String="" if passages.is_empty() else passages[index-1]["kimlik"]
    visited=room_prefix(index)
    mount_step(index,edge)
    checkpoint_status.text=("Yerel kayıttan açıldı · bu mekânın başındasın." if state=="search" else
        "Kayıtlı mekân açılamadı. Baştan başlayabilirsin.")
    checkpoint_resume.release_focus()
    refresh()

func clear_tokens() -> void:
    StoryActor.restore(play_mount)
    play_mount.clear()
    tap_pose_time=0.
    if is_instance_valid(tokens):
        tokens.free()
    tokens=null
    gate_display=null
    inbound={}
    outbound={}
    arrival_label.text=""
    anchor=null
    dialogue_guide=null
    dialogue.clear()
    avatar=null
    beacon=null
    held.clear()

func cancel() -> void:
    clear_tokens()
    checkpoint_status.text=""
    cursor=-1
    state="idle"
    visited.clear()
    clue_label.text=""
    objective_label.text=""
    feedback.text=""
    refresh()

func leave() -> void:
    cancel()
    if is_instance_valid(host):host.aim_camera()

func start() -> void:
    if ordered.is_empty() or not is_instance_valid(host):return
    queued_checkpoint_delete=""
    checkpoint_confirmation.hide()
    checkpoint_status.text=""
    visited.clear()
    open_step(0)

func open_step(index: int, approved_edge: String="") -> void:
    if index<0 or index>=ordered.size():return
    if not passages.is_empty() and index>0:
        if index!=cursor+1 or not near_exit() or outbound.get("id","")!=approved_edge:return
    elif index>0 and (state!="found" or index!=cursor+1 or visited!=room_prefix(index)):
        return
    mount_step(index,approved_edge)

func mount_step(index: int, approved_edge: String) -> void:
    clear_tokens()
    var step:Dictionary=ordered[index]
    entering=true
    var found:Dictionary=host.open_quest_room(step["mekan"])
    entering=false
    var target:=found.get("marker") as Node3D
    var authored:Variant=step.get("sohbet")
    if (not target or found.get("index")!=index or found.get("player","")!=playable_id
        or found.get("dialogue",false)!=(authored!=null)):
        cancel()
        host.status.text="Onaylı görev işareti bu mekânda açılamadı."
        return
    if not passages.is_empty():
        var linked:Dictionary=found.get("passages",{})
        inbound=linked.get("varis",{})
        outbound=linked.get("cikis",{})
        var valid_arrival:bool=inbound.is_empty() if index==0 else inbound.get("id","")==approved_edge
        var valid_exit:bool=outbound.is_empty() if index==ordered.size()-1 else outbound.get("id","")==passages[index]["kimlik"]
        if not valid_arrival or not valid_exit:
            cancel()
            host.status.text="Onaylı geçit uçları bu mekânda açılamadı."
            return
    if authored!=null:
        dialogue_guide=host.cast_nodes.get(step["karakter"]) as Node3D
        if not is_instance_valid(dialogue_guide) or not dialogue_guide.is_visible_in_tree():
            cancel()
            host.status.text="Onaylı sohbet rehberi bu mekânda açılamadı."
            return
        dialogue=authored.duplicate()
    read_button.text="Rehberle konuş" if authored!=null else "İpucunu incele"
    cursor=index
    state="search"
    anchor=target
    tokens=Node3D.new()
    tokens.name="GeciciGorevIsaretleri"
    host.active_room.add_child(tokens)
    if playable_id.is_empty():
        avatar=Route.beacon(.102,Color("#40ded3"),true)
        tokens.add_child(avatar)
        avatar.global_position=Route.spawn(anchor.global_position)
    else:
        var resident:=host.cast_nodes.get(playable_id) as Node3D
        play_mount=StoryActor.mount(tokens,anchor,playable_id,host.data["characters"],resident)
        if play_mount.is_empty():
            cancel()
            host.status.text="Onaylı oynanabilir karakterin yerel sahnesi açılamadı."
            return
        avatar=play_mount["person"]
        if not inbound.is_empty():
            var arrived:Node3D=inbound["node"]
            var origin:=avatar.global_position
            origin.x=arrived.global_position.x
            origin.z=arrived.global_position.z
            avatar.global_position=origin
            arrival_label.text="Varış · "+inbound["title"]
            mount_gate(inbound,false)
        var toward=anchor.global_position-avatar.global_position
        StoryActor.pose(play_mount,"Bekleme",Vector2(toward.x,toward.z))
    if not outbound.is_empty():gate_display=mount_gate(outbound,true)
    beacon=Route.beacon(.22,Color("#ffce6b"),false)
    tokens.add_child(beacon)
    beacon.global_position=anchor.global_position
    var player_title: String=StoryActor.record(host.data["characters"],playable_id).get("name","")
    var label:=title_text if player_title.is_empty() else title_text+" · "+player_title
    objective_label.text="%s · %d/%d — %s" % [label,cursor+1,ordered.size(),step["hedef"]]
    clue_label.text=""
    host.frame_quest()
    refresh_distance()
    refresh()
    intro.release_focus()
    next_button.release_focus()

func mount_gate(end: Dictionary,leaving: bool) -> Node3D:
    var shape:=Gates.visual(end["title"],leaving)
    tokens.add_child(shape)
    shape.global_position=end["node"].global_position
    return shape

func near_exit() -> bool:
    if state!="exit-search" or outbound.is_empty() or not is_instance_valid(avatar):return false
    var exit_anchor:=outbound.get("node") as Node3D
    return is_instance_valid(exit_anchor) and Route.distance_to_clue(avatar.global_position,exit_anchor.global_position)<=Gates.RADIUS

func near_input() -> bool:
    return near_exit() if state=="exit-search" else near_marker()

func near_marker() -> bool:
    return state=="search" and is_instance_valid(avatar) and is_instance_valid(anchor) and         Route.distance_to_clue(avatar.global_position,anchor.global_position)<=Route.VISIT_RADIUS

func refresh_distance() -> void:
    if not is_instance_valid(avatar) or not is_instance_valid(anchor):return
    read_button.disabled=not near_input()
    if state=="exit-search":
        var gate_node:=outbound.get("node") as Node3D
        if not is_instance_valid(gate_node):return
        var remaining:=Route.distance_to_clue(avatar.global_position,gate_node.global_position)
        var title:String=outbound["title"]
        feedback.text=title+" · E ile geç" if near_exit() else "%s · çıkışa yürü · %.1f m" % [title,remaining]
        return
    var distance:=Route.distance_to_clue(avatar.global_position,anchor.global_position)
    if near_marker():
        feedback.text="Rehber yakın · E ile konuş." if not dialogue.is_empty() else "İpucu yakın · E ile incele."
    else:
        feedback.text="Ok tuşlarıyla altın halkaya yaklaş · %.1f m" % distance

func nudge(direction: Vector2) -> void:
    if not state in ["search","exit-search"] or not is_instance_valid(avatar):return
    var before:=avatar.global_position
    avatar.global_position=Route.travel(before,direction,.28)
    if not avatar.global_position.is_equal_approx(before):
        StoryActor.pose(play_mount,"Adım",direction)
        tap_pose_time=.22
    refresh_distance()

func route_input(event: InputEventKey) -> bool:
    var code:=event.physical_keycode if event.physical_keycode!=0 else event.keycode
    if code==KEY_ESCAPE and event.pressed and checkpoint_confirmation.visible:
        cancel_checkpoint_delete()
        return true
    if code==KEY_ESCAPE and event.pressed and is_active():
        leave()
        return true
    if state=="dialogue":
        return code==KEY_E or MOVES.has(code)
    if not state in ["search","exit-search"]:return false
    if code==KEY_E:
        if event.pressed and not event.echo:collect()
        return true
    if not MOVES.has(code):return false
    if event.pressed:
        held[code]=true
    else:
        held.erase(code)
        if held.is_empty() and tap_pose_time<=0.:StoryActor.pose(play_mount,"Bekleme")
    return true

func tick(delta: float) -> void:
    if not state in ["search","exit-search"] or not is_instance_valid(avatar) or not is_finite(delta):return
    var direction:=Vector2.ZERO
    for code in held:
        direction+=MOVES[code]
    var elapsed:=clampf(delta,0.,.1)
    if direction==Vector2.ZERO:
        tap_pose_time=maxf(0.,tap_pose_time-elapsed)
        if tap_pose_time<=0.:StoryActor.pose(play_mount,"Bekleme")
        return
    var before:=avatar.global_position
    avatar.global_position=Route.travel(before,direction,1.55*elapsed)
    if avatar.global_position.is_equal_approx(before):
        StoryActor.pose(play_mount,"Bekleme")
    else:
        StoryActor.pose(play_mount,"Adım",direction)
    refresh_distance()

func collect() -> void:
    if state=="exit-search":
        cross_passage()
        return
    if not near_marker():return
    if not dialogue.is_empty():
        if not is_instance_valid(dialogue_guide) or not dialogue_guide.is_visible_in_tree():
            return
        state="dialogue"
        held.clear()
        tap_pose_time=0.
        StoryActor.pose(play_mount,"Bekleme")
        var label: String=StoryActor.record(host.data["characters"],ordered[cursor]["karakter"]).get("name","")
        question_label.text=label+" · "+dialogue["soru"]
        choice_feedback.text=""
        for index in range(2):
            var option:=choice_buttons[index]
            # Button text does not allow rich text. Bound displayed width; full text also in tooltip.
            option.text=dialogue["secenekler"][index]
            option.tooltip_text=option.text
            option.text_overrun_behavior=TextServer.OVERRUN_TRIM_ELLIPSIS
        refresh()
        choice_buttons[0].grab_focus()
        return
    reveal_clue()

func close_dialogue() -> void:
    if state!="dialogue":return
    state="search"
    refresh_distance()
    refresh()
    read_button.grab_focus()

func answer_choice(index: int) -> void:
    if (state!="dialogue" or index<0 or index>1 or not is_instance_valid(dialogue_guide)
        or not dialogue_guide.is_visible_in_tree()):
        return
    if index!=dialogue["dogru"]:
        choice_feedback.text="Bu seçenek ipucuyla uyuşmuyor. Diğer seçeneği deneyebilirsin."
        return
    reveal_clue(dialogue["yanit"])
    if state=="found":next_button.grab_focus()

func reveal_clue(reply: String="") -> void:
    state="found" if outbound.is_empty() else "exit-search"
    if state=="exit-search":read_button.text="Geçitten ilerle"
    held.clear()
    tap_pose_time=0.
    StoryActor.pose(play_mount,"Bekleme")
    visited.append(ordered[cursor]["mekan"])
    clue_label.text=(reply+"\n" if not reply.is_empty() else "")+"İpucu: "+ordered[cursor]["ipucu"]
    if is_instance_valid(beacon):
        beacon.visible=false
    refresh_distance()
    refresh()

func cross_passage() -> void:
    if not near_exit() or cursor<0 or cursor>=passages.size():return
    var edge:Dictionary=passages[cursor]
    if outbound.get("id","")!=edge["kimlik"] or edge["cikis"]["mekan"]!=ordered[cursor]["mekan"]:return
    open_step(cursor+1,edge["kimlik"])

func proceed() -> void:
    if state!="found":return
    if cursor+1<ordered.size():
        open_step(cursor+1)
        return
    state="finished"
    clear_tokens()
    objective_label.text="Görev tamamlandı · %d/%d ipucu" % [visited.size(),ordered.size()]
    refresh()

func _notification(what: int) -> void:
    if what==NOTIFICATION_APPLICATION_FOCUS_OUT:
        held.clear()
