extends Node3D
## Exact approved scene slices and one continuous original source player.
signal approval_finished(accepted: bool)
var approval_pending:=true
const MOVE={
    KEY_LEFT:Vector2(-1,0),KEY_A:Vector2(-1,0),
    KEY_RIGHT:Vector2(1,0),KEY_D:Vector2(1,0),
    KEY_UP:Vector2(0,-1),KEY_W:Vector2(0,-1),
    KEY_DOWN:Vector2(0,1),KEY_S:Vector2(0,1),
}
const RADIUS:=.30
const CHECKPOINT_LIMIT:=96
const CHECKPOINT_FORMAT:="aura-paket-gecidi-v1:"
const DIAMOND_CHECKPOINT_FORMAT:="aura-paket-ayrim-v1:"
const BRANCH_CHECKPOINT_FORMAT:="aura-paket-karar-v1:"
var data:Dictionary={}
var rooms:Array[PackedScene]=[]
var route:Array=[]
var diamond_layout:Array=[]
var active_entry:Dictionary={}
var story_clues:Array=[]
var story_tracks:Array=[]
var story_props:Array[Node3D]=[]
var observed_count:=0
var decision_done:=false
var decision_selection:=-1
var decision_trail:Array=[]
var decision_memory:Label
var decision_panel:VBoxContainer
var decision_prompt:Label
var decision_evidence:Label
var decision_feedback:Label
var decision_reply:Label
var decision_buttons:Array[Button]=[]
var story_marker:Node3D
var story_collected:=false
var story_label:Label
var room:Node3D
var actor:Node3D
var skeleton:Skeleton3D
var player:AnimationPlayer
var gate:Node3D
var arrival_gate:Node3D
var camera:=Camera3D.new()
var held:Dictionary={}
var stage:=-1
var expected_sha:=""
var note:=Label.new()
var action:=Button.new()
var start_button:=Button.new()
var controls:=HBoxContainer.new()
var checkpoint_scope:=""
var pending_delete:=""
var checkpoint_row:HBoxContainer
var save_button:Button
var resume_button:Button
var delete_button:Button
var keep_button:Button
var confirm_button:Button
var delete_panel:VBoxContainer
var checkpoint_summary:Label
var checkpoint_message:Label

func _ready() -> void:
    add_child(camera)
    camera.current=true
    camera.fov=52.
    camera.look_at_from_position(Vector3(0,5.14,5.48),Vector3(0,.21,1.62))
    var sky:=WorldEnvironment.new()
    var environment:=Environment.new()
    environment.background_mode=Environment.BG_COLOR
    environment.background_color=Color("#151e2c")
    environment.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR
    environment.ambient_light_color=Color("#d3e2f4")
    environment.ambient_light_energy=.72
    sky.environment=environment
    add_child(sky)
    var light:=DirectionalLight3D.new()
    light.rotation_degrees=Vector3(-52.,-27.,0.)
    light.light_energy=.94
    add_child(light)
    var layer:=CanvasLayer.new()
    add_child(layer)
    var panel:=PanelContainer.new()
    panel.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
    layer.add_child(panel)
    var stack:=VBoxContainer.new()
    panel.add_child(stack)
    var title:=Label.new()
    title.text="AURA · Onaylı paket geçidi"
    stack.add_child(title)
    note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    stack.add_child(note)
    start_button.text="Geçit incelemesini başlat"
    start_button.disabled=true
    start_button.pressed.connect(start)
    stack.add_child(start_button)
    stack.add_child(controls)
    for item in [["Sol",Vector2(-1,0)],["Sağ",Vector2(1,0)],
                 ["İleri",Vector2(0,-1)],["Geri",Vector2(0,1)]]:
        var b:=Button.new()
        b.text=item[0]
        b.pressed.connect(move_once.bind(item[1],.26))
        controls.add_child(b)
    action.pressed.connect(interact)
    controls.add_child(action)
    controls.visible=false
    note.text="Onaylı rota ve yerel sahneler doğrulanıyor…"
    # Allow one ordinary frame to lay out and display the disabled view.
    # Never yield between receipt/file checks and native resource loading:
    # this remains the same all-or-nothing verified asset operation.
    await get_tree().process_frame
    await get_tree().process_frame
    var approved:=read_approved()
    approval_pending=false
    if not approved:
        blocked()
        approval_finished.emit(false)
        return
    start_button.disabled=false
    note.text=("İki onaylı yoldan birini seç ve ortak mekânda yeniden buluş. Bir oyunda yalnız seçilen dal açılır."
        if uses_diamond() else "Aynı oyuncuyla %d ayrı mekânı incele. Her geçiş yalnız sıradaki onaylı eşikte açılır." % rooms.size())
    if story_enabled():
        note.text+=(" Önce her mekândaki nesneleri sırayla incele." if not story_tracks.is_empty()
            else " Önce mor işaretlerdeki ipuçlarını bul.")
        story_label=Label.new()
        story_label.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
        stack.add_child(story_label)
        story_label.hide()
    if int(data["surum"]) in [5,6,7]:
        setup_story_decisions(stack)
    if int(data["surum"]) in [2,3,4,5,6,7]:
        var checkpoint_route:=expected_sha
        if not ledger_decor.is_empty():
            checkpoint_route=(expected_sha+":"+str(data["defter_dekoru"]["onay_sha256"])).sha256_text()
        if not room_light_plans.is_empty():
            checkpoint_route=(checkpoint_route+":isik:"+str(data["sahne_isigi"]["onay_sha256"])).sha256_text()
        checkpoint_scope=route_checkpoint_scope(data["calisma_sha256"],checkpoint_route)
        if not checkpoint_scope.is_empty():
            setup_checkpoint(stack)
            refresh_checkpoint()
    approval_finished.emit(true)

func setup_story_decisions(stack: VBoxContainer) -> void:
    decision_panel=VBoxContainer.new()
    decision_prompt=Label.new()
    decision_evidence=Label.new()
    decision_memory=Label.new()
    decision_feedback=Label.new()
    decision_reply=Label.new()
    stack.add_child(decision_panel)
    decision_panel.add_child(decision_prompt)
    decision_panel.add_child(decision_memory)
    var evidence_view:=ScrollContainer.new()
    evidence_view.custom_minimum_size.y=108.
    evidence_view.horizontal_scroll_mode=ScrollContainer.SCROLL_MODE_DISABLED
    evidence_view.focus_mode=Control.FOCUS_ALL
    evidence_view.tooltip_text="Bu mekânda topladığın gözlemler. Ok tuşlarıyla kaydır."
    decision_panel.add_child(evidence_view)
    decision_evidence.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    evidence_view.add_child(decision_evidence)
    for i in 2:
        var choice:=Button.new()
        choice.custom_minimum_size.y=34.
        choice.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
        choice.pressed.connect(choose_story_decision.bind(i))
        decision_panel.add_child(choice)
        decision_buttons.append(choice)
    decision_panel.add_child(decision_feedback)
    stack.add_child(decision_reply)
    for label in [decision_prompt,decision_evidence,decision_memory,decision_feedback,decision_reply]:
        label.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    reset_story_decision()

func reset_story_decision() -> void:
    decision_done=false
    decision_selection=-1
    if not is_instance_valid(decision_panel):return
    decision_panel.hide()
    decision_evidence.text=""
    decision_memory.text=""
    decision_memory.hide()
    decision_feedback.text=""
    decision_reply.text=""
    decision_reply.hide()

func story_decision() -> Dictionary:
    if stage<0 or stage>=story_tracks.size():return {}
    return story_tracks[stage].get("karar",{})

func uses_branch_story() -> bool:
    return int(data.get("surum",0)) in [6,7]

func uses_diamond() -> bool:
    return int(data.get("surum",0))==7

func active_edge() -> Dictionary:
    if stage<0:return {}
    if uses_diamond():
        if stage==0 and decision_selection in [0,1]:return route[decision_selection]
        if stage in [1,2]:return route[stage+1]
        return {}
    return route[stage] if stage<route.size() else {}

func needs_story_decision() -> bool:
    return story_collected and not decision_done and not story_decision().is_empty()

func show_story_decision() -> void:
    if not needs_story_decision():return
    var choice:=story_decision()
    decision_prompt.text="Yerel karar · "+choice["soru"]
    var memory:Variant=choice.get("hatirla")
    if uses_branch_story() and memory!=null:
        var ordinal:=int(memory["onceki"])
        if ordinal>=0 and ordinal<decision_trail.size():
            var previous:=int(decision_trail[ordinal])
            decision_memory.text=memory["yanitlar"][previous]
            decision_memory.show()
    var gathered:=room_observations(stage)
    var evidence:=PackedStringArray(["Karar dayanakları"])
    for i in observed_count:
        evidence.append("%d. %s — %s" % [i+1,gathered[i]["ad"],gathered[i]["metin"]])
    decision_evidence.text="\n".join(evidence)
    for i in 2:
        decision_buttons[i].text=choice["secenekler"][i]
    held.clear()
    play("Bekleme")
    decision_panel.show()
    decision_buttons[0].grab_focus()

func choose_story_decision(index: int) -> void:
    if (index<0 or index>=2 or not needs_story_decision() or not decision_panel.visible
        or observed_count!=room_observations(stage).size()):return
    var choice:=story_decision()
    if not uses_branch_story() and index!=int(choice["dogru"]):
        decision_feedback.text=choice["yanlis_yanit"]
        return
    decision_done=true
    decision_selection=index
    decision_panel.hide()
    decision_reply.text=choice["sonuclar"][index] if uses_branch_story() else choice["dogru_yanit"]
    decision_reply.show()
    if uses_diamond() and stage==0:
        # Only the portal bound to the exact approved choice becomes active.
        # Choosing does not mount anything. The player must reach it and use E.
        gate=place_gate(active_edge()["cikis"],Color("#edb670"))
    refresh()
    if action.visible:action.grab_focus()

func setup_checkpoint(stack: VBoxContainer) -> void:
    checkpoint_row=HBoxContainer.new()
    save_button=Button.new()
    resume_button=Button.new()
    delete_button=Button.new()
    keep_button=Button.new()
    confirm_button=Button.new()
    delete_panel=VBoxContainer.new()
    checkpoint_summary=Label.new()
    checkpoint_message=Label.new()
    stack.add_child(checkpoint_row)
    checkpoint_button(checkpoint_row,save_button,"Bu varışı kaydet",save_checkpoint)
    checkpoint_button(checkpoint_row,resume_button,"Kayıttan devam",resume_checkpoint)
    checkpoint_button(checkpoint_row,delete_button,"Yerel kaydı sil…",ask_checkpoint_delete)
    save_button.tooltip_text=("Varış ve önceki mekân seçimleri kaydolur. Bu mekândaki seçim ve konum kaydolmaz."
        if uses_branch_story() else "Bu sahnenin onaylı varış noktası kaydolur; bulunduğun konum ve hareket kaydolmaz.")
    for label in [checkpoint_summary,checkpoint_message]:
        label.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
        stack.add_child(label)
    stack.add_child(delete_panel)
    var warning:=Label.new()
    warning.text="Yalnız bu rotanın yerel kaydı silinsin mi? Başka rotalar ve özgün paketler değişmez."
    warning.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    delete_panel.add_child(warning)
    var options:=HBoxContainer.new()
    delete_panel.add_child(options)
    checkpoint_button(options,keep_button,"Vazgeç",cancel_checkpoint_delete)
    checkpoint_button(options,confirm_button,"Bu kaydı sil",confirm_checkpoint_delete)
    delete_panel.hide()

func checkpoint_button(container: HBoxContainer,button: Button,title: String,callback: Callable) -> void:
    button.text=title
    button.custom_minimum_size.y=34.
    button.pressed.connect(callback)
    container.add_child(button)

static func sha256_hex(value: Variant) -> bool:
    if not value is String or value.length()!=64:return false
    for ch in value:
        if ch not in "0123456789abcdef":return false
    return true

static func route_checkpoint_scope(workspace_sha: Variant, route_sha: Variant) -> String:
    if not sha256_hex(workspace_sha) or not sha256_hex(route_sha):return ""
    return ("aura-paket-gecidi-v2:"+workspace_sha+":"+route_sha).sha256_text()

static func checkpoint_leaf(scope: String) -> String:
    if not sha256_hex(scope):return ""
    return "aura-paket-gecidi-"+scope+".save"

static func checkpoint_text(scope: String,index: int) -> String:
    return CHECKPOINT_FORMAT+scope+":"+str(index)+"\n"

static func checkpoint_exists(scope: String) -> bool:
    var leaf:=checkpoint_leaf(scope)
    var directory:=DirAccess.open("user://")
    return (directory!=null and not leaf.is_empty() and not directory.is_link(leaf)
            and FileAccess.file_exists("user://"+leaf))

static func read_checkpoint(scope: String,edge_count: int) -> int:
    if edge_count<2 or edge_count>6 or not checkpoint_exists(scope):return -1
    var file:=FileAccess.open("user://"+checkpoint_leaf(scope),FileAccess.READ)
    if file==null or file.get_length()>CHECKPOINT_LIMIT:return -1
    var raw:=file.get_buffer(CHECKPOINT_LIMIT+1)
    for index in range(1,edge_count+1):
        if raw==checkpoint_text(scope,index).to_utf8_buffer():return index
    return -1

static func branch_checkpoint_text(scope: String,index: int,bits: Array) -> String:
    if bits.size()!=index or index<1 or index>6:return ""
    var symbols:=""
    for bit in bits:
        if not bit is int or (bit!=0 and bit!=1):return ""
        symbols+=str(bit)
    return BRANCH_CHECKPOINT_FORMAT+scope+":"+str(index)+":"+symbols+"\n"

static func read_branch_checkpoint(scope: String,edge_count: int) -> Dictionary:
    if edge_count<2 or edge_count>6 or not checkpoint_exists(scope):return {}
    var file:=FileAccess.open("user://"+checkpoint_leaf(scope),FileAccess.READ)
    if file==null or file.get_length()>CHECKPOINT_LIMIT:return {}
    var bytes:=file.get_buffer(CHECKPOINT_LIMIT+1)
    var raw:=bytes.get_string_from_ascii()
    var prefix:=BRANCH_CHECKPOINT_FORMAT+scope+":"
    if not raw.begins_with(prefix):return {}
    var fields:=raw.substr(prefix.length()).split(":",true)
    if fields.size()!=2 or fields[0].length()!=1 or not fields[0].is_valid_int():return {}
    var index:=int(fields[0])
    if index<1 or index>edge_count or fields[1].length()!=index+1:return {}
    var choices:Array=[]
    for i in index:
        var symbol:=fields[1][i]
        if symbol!="0" and symbol!="1":return {}
        choices.append(int(symbol))
    if branch_checkpoint_text(scope,index,choices).to_utf8_buffer()!=bytes:return {}
    return {"index":index,"choices":choices}

# The alternate room and rejoin entry are derived from the root choice, not saved.
static func diamond_inbound_edge(index: int,choices: Array) -> int:
    if index<1 or index>3 or choices.size()!=(2 if index==3 else 1):return -1
    for bit in choices:
        if not bit is int or bit not in [0,1]:return -1
    var first:int=choices[0]
    if index==3:return first+2
    return first if index==first+1 else -1

static func diamond_checkpoint_text(scope: String,index: int,choices: Array) -> String:
    if not sha256_hex(scope) or diamond_inbound_edge(index,choices)<0:return ""
    var symbols:=""
    for bit in choices:symbols+=str(bit)
    return DIAMOND_CHECKPOINT_FORMAT+scope+":"+str(index)+":"+symbols+"\n"

static func read_diamond_checkpoint(scope: String) -> Dictionary:
    if not checkpoint_exists(scope):return {}
    var file:=FileAccess.open("user://"+checkpoint_leaf(scope),FileAccess.READ)
    if file==null or file.get_length()>CHECKPOINT_LIMIT:return {}
    var bytes:=file.get_buffer(CHECKPOINT_LIMIT+1)
    # This topology has just six possible completed-choice histories. Exact byte equality
    # excludes ambiguous, cross-profile, partial and additional fields.
    for saved in [[1,[0]],[2,[1]],[3,[0,0]],[3,[0,1]],[3,[1,0]],[3,[1,1]]]:
        if bytes==diamond_checkpoint_text(scope,saved[0],saved[1]).to_utf8_buffer():
            return {"index":saved[0],"choices":saved[1]}
    return {}

func checkpoint_inbound_edge(index: int,choices: Array) -> int:
    if uses_diamond():return diamond_inbound_edge(index,choices)
    return index-1 if index>0 and index<=route.size() else -1

static func write_checkpoint(scope: String,index: int,edge_count: int) -> bool:
    if edge_count<2 or edge_count>6 or index<1 or index>edge_count:return false
    return write_checkpoint_record(scope,checkpoint_text(scope,index))

static func write_checkpoint_record(scope: String,record: String) -> bool:
    var leaf:=checkpoint_leaf(scope)
    var directory:=DirAccess.open("user://")
    if (directory==null or leaf.is_empty() or record.length()>CHECKPOINT_LIMIT
        or directory.is_link(leaf) or directory.dir_exists(leaf)):return false
    var spare:=leaf+"."+Crypto.new().generate_random_bytes(8).hex_encode()+".part"
    if directory.file_exists(spare) or directory.dir_exists(spare) or directory.is_link(spare):return false
    var file:=FileAccess.open("user://"+spare,FileAccess.WRITE)
    if file==null:return false
    file.store_string(record)
    file.flush()
    var written:=file.get_error()==OK
    file.close()
    if written and not directory.is_link(leaf) and directory.rename(spare,leaf)==OK:return true
    directory.remove(spare)
    return false

static func erase_checkpoint(scope: String) -> bool:
    if not checkpoint_exists(scope):return false
    var leaf:=checkpoint_leaf(scope)
    var directory:=DirAccess.open("user://")
    return directory!=null and not directory.is_link(leaf) and directory.remove(leaf)==OK

func can_checkpoint() -> bool:
    var inbound:=checkpoint_inbound_edge(stage,decision_trail)
    return (not checkpoint_scope.is_empty() and inbound>=0
        and is_instance_valid(actor) and is_instance_valid(room) and is_instance_valid(arrival_gate)
        and room.scene_file_path=="res://mekanlar/"+route[inbound]["varis"]["scene"]+".tscn"
        and arrival_gate.global_position.is_equal_approx(point(route[inbound]["varis"])))

func current_checkpoint() -> Dictionary:
    if uses_diamond():return read_diamond_checkpoint(checkpoint_scope)
    if uses_branch_story():return read_branch_checkpoint(checkpoint_scope,route.size())
    return {"index":read_checkpoint(checkpoint_scope,route.size()),"choices":[]}

func refresh_checkpoint() -> void:
    if checkpoint_scope.is_empty():return
    var exists:=stage<0 and checkpoint_exists(checkpoint_scope)
    var saved:=current_checkpoint() if exists else {}
    var index:int=saved.get("index",-1)
    var inbound:=checkpoint_inbound_edge(index,saved.get("choices",[]))
    resume_button.visible=exists
    resume_button.disabled=index<0
    delete_button.visible=exists
    save_button.visible=can_checkpoint()
    checkpoint_summary.visible=exists
    checkpoint_message.visible=not checkpoint_message.text.is_empty()
    if exists:
        checkpoint_summary.text="Bu rotanın kaydı okunamıyor. Silebilir veya baştan inceleyebilirsin."
        if inbound>=0:
            var arrival:String=route[inbound]["varis"]["ad"]
            checkpoint_summary.text=("Yerel kayıt · %s · %s" % [
                "Birleşim" if index==3 else "Seçilen dal",arrival] if uses_diamond()
                else "Yerel kayıt · %d/%d. mekân · %s" % [index+1,rooms.size(),arrival])

func save_checkpoint() -> void:
    if not can_checkpoint():return
    var saved:=false
    if uses_diamond():
        var record:=diamond_checkpoint_text(checkpoint_scope,stage,decision_trail)
        saved=not record.is_empty() and write_checkpoint_record(checkpoint_scope,record)
    elif uses_branch_story():
        var record:=branch_checkpoint_text(checkpoint_scope,stage,decision_trail)
        saved=not record.is_empty() and write_checkpoint_record(checkpoint_scope,record)
    else:
        saved=write_checkpoint(checkpoint_scope,stage,route.size())
    checkpoint_message.text=("Onaylı varış bu cihaza kaydedildi." if saved else
        "Yerel varış kaydı yazılamadı; rota ilerlemesi değişmedi.")
    held.clear()
    refresh_checkpoint()

func resume_checkpoint() -> void:
    if stage>=0 or checkpoint_scope.is_empty() or start_button.disabled:return
    var saved:=current_checkpoint()
    var index:int=saved.get("index",-1)
    close_checkpoint_delete(false)
    if index<1:
        checkpoint_message.text="Bu rotaya ait geçerli bir yerel kayıt bulunamadı."
        refresh_checkpoint()
        return
    if mount_stage(index,saved.get("choices",[])):
        checkpoint_message.text="Kayıttan açıldı · onaylı varış noktasındasın."
        refresh_checkpoint()

func ask_checkpoint_delete() -> void:
    if stage>=0 or not checkpoint_exists(checkpoint_scope) or start_button.disabled:return
    pending_delete=checkpoint_scope
    delete_panel.show()
    keep_button.grab_focus()

func close_checkpoint_delete(restore_focus: bool) -> void:
    pending_delete=""
    if not is_instance_valid(delete_panel):return
    delete_panel.hide()
    if restore_focus and delete_button.visible:delete_button.grab_focus()

func cancel_checkpoint_delete() -> void:
    close_checkpoint_delete(true)

func confirm_checkpoint_delete() -> void:
    var target:=pending_delete if is_instance_valid(delete_panel) and delete_panel.visible else ""
    close_checkpoint_delete(false)
    if stage>=0 or target.is_empty() or target!=checkpoint_scope:return
    checkpoint_message.text=("Bu rotanın yerel kaydı silindi." if erase_checkpoint(target) else
        "Bu rotanın yerel kaydı silinemedi.")
    refresh_checkpoint()
    if not delete_button.visible:start_button.grab_focus()

func blocked() -> void:
    start_button.disabled=true
    held.clear()
    note.text="Onaylı geçit ve yerel sahneler doğrulanamadı."
    controls.visible=false
    close_checkpoint_delete(false)
    if is_instance_valid(checkpoint_row):
        checkpoint_row.hide()
        checkpoint_summary.hide()
        checkpoint_message.hide()

const DECOR_APPROVAL_PATH="res://gozlem-dekoru-onayli.json"
const DECOR_RECEIPT_PATH="res://gozlem-dekoru-inceleme.json"
var ledger_decor:Dictionary={}

func valid_decor_sha(value: Variant) -> bool:
    if not value is String or value.length()!=64:return false
    for symbol in value:
        if symbol not in "0123456789abcdef":return false
    return true

func bounded_local_json(path: String,maximum: int) -> Variant:
    var file:=FileAccess.open(path,FileAccess.READ)
    if file==null or file.get_length()<1 or file.get_length()>maximum:return null
    return JSON.parse_string(file.get_as_text())

func ledger_key(pack: int,room: String,ordinal: int) -> String:
    return "%d:%s:%d" % [pack,room,ordinal]

func ledger_station(pack: int,room: String,ordinal: int) -> Dictionary:
    for group in story_tracks:
        if group["paket"]!=pack or group["mekan"]!=room:continue
        var rows:Array=group["gozlemler"]
        if ordinal<1 or ordinal>rows.size():return {}
        if rows[ordinal-1]["tur"]=="defter":return rows[ordinal-1]
    return {}

func decor_keys(row: Variant,allowed: Array) -> bool:
    if not row is Dictionary:return false
    for field in row:
        if field not in allowed:return false
    return true

func decor_number(value: Variant,minimum: int,maximum: int) -> bool:
    return value is float and is_finite(value) and value==floor(value) and value>=minimum and value<=maximum

func ledger_glb_profile(raw: PackedByteArray) -> bool:
    # Native decoder sees only the one self-contained mesh schema emitted by
    # our pinned exporter; no script, animation, URI, image or extensions.
    if (raw.size()<64 or raw.size()>650000 or raw.slice(0,4).get_string_from_ascii()!="glTF"
        or raw.decode_u32(4)!=2 or raw.decode_u32(8)!=raw.size() or raw.decode_u32(16)!=0x4e4f534a):
        return false
    var json_size:=raw.decode_u32(12)
    if json_size<60 or json_size>110000 or json_size%4!=0 or 28+json_size>=raw.size():return false
    var embedded:=raw.decode_u32(20+json_size)
    if embedded%4!=0 or raw.decode_u32(24+json_size)!=0x004e4942 or embedded!=raw.size()-28-json_size:return false
    var job:Variant=JSON.parse_string(raw.slice(20,20+json_size).get_string_from_utf8())
    var top:=["asset","scene","scenes","nodes","materials","meshes","accessors","bufferViews","buffers"]
    if not decor_keys(job,top) or not job.has_all(top) or job["scene"]!=0 or not job["asset"] is Dictionary:
        return false
    if job["asset"].get("version")!="2.0":return false
    var count_limits:={"scenes":[1,1],"nodes":[30,86],"meshes":[25,80],"materials":[3,12],
                      "accessors":[60,300],"bufferViews":[60,300],"buffers":[1,1]}
    for field in count_limits:
        var listing:Variant=job[field]
        if not listing is Array or listing.size()<count_limits[field][0] or listing.size()>count_limits[field][1]:
            return false
    var buffer:Variant=job["buffers"][0]
    if not decor_keys(buffer,["byteLength"]) or not decor_number(buffer.get("byteLength"),embedded-3,embedded):
        return false
    var limit:=int(buffer["byteLength"])
    var views:Array=job["bufferViews"]
    for row in views:
        if (not decor_keys(row,["buffer","byteLength","byteOffset","target"]) or row.get("buffer")!=0
            or not decor_number(row.get("byteLength"),1,limit)
            or not decor_number(row.get("byteOffset",0.),0,limit)
            or row["byteLength"]+row.get("byteOffset",0.)>limit):
            return false
    var fields:Array=job["accessors"]
    for row in fields:
        if (not decor_keys(row,["bufferView","componentType","count","max","min","type","byteOffset"])
            or row.get("type") not in ["SCALAR","VEC2","VEC3"] or row.get("componentType") not in [5123.,5125.,5126.]
            or not decor_number(row.get("count"),1,25000) or not decor_number(row.get("bufferView"),0,views.size()-1)):
            return false
        var span:=int(views[int(row["bufferView"])]["byteLength"])
        var components:int={"SCALAR":1,"VEC2":2,"VEC3":3}[row["type"]]
        var element:=2 if row["componentType"]==5123 else 4
        if not decor_number(row.get("byteOffset",0.),0,span) or row.get("byteOffset",0.)+row["count"]*components*element>span:
            return false
    var paints:Array=job["materials"]
    for row in paints:
        if (not decor_keys(row,["name","doubleSided","pbrMetallicRoughness"])
            or not decor_keys(row.get("pbrMetallicRoughness"),["baseColorFactor","metallicFactor","roughnessFactor"])):
            return false
    var meshes:Array=job["meshes"]
    for row in meshes:
        if not decor_keys(row,["name","primitives"]) or not row.get("primitives") is Array or row["primitives"].size()!=1:
            return false
        var face:Variant=row["primitives"][0]
        if (not decor_keys(face,["attributes","indices","material"]) or not face.has_all(["attributes","indices","material"])
            or not decor_keys(face["attributes"],["POSITION","NORMAL","TEXCOORD_0"]) or not face["attributes"].has("POSITION")
            or not decor_number(face["indices"],0,fields.size()-1) or not decor_number(face["material"],0,paints.size()-1)):
            return false
        for index in face["attributes"].values():
            if not decor_number(index,0,fields.size()-1):return false
    var nodes:Array=job["nodes"]
    for part in nodes:
        if (not decor_keys(part,["name","mesh","rotation","translation","scale","children"])
            or (part.has("mesh") and not decor_number(part["mesh"],0,meshes.size()-1))
            or not part.get("children",[]) is Array or part.get("children",[]).size()>30):
            return false
    var common:Variant=job["scenes"][0]
    if (not decor_keys(common,["name","nodes"]) or not common.get("nodes") is Array or common["nodes"].size()!=1
        or not decor_number(common["nodes"][0],0,nodes.size()-1)):
        return false
    var seen:Dictionary={}
    var root_index:=int(common["nodes"][0])
    var queue:Array=[[root_index,0]]
    while not queue.is_empty():
        var entry:Array=queue.pop_back()
        if seen.has(entry[0]) or entry[1]>6:return false
        seen[entry[0]]=true
        for child in nodes[entry[0]].get("children",[]):
            if not decor_number(child,0,nodes.size()-1):return false
            queue.append([int(child),entry[1]+1])
    return seen.size()==nodes.size() and nodes[root_index].get("name")=="GozlemDefteri"

func read_ledger_mesh(path: String,expected: String) -> PackedScene:
    var stream:=FileAccess.open(path,FileAccess.READ)
    if stream==null or stream.get_length()<64 or stream.get_length()>650000:return null
    var bytes:=stream.get_buffer(stream.get_length())
    var check:=HashingContext.new()
    check.start(HashingContext.HASH_SHA256)
    check.update(bytes)
    if check.finish().hex_encode()!=expected or not ledger_glb_profile(bytes):return null
    var parser:=GLTFDocument.new()
    var state:=GLTFState.new()
    if parser.append_from_buffer(bytes,"",state)!=OK:return null
    var model:=parser.generate_scene(state)
    if model==null:return null
    var stack:Array[Node]=[model]
    while not stack.is_empty():
        var node:Node=stack.pop_back()
        if not node is Node3D or node.get_script()!=null:
            model.free()
            return null
        for sub in node.get_children():
            sub.owner=model
            stack.push_back(sub)
    var packed:=PackedScene.new()
    var ok:=packed.pack(model)==OK
    model.free()
    return packed if ok else null

func read_ledger_decor(parsed: Dictionary,receipt: Dictionary) -> bool:
    ledger_decor={}
    if not parsed.has("defter_dekoru"):
        return not FileAccess.file_exists(DECOR_APPROVAL_PATH) and not FileAccess.file_exists(DECOR_RECEIPT_PATH)
    if story_tracks.is_empty():return false
    var scope:Variant=parsed.get("defter_dekoru")
    var approval:Variant=bounded_local_json(DECOR_APPROVAL_PATH,8192)
    var evidence:Variant=bounded_local_json(DECOR_RECEIPT_PATH,24576)
    const PROFILE="yerel-acilir-defter-1"
    if (not scope is Dictionary or scope.size()!=3 or scope.get("profil")!=PROFILE
        or not valid_decor_sha(scope.get("onay_sha256")) or not valid_decor_sha(scope.get("makbuz_sha256"))
        or FileAccess.get_sha256(DECOR_APPROVAL_PATH)!=scope["onay_sha256"]
        or FileAccess.get_sha256(DECOR_RECEIPT_PATH)!=scope["makbuz_sha256"]
        or not approval is Dictionary or approval.size()!=4 or approval.get("surum")!=1
        or not evidence is Dictionary or evidence.size()!=6 or evidence.get("surum")!=1
        or evidence.get("profil")!=PROFILE or evidence.get("onay_sha256")!=scope["onay_sha256"]
        or approval.get("calisma_sha256")!=receipt.get("calisma_sha256")
        or evidence.get("calisma_sha256")!=receipt.get("calisma_sha256")
        or approval.get("rota_sha256")!=expected_sha or evidence.get("rota_sha256")!=expected_sha):
        return false
    var planned:Variant=approval.get("defterler")
    var baked:Variant=evidence.get("defterler")
    if not planned is Array or not baked is Array or planned.size()<1 or planned.size()>6 or planned.size()!=baked.size():
        return false
    var checked:Dictionary={}
    for i in planned.size():
        var row:Variant=planned[i]
        var art:Variant=baked[i]
        var token:="defter-%02d" % (i+1)
        if (not row is Dictionary or row.size()!=5 or not row.has_all(["paket","mekan","gozlem","kapak_derece","kaplama"])
            or not art is Dictionary or art.size()!=12 or art.get("kimlik")!=token
            or not valid_decor_sha(art.get("sahne_sha256")) or not valid_decor_sha(art.get("blend_sha256"))
            or not valid_decor_sha(art.get("glb_sha256"))):
            return false
        for key in row:
            if row[key]!=art.get(key):return false
        var pack:Variant=row["paket"]
        var room:Variant=row["mekan"]
        var ordinal:Variant=row["gozlem"]
        var angle:Variant=row["kapak_derece"]
        if (not pack is float or pack!=int(pack) or pack<1 or pack>9999 or not room is String
            or not ordinal is float or ordinal!=int(ordinal) or ordinal<1 or ordinal>3 or not angle is float
            or angle!=int(angle) or angle<35 or angle>80 or row["kaplama"] not in ["ceviz","mese","petrol"]):
            return false
        var station:=ledger_station(int(pack),room,int(ordinal))
        var id:=ledger_key(int(pack),room,int(ordinal))
        if (station.is_empty() or checked.has(id) or station.get("ad")!=art.get("ad")
            or station.get("x_cm")!=art.get("x_cm") or station.get("derinlik_cm")!=art.get("derinlik_cm")):
            return false
        var path:="res://dekorlar/"+token+".tscn"
        var disk:=FileAccess.open(path,FileAccess.READ)
        if disk==null or disk.get_length()<1 or disk.get_length()>3000000 or FileAccess.get_sha256(path)!=art["sahne_sha256"]:
            return false
        # Editable .tscn is integrity-checked, but the live route only
        # instantiates the immutable bytes it just verified and decoded.
        var packed:=read_ledger_mesh("res://dekor-kaynaklari/"+token+".glb",art["glb_sha256"])
        if packed==null:return false
        var object:=packed.instantiate()
        var pivot:=object.find_child("DefterKapagi",true,false) as Node3D
        var pages:=object.find_child("GorunenDefterSayfalari",true,false) as Node3D
        var safe:=is_instance_valid(pivot) and is_instance_valid(pages) and pivot.rotation.is_zero_approx()
        object.free()
        if not safe:return false
        checked[id]={"scene":packed,"caption":art["ad"],"angle":angle,"finish":row["kaplama"]}
    ledger_decor=checked
    return true

const LIGHT_APPROVAL="res://sahne-isigi-onayli.json"
const LIGHT_RECEIPT="res://sahne-isigi-inceleme.json"
const PUNCTUAL_LIGHT="KHR_lights_punctual"
const LIGHT_SCALE=2500.
var room_light_plans:Dictionary={}
var visit_light_rig:Node3D
var visit_light_targets:Dictionary={}
var visit_light_trigger:=0
var visit_light_changed:=false

static func exact_light_fields(raw: Variant,keys: Array) -> bool:
    return raw is Dictionary and raw.size()==keys.size() and raw.has_all(keys)

static func light_array(value: Variant,count: int) -> bool:
    return value is Array and value.size()==count

static func light_color_code(raw: Variant) -> bool:
    if not raw is String or raw.length()!=7 or raw[0]!="#" or raw=="#000000":return false
    for glyph in raw.substr(1):
        if glyph not in "0123456789abcdef":return false
    return true

static func light_scalar_close(raw: Variant,wanted: float,epsilon: float=.0001) -> bool:
    return raw is float and is_finite(raw) and absf(raw-wanted)<=epsilon

static func light_vector_close(raw: Variant,wanted: Array) -> bool:
    if not light_array(raw,wanted.size()):return false
    for i in wanted.size():
        if not light_scalar_close(raw[i],float(wanted[i])):return false
    return true

static func valid_light_glb(bytes: PackedByteArray,targets: Array,phase: String) -> bool:
    # Single JSON chunk with zero geometry, buffers, external resources or
    # scripts. This then uses the engine's normal KHR light import in memory.
    if (bytes.size()<36 or bytes.size()>16384 or bytes.slice(0,4).get_string_from_ascii()!="glTF"
        or bytes.decode_u32(4)!=2 or bytes.decode_u32(8)!=bytes.size()
        or bytes.decode_u32(16)!=0x4e4f534a):return false
    var json_size:=bytes.decode_u32(12)
    if json_size%4!=0 or json_size+20!=bytes.size():return false
    var object:Variant=JSON.parse_string(bytes.slice(20).get_string_from_utf8())
    if (not exact_light_fields(object,["asset","extensionsUsed","extensionsRequired","extensions","scene","scenes","nodes"])
        or not exact_light_fields(object["asset"],["generator","version"]) or object["asset"]["version"]!="2.0"
        or object["extensionsUsed"]!=[PUNCTUAL_LIGHT] or object["extensionsRequired"]!=[PUNCTUAL_LIGHT]
        or not exact_light_fields(object["extensions"],[PUNCTUAL_LIGHT]) or object["scene"]!=0
        or not light_array(object["scenes"],1) or not light_array(object["nodes"],targets.size()+1)):
        return false
    var body:Variant=object["extensions"][PUNCTUAL_LIGHT]
    var overview:Variant=object["scenes"][0]
    var last:Variant=object["nodes"][-1]
    if (not exact_light_fields(body,["lights"]) or not light_array(body["lights"],targets.size())
        or not exact_light_fields(overview,["name","nodes"]) or not light_array(overview["nodes"],1)
        or overview["nodes"][0]!=targets.size() or not exact_light_fields(last,["children","name"])
        or last["name"]!="AURA_Isik_Duzeni" or not light_array(last["children"],targets.size())):
        return false
    # Blender emits its object names in a reproducible alphabetical order;
    # the approved plan keeps the user's chosen order and exact IDs.
    var ordered:=targets.duplicate()
    ordered.sort_custom(func(left,right):return left["id"]<right["id"])
    for i in ordered.size():
        var node:Variant=object["nodes"][i]
        var lamp:Variant=body["lights"][i]
        var target:Dictionary=ordered[i]
        var authored:Dictionary=target[phase]
        var tint:=Color.html(authored["renk"]).srgb_to_linear()
        var watts:=float(authored["guc"])
        if (last["children"][i]!=i or not exact_light_fields(node,["name","extensions","translation","rotation"])
            or not exact_light_fields(lamp,["name","type","color","intensity","range"])
            or not exact_light_fields(node["extensions"],[PUNCTUAL_LIGHT])
            or not exact_light_fields(node["extensions"][PUNCTUAL_LIGHT],["light"])
            or node["extensions"][PUNCTUAL_LIGHT]["light"]!=i or lamp["type"]!="point"
            or node["name"]!=target["id"] or lamp["name"]!=target["id"]
            or not light_scalar_close(lamp["intensity"],watts*683./(4.*PI),.015)
            or not light_scalar_close(lamp["range"],float(target["menzil_cm"])/100.)
            or not light_vector_close(lamp["color"],[tint.r,tint.g,tint.b])
            or not light_vector_close(node["rotation"],[-.70710678,0.,0.,.70710678])
            or not light_vector_close(node["translation"],[float(target["x_cm"])/100.,
                float(target["yukseklik_cm"])/100.,float(target["derinlik_cm"])/100.])):
            return false
    return true

static func unpack_story_lighting(raw: PackedByteArray,targets: Array,phase: String) -> PackedScene:
    if not valid_light_glb(raw,targets,phase):return null
    var loader:=GLTFDocument.new()
    var state:=GLTFState.new()
    # For a no-BIN GLB, pass its exact verified JSON chunk to the native
    # importer. This keeps closed light input and avoids an EOF BIN probe.
    if loader.append_from_buffer(raw.slice(20),"",state)!=OK:return null
    var root:=loader.generate_scene(state)
    if not root is Node3D:
        if is_instance_valid(root):root.free()
        return null
    var children:Array[Node]=root.get_children()
    if children.size()!=1 or not children[0] is Node3D or children[0].name!="AURA_Isik_Duzeni":
        root.free()
        return null
    var rig:Node3D=children[0]
    if rig.get_child_count()!=targets.size() or not rig.transform.is_equal_approx(Transform3D.IDENTITY):
        root.free()
        return null
    for target in targets:
        var lamp:=rig.get_node_or_null(NodePath(target["id"])) as OmniLight3D
        var position:=Vector3(float(target["x_cm"]),float(target["yukseklik_cm"]),float(target["derinlik_cm"]))/100.
        var color:=Color.html(target[phase]["renk"])
        var physical_cd:=float(target[phase]["guc"])*683./(4.*PI)
        if (lamp==null or lamp.get_child_count()!=0 or lamp.get_script()!=null
            or not lamp.position.is_equal_approx(position) or absf(lamp.light_energy-physical_cd)>.02
            or absf(lamp.omni_range-float(target["menzil_cm"])/100.)>.001
            or absf(lamp.light_color.r-color.r)>.007 or absf(lamp.light_color.g-color.g)>.007
            or absf(lamp.light_color.b-color.b)>.007):
            root.free()
            return null
        # The portable project uses gl_compatibility, not a physical renderer.
        # Keep the authored ratio, with a bounded normalized energy transfer.
        lamp.light_energy/=LIGHT_SCALE
        lamp.shadow_enabled=false
        lamp.owner=root
    rig.owner=root
    var packed:=PackedScene.new()
    var allowed:=packed.pack(root)==OK
    root.free()
    return packed if allowed else null

func read_story_lighting(parsed: Dictionary,receipt: Dictionary) -> bool:
    room_light_plans={}
    if not parsed.has("sahne_isigi"):
        return not FileAccess.file_exists(LIGHT_APPROVAL) and not FileAccess.file_exists(LIGHT_RECEIPT)
    if story_tracks.is_empty():return false
    var seal:Variant=parsed.get("sahne_isigi")
    var approval:Variant=bounded_local_json(LIGHT_APPROVAL,8192)
    var evidence:Variant=bounded_local_json(LIGHT_RECEIPT,24000)
    const PROFILE="yerel-mekan-isigi-1"
    if (not exact_light_fields(seal,["profil","onay_sha256","makbuz_sha256"]) or seal["profil"]!=PROFILE
        or not valid_decor_sha(seal["onay_sha256"]) or not valid_decor_sha(seal["makbuz_sha256"])
        or FileAccess.get_sha256(LIGHT_APPROVAL)!=seal["onay_sha256"] or FileAccess.get_sha256(LIGHT_RECEIPT)!=seal["makbuz_sha256"]
        or not exact_light_fields(approval,["surum","calisma_sha256","rota_sha256","mekanlar"]) or approval["surum"]!=1
        or not exact_light_fields(evidence,["surum","profil","onay_sha256","calisma_sha256","rota_sha256","mekanlar"])
        or evidence["surum"]!=1 or evidence["profil"]!=PROFILE or evidence["onay_sha256"]!=seal["onay_sha256"]
        or approval["calisma_sha256"]!=receipt["calisma_sha256"] or evidence["calisma_sha256"]!=receipt["calisma_sha256"]
        or approval["rota_sha256"]!=expected_sha or evidence["rota_sha256"]!=expected_sha
        or not approval["mekanlar"] is Array or approval["mekanlar"].size()<1 or approval["mekanlar"].size()>3
        or not light_array(evidence["mekanlar"],approval["mekanlar"].size())):
        return false
    var validated:Dictionary={}
    var id:=RegEx.new()
    id.compile("^[a-z][a-z0-9-]{0,19}$")
    for j in approval["mekanlar"].size():
        var choose:Variant=approval["mekanlar"][j]
        var made:Variant=evidence["mekanlar"][j]
        var token:="isik-%02d" % (j+1)
        if (not exact_light_fields(choose,["paket","mekan","gozlem","isiklar"])
            or not exact_light_fields(made,["paket","mekan","gozlem","isiklar","kimlik","tetik_adi","blend_sha256","dosyalar"])
            or made["kimlik"]!=token or not valid_decor_sha(made["blend_sha256"]) or not decor_number(choose["paket"],1,9999)
            or not choose["mekan"] is String or not decor_number(choose["gozlem"],1,3)
            or not choose["isiklar"] is Array or choose["isiklar"].size()<1 or choose["isiklar"].size()>2):
            return false
        for key in ["paket","mekan","gozlem","isiklar"]:
            if choose[key]!=made[key]:return false
        var group:Dictionary={}
        for candidate in story_tracks:
            if candidate["paket"]==choose["paket"] and candidate["mekan"]==choose["mekan"]:
                group=candidate
                break
        var index:=int(choose["gozlem"])
        if (group.is_empty() or validated.has(group.get("sahne")) or group["gozlemler"].size()<index
            or group["gozlemler"][index-1]["ad"]!=made["tetik_adi"]):
            return false
        var tags:Dictionary={}
        var prior:=Vector2.ZERO
        for lamp in choose["isiklar"]:
            if (not exact_light_fields(lamp,["id","x_cm","derinlik_cm","yukseklik_cm","menzil_cm","once","sonra"])
                or not lamp["id"] is String or id.search(lamp["id"])==null or tags.has(lamp["id"])
                or not decor_number(lamp["x_cm"],-198,198) or not decor_number(lamp["derinlik_cm"],110,250)
                or not decor_number(lamp["yukseklik_cm"],170,245) or not decor_number(lamp["menzil_cm"],160,500)):
                return false
            var point:=Vector2(lamp["x_cm"],lamp["derinlik_cm"])
            if not tags.is_empty() and prior.distance_to(point)<60.:return false
            prior=point
            tags[lamp["id"]]=true
            for phase in ["once","sonra"]:
                if (not exact_light_fields(lamp[phase],["renk","guc"]) or not light_color_code(lamp[phase]["renk"])
                    or not decor_number(lamp[phase]["guc"],12,180)):
                    return false
            if lamp["once"]==lamp["sonra"]:return false
        var profiles:Dictionary={}
        if not exact_light_fields(made["dosyalar"],["once","sonra"]):return false
        for phase in ["once","sonra"]:
            var entry:Variant=made["dosyalar"][phase]
            if (not exact_light_fields(entry,["glb_sha256","tscn_sha256"]) or not valid_decor_sha(entry["glb_sha256"])
                or not valid_decor_sha(entry["tscn_sha256"])):
                return false
            var name:=token+"-"+str(phase)
            var scene_path:="res://isiklar/"+name+".tscn"
            var editor:=FileAccess.open(scene_path,FileAccess.READ)
            if (editor==null or editor.get_length()<1 or editor.get_length()>50000
                or FileAccess.get_sha256(scene_path)!=entry["tscn_sha256"]):
                return false
            var glb:=FileAccess.open("res://isik-kaynaklari/"+name+".glb",FileAccess.READ)
            if glb==null or glb.get_length()<36 or glb.get_length()>16384:return false
            var bytes:=glb.get_buffer(glb.get_length())
            var digest:=HashingContext.new()
            digest.start(HashingContext.HASH_SHA256)
            digest.update(bytes)
            if digest.finish().hex_encode()!=entry["glb_sha256"]:return false
            var converted:=unpack_story_lighting(bytes,choose["isiklar"],phase)
            if converted==null:return false
            profiles[phase]=converted
        validated[group["sahne"]]={"index":index,"profiles":profiles}
    room_light_plans=validated
    return true

func clear_visit_lighting() -> void:
    if is_instance_valid(visit_light_rig):visit_light_rig.free()
    visit_light_rig=null
    visit_light_targets.clear()
    visit_light_trigger=0
    visit_light_changed=false

func mount_visit_lighting() -> void:
    clear_visit_lighting()
    if stage<0 or stage>=story_tracks.size() or not is_instance_valid(room):return
    var snapshot:Dictionary=room_light_plans.get(story_tracks[stage]["sahne"],{})
    if snapshot.is_empty():return
    visit_light_trigger=snapshot["index"]
    visit_light_rig=snapshot["profiles"]["once"].instantiate()
    visit_light_rig.name="OnayliMekanIsiklari"
    room.add_child(visit_light_rig)
    var target:Node3D=snapshot["profiles"]["sonra"].instantiate()
    for lamp in target.get_node("AURA_Isik_Duzeni").get_children():
        visit_light_targets[lamp.name]={"renk":lamp.light_color,"guc":lamp.light_energy}
    target.free()

func update_visit_lighting() -> void:
    if (visit_light_changed or not is_instance_valid(visit_light_rig)
        or observed_count!=visit_light_trigger or visit_light_trigger<1):
        return
    visit_light_changed=true
    var rig:=visit_light_rig.get_node("AURA_Isik_Duzeni")
    var fade:=visit_light_rig.create_tween().set_parallel().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
    for label in visit_light_targets:
        var lamp:=rig.get_node(NodePath(label)) as OmniLight3D
        fade.tween_property(lamp,"light_color",visit_light_targets[label]["renk"],.6)
        fade.tween_property(lamp,"light_energy",visit_light_targets[label]["guc"],.6)

func read_approved() -> bool:
    var metadata:=FileAccess.open("res://gecit-inceleme.json",FileAccess.READ)
    var approval:=FileAccess.open("res://gecit-onayli.json",FileAccess.READ)
    if metadata==null or approval==null or metadata.get_length()>96000 or approval.get_length()>32768:
        return false
    var parsed:Variant=JSON.parse_string(metadata.get_as_text())
    var receipt:Variant=JSON.parse_string(approval.get_as_text())
    if not parsed is Dictionary or not receipt is Dictionary:
        return false
    var version:int=int(receipt.get("surum",0))
    if (version not in [1,2,3,4,5,6,7] or parsed.get("surum")!=version
        or approval.get_length()>[0,4096,8192,12288,24576,32768,32768,32768][version]
        or parsed.get("profil")!=("ayri-paket-gecidi-%d" % version)):
        return false
    expected_sha=parsed.get("baglanti_sha256","")
    if (expected_sha.length()!=64 or FileAccess.get_sha256("res://gecit-onayli.json")!=expected_sha
        or parsed.get("calisma_sha256")!=receipt.get("calisma_sha256")):
        return false
    var raw_edges: Array=receipt.get("baglantilar",[])
    var reviewed:Array=[parsed.get("baglanti",{})] if version==1 else parsed.get("baglantilar",[])
    var approved_actor:Dictionary=receipt.get("oyuncu",{})
    var derived_actor:Dictionary=parsed.get("oyuncu",{})
    if (raw_edges.size()!=reviewed.size() or raw_edges.size()<(1 if version==1 else 2)
        or raw_edges.size()>(1 if version==1 else 6) or approved_actor.get("tasima")!=true
        or derived_actor.get("kimlik")!=approved_actor.get("kimlik")
        or derived_actor.get("paket")!=approved_actor.get("paket")
        or derived_actor.get("tasima")!=true):
        return false
    var files:Dictionary=parsed.get("paket_dosyalar",{})
    if files.is_empty():return false
    var safe:=RegEx.new()
    safe.compile("^(karakterler/[a-z][a-z0-9-]{0,31}|mekanlar/p[0-9]{4}-[a-z][a-z0-9-]{0,31})[.]tscn$")
    for key in files:
        if safe.search(key)==null or FileAccess.get_sha256("res://"+key)!=files[key].get("sha256"):
            return false
    if version==7:
        if not read_story_diamond(parsed,receipt,reviewed,raw_edges,files,approved_actor):return false
        if not read_ledger_decor(parsed,receipt) or not read_story_lighting(parsed,receipt):return false
        data=parsed
        route=reviewed
        return true
    var inspected:Dictionary={}
    var seen_edges:Dictionary={}
    var visited_slices:Dictionary={}
    for i in raw_edges.size():
        var edge:Dictionary=reviewed[i]
        var raw_edge:Dictionary=raw_edges[i]
        var id:Variant=raw_edge.get("kimlik")
        if id==null or edge.get("kimlik")!=id or seen_edges.has(id):return false
        seen_edges[id]=true
        for role in ["cikis","varis"]:
            var row:Dictionary=edge.get(role,{})
            var raw:Dictionary=raw_edge.get(role,{})
            if not check_endpoint(row,raw,files,inspected):
                return false
            var scene:String=row["scene"]
            if role=="cikis" and i>0:
                var previous:Dictionary=reviewed[i-1]["varis"]
                if scene!=previous["scene"] or point(previous).distance_to(point(row))<.5999:return false
            else:
                if visited_slices.has(scene):return false
                visited_slices[scene]=true
                rooms.append(inspected[scene])
            if role=="varis" and edge["cikis"]["paket"]==row["paket"]:return false
    if approved_actor.get("paket")!=reviewed[0]["cikis"]["paket"]:return false
    if rooms.size()!=reviewed.size()+1:return false
    if version==3:
        if not check_story_clues(parsed,receipt,reviewed,files,inspected):return false
    elif version in [4,5,6]:
        if not check_story_tracks(parsed,receipt,reviewed,files,inspected,version):return false
    elif parsed.has("ipuclari") or receipt.has("ipuclari"):
        return false
    if not read_ledger_decor(parsed,receipt) or not read_story_lighting(parsed,receipt):return false
    data=parsed
    route=reviewed
    return true

func same_room(a: Dictionary,b: Dictionary) -> bool:
    return a.get("paket")==b.get("paket") and a.get("mekan")==b.get("mekan")

func read_story_diamond(parsed: Dictionary,receipt: Dictionary,reviewed: Array,raw_edges: Array,
                        files: Dictionary,approved_actor: Dictionary) -> bool:
    var authorization:Variant=receipt.get("yol")
    if (not authorization is Dictionary or authorization.size()!=2 or not authorization.has_all(["secimler","donusler"])
        or parsed.get("yol")!=authorization or not authorization["secimler"] is Array
        or not authorization["donusler"] is Array or authorization["secimler"].size()!=2
        or authorization["donusler"].size()!=2 or reviewed.size()!=4 or raw_edges.size()!=4):
        return false
    var names:Array=authorization["secimler"]+authorization["donusler"]
    var source_by_id:Dictionary={}
    for raw in raw_edges:
        if not raw is Dictionary or not raw.get("kimlik") is String or source_by_id.has(raw["kimlik"]):return false
        source_by_id[raw["kimlik"]]=raw
    var inspected:Dictionary={}
    var seen:Dictionary={}
    for i in 4:
        var item:Variant=reviewed[i]
        if (not item is Dictionary or not names[i] is String or not source_by_id.has(names[i])
            or seen.has(names[i]) or item.get("kimlik")!=names[i]):return false
        seen[names[i]]=true
        var raw:Dictionary=source_by_id[names[i]]
        for side in ["cikis","varis"]:
            if not check_endpoint(item.get(side,{}),raw.get(side,{}),files,inspected):return false
        if item["cikis"]["paket"]==item["varis"]["paket"]:return false
    var start:Dictionary=reviewed[0]["cikis"]
    var first:Dictionary=reviewed[0]["varis"]
    var second:Dictionary=reviewed[1]["varis"]
    var join:Dictionary=reviewed[2]["varis"]
    if (approved_actor.get("paket")!=start["paket"] or not same_room(start,reviewed[1]["cikis"])
        or not same_room(first,reviewed[2]["cikis"]) or not same_room(second,reviewed[3]["cikis"])
        or not same_room(join,reviewed[3]["varis"])):
        return false
    diamond_layout=[[start,reviewed[1]["cikis"]],[first,reviewed[2]["cikis"]],
                    [second,reviewed[3]["cikis"]],[join,reviewed[3]["varis"]]]
    var slices:Dictionary={}
    for pair in diamond_layout:
        var scene:String=pair[0]["scene"]
        if slices.has(scene) or point(pair[0]).distance_to(point(pair[1]))<.5999:return false
        slices[scene]=true
        rooms.append(inspected[scene])
    return check_story_tracks(parsed,receipt,reviewed,files,inspected,7)

func check_story_clues(parsed: Dictionary,receipt: Dictionary,edges: Array,files: Dictionary,inspected: Dictionary) -> bool:
    var derived:Variant=parsed.get("ipuclari")
    var originals:Variant=receipt.get("ipuclari")
    if (not derived is Array or not originals is Array or derived.size()!=originals.size()
        or derived.size()!=rooms.size()):return false
    var player_id:Variant=receipt.get("oyuncu",{}).get("kimlik")
    for i in derived.size():
        if not derived[i] is Dictionary or not originals[i] is Dictionary:return false
        if not check_story_station(derived[i],originals[i],i,edges,files,inspected,player_id,false):
            return false
    story_clues=derived
    return true

func check_story_tracks(parsed: Dictionary,receipt: Dictionary,edges: Array,files: Dictionary,
                        inspected: Dictionary,version: int) -> bool:
    var derived:Variant=parsed.get("ipuclari")
    var originals:Variant=receipt.get("ipuclari")
    if (not derived is Array or not originals is Array or derived.size()!=originals.size()
        or derived.size()!=rooms.size()):return false
    var player_id:Variant=receipt.get("oyuncu",{}).get("kimlik")
    for i in derived.size():
        if not derived[i] is Dictionary or not originals[i] is Dictionary:return false
        var item:Dictionary=derived[i]
        var raw:Dictionary=originals[i]
        var extra:=1 if version in [5,6,7] else 0
        if (raw.size()!=3+extra or not raw.has_all(["paket","mekan","gozlemler"])
            or item.size()!=4+extra or not item.has_all(["paket","mekan","sahne","gozlemler"])):return false
        if version==5 and not check_story_decision(item.get("karar"),raw.get("karar")):return false
        var past:int=mini(i,1) if version==7 else int(i)
        if version in [6,7] and not check_story_branch(item.get("karar"),raw.get("karar"),originals,past):return false
        var room_row:Dictionary=diamond_layout[i][0] if not diamond_layout.is_empty() else (
            edges[0]["cikis"] if i==0 else edges[i-1]["varis"])
        if (raw["paket"]!=room_row["paket"] or raw["mekan"]!=room_row["mekan"]
            or item["paket"]!=raw["paket"] or item["mekan"]!=raw["mekan"] or item["sahne"]!=room_row["scene"]):
            return false
        var stations:Variant=item["gozlemler"]
        var chosen:Variant=raw["gozlemler"]
        if (not stations is Array or not chosen is Array or stations.size()!=chosen.size()
            or stations.size()<1 or stations.size()>3):return false
        var identified:Array[Vector3]=[]
        for j in stations.size():
            if not stations[j] is Dictionary or not chosen[j] is Dictionary or chosen[j].size()!=6:
                return false
            if chosen[j].has("paket") or chosen[j].has("mekan"):return false
            var authored:Dictionary=chosen[j].duplicate()
            authored["paket"]=raw["paket"]
            authored["mekan"]=raw["mekan"]
            if not check_story_station(stations[j],authored,i,edges,files,inspected,player_id,true):
                return false
            var where:=point(stations[j])
            for index in identified:
                if where.distance_to(index)<.6999:return false
            identified.append(where)
    story_tracks=derived
    return true

func check_story_decision(value: Variant,authored: Variant) -> bool:
    var fields:=["soru","secenekler","dogru","yanlis_yanit","dogru_yanit"]
    if (not value is Dictionary or not authored is Dictionary or value.size()!=fields.size()
        or authored.size()!=fields.size() or not value.has_all(fields) or not authored.has_all(fields)):
        return false
    for field in ["soru","yanlis_yanit","dogru_yanit"]:
        var limit:=140 if field=="soru" else 220
        if (not authored[field] is String or not value[field] is String or value[field].is_empty()
            or value[field].length()>limit or value[field]!=authored[field].strip_edges()):return false
    if not value["secenekler"] is Array or not authored["secenekler"] is Array:return false
    if value["secenekler"].size()!=2 or authored["secenekler"].size()!=2:return false
    for i in 2:
        var stored:Variant=value["secenekler"][i]
        var raw:Variant=authored["secenekler"][i]
        if (not stored is String or not raw is String or stored.is_empty() or stored.length()>100
            or stored!=raw.strip_edges()):return false
    # Godot parses JSON numbers as float. Require a finite integer choice by
    # equality to 0/1, never a truthy flag, string or optional default.
    var raw_index:Variant=authored["dogru"]
    var stored_index:Variant=value["dogru"]
    return ((raw_index is float or raw_index is int) and (raw_index==0 or raw_index==1)
        and (stored_index is float or stored_index is int) and stored_index==raw_index)

func check_branch_pair(stored: Variant,raw: Variant,limit: int) -> bool:
    if not stored is Array or not raw is Array or stored.size()!=2 or raw.size()!=2:return false
    for i in 2:
        if (not stored[i] is String or not raw[i] is String or stored[i].is_empty()
            or stored[i].length()>limit or stored[i]!=raw[i].strip_edges()):return false
    return true

func check_story_branch(value: Variant,authored: Variant,rooms_source: Array,index: int) -> bool:
    var keys:=["soru","secenekler","sonuclar","hatirla"]
    if (not value is Dictionary or not authored is Dictionary or value.size()!=4 or authored.size()!=4
        or not value.has_all(keys) or not authored.has_all(keys)):return false
    if (not value["soru"] is String or not authored["soru"] is String or value["soru"].is_empty()
        or value["soru"].length()>140 or value["soru"]!=authored["soru"].strip_edges()
        or not check_branch_pair(value["secenekler"],authored["secenekler"],100)
        or not check_branch_pair(value["sonuclar"],authored["sonuclar"],220)):return false
    var remembered:Variant=authored["hatirla"]
    var derived:Variant=value["hatirla"]
    if remembered==null:return derived==null
    if (not remembered is Dictionary or not derived is Dictionary or remembered.size()!=3 or derived.size()!=4
        or not remembered.has_all(["paket","mekan","yanitlar"])
        or not derived.has_all(["paket","mekan","yanitlar","onceki"])
        or derived["paket"]!=remembered["paket"] or derived["mekan"]!=remembered["mekan"]
        or not check_branch_pair(derived["yanitlar"],remembered["yanitlar"],220)):return false
    for earlier in index:
        var prior:Dictionary=rooms_source[earlier]
        if prior["paket"]==remembered["paket"] and prior["mekan"]==remembered["mekan"]:
            return derived["onceki"]==earlier
    return false

func check_story_station(item: Dictionary,raw: Dictionary,index: int,edges: Array,files: Dictionary,
                         inspected: Dictionary,player_id: Variant,prop: bool) -> bool:
    var extra:=1 if prop else 0
    if (raw.size()!=7+extra or not raw.has_all(["paket","mekan","ad","metin","x_cm","derinlik_cm","karakter"])
        or item.size()!=9+extra or not item.has_all(["paket","mekan","ad","metin","x_cm","derinlik_cm","karakter","sahne","origin"])
        or not raw.get("metin") is String or not item.get("metin") is String
        or not item.get("metin")==raw["metin"].strip_edges() or item["metin"].is_empty()
        or item["metin"].length()>220 or item.get("karakter")!=raw["karakter"]):return false
    if prop and (raw.get("tur") not in ["defter","mercek","numune"] or item.get("tur")!=raw["tur"]):
        return false
    var part:Dictionary=diamond_layout[index][0] if not diamond_layout.is_empty() else (
        edges[0]["cikis"] if index==0 else edges[index-1]["varis"])
    # Reuse the exact approved painted floor check; only extend the derived
    # station locally with the same room identifier expected there.
    var coordinates:=item.duplicate()
    coordinates["scene"]=item.get("sahne","")
    if coordinates["scene"]!=part["scene"] or not check_endpoint(coordinates,raw,files,inspected):return false
    if not diamond_layout.is_empty():
        for gate_row in diamond_layout[index]:
            if point(item).distance_to(point(gate_row))<.7999:return false
    elif ((index>0 and point(item).distance_to(point(edges[index-1]["varis"]))<.7999)
        or (index<edges.size() and point(item).distance_to(point(edges[index]["cikis"]))<.7999)):
        return false
    var resident:Variant=item.get("karakter")
    if resident!=null and (not resident is String or resident==player_id
        or not part.get("cast",[]).has(resident)):return false
    if resident!=null:
        var sample:=rooms[index].instantiate() as Node3D
        if sample==null:return false
        var matches:=0
        for node in all_nodes(sample):
            if node is Node3D and node.get_meta("aura_spawned_character","")==resident:
                if node.scene_file_path!="res://karakterler/"+resident+".tscn":
                    sample.free()
                    return false
                matches+=1
        sample.free()
        if matches!=1:return false
    return true

func check_endpoint(row: Dictionary,raw: Dictionary,files: Dictionary,inspected: Dictionary) -> bool:
    var origin:=point(row)
    if (not origin.is_finite() or not is_equal_approx(origin.y,.16)
        or row.get("paket")!=raw.get("paket") or row.get("mekan")!=raw.get("mekan")
        or row.get("ad")!=str(raw.get("ad","")).strip_edges()
        or not is_equal_approx(origin.x,float(raw.get("x_cm",10000))/100.)
        or not is_equal_approx(origin.z,float(raw.get("derinlik_cm",10000))/100.)):
        return false
    var scene_id: String=row.get("scene","")
    if scene_id!=("p%04d-%s" % [int(raw["paket"]),raw["mekan"]]):return false
    var path:="mekanlar/"+scene_id+".tscn"
    if not files.has(path):return false
    if not inspected.has(scene_id):
        var packed:=load("res://"+path) as PackedScene
        if not packed:return false
        inspected[scene_id]=packed
    var sample:=inspected[scene_id].instantiate() as Node3D
    if not sample:return false
    var on_ground:=supported_floor(sample,origin)
    sample.free()
    return on_ground

func point(row: Dictionary) -> Vector3:
    var v:Array=row.get("origin",[])
    return Vector3(float(v[0]),float(v[1]),float(v[2])) if v.size()==3 else Vector3.INF

func all_nodes(parent: Node) -> Array[Node]:
    var out:Array[Node]=[parent]
    var cursor:=0
    while cursor<out.size():
        out.append_array(out[cursor].get_children())
        cursor+=1
    return out

func supported_floor(root: Node3D,origin: Vector3) -> bool:
    # Validate against actual known template floor geometry in this immutable
    # slice, not its title. This is footprint support, not cached navigation.
    for node in all_nodes(root):
        var floor_mesh := node as MeshInstance3D
        if not is_instance_valid(floor_mesh) or not floor_mesh.mesh or not str(floor_mesh.name) in [
            "Peron döşemesi","Atölye döşemesi","Çatı döşemesi"]:continue
        var tf:Transform3D=floor_mesh.transform
        var parent:=floor_mesh.get_parent() as Node3D
        while is_instance_valid(parent):
            tf=parent.transform*tf
            if parent==root:break
            parent=parent.get_parent() as Node3D
        var area: AABB=tf*floor_mesh.get_aabb()
        if (area.size.x>=4. and area.size.z>=3. and area.size.y<=.25
            and origin.x>=area.position.x+.15 and origin.x<=area.end.x-.15
            and origin.z>=area.position.z+.15 and origin.z<=area.end.z-.15
            and absf(area.end.y-origin.y)<=.12):return true
    return false

func resident_in(source: Node3D) -> Array[Node3D]:
    var out:Array[Node3D]=[]
    var key:String=data["oyuncu"]["kimlik"]
    for node in all_nodes(source):
        if node is Node3D and node.get_meta("aura_spawned_character","")==key:
            out.append(node)
    return out

func start() -> void:
    if approval_pending or start_button.disabled:return
    close_checkpoint_delete(false)
    if is_instance_valid(checkpoint_message):checkpoint_message.text=""
    mount_stage(0)

func mount_stage(index: int,previous_choices: Array=[]) -> bool:
    var expected_rooms:=4 if uses_diamond() else route.size()+1
    if route.is_empty() or rooms.size()!=expected_rooms or index<0 or index>=rooms.size():return false
    var inbound:=checkpoint_inbound_edge(index,previous_choices)
    if index>0 and inbound<0:return false
    if not uses_diamond() and uses_branch_story() and index>0 and branch_checkpoint_text(checkpoint_scope,index,previous_choices).is_empty():
        return false
    var first:=rooms[0].instantiate() as Node3D
    var roster:=resident_in(first)
    if roster.size()!=1:
        first.free()
        blocked()
        return false
    var candidate:=roster[0]
    var id:String=data["oyuncu"]["kimlik"]
    if candidate.scene_file_path!="res://karakterler/"+id+".tscn":
        first.free()
        blocked()
        return false
    var candidate_skeleton:Skeleton3D
    var candidate_player:AnimationPlayer
    for node in all_nodes(candidate):
        if node is Skeleton3D:candidate_skeleton=node
        if node is AnimationPlayer:candidate_player=node
    if (not is_instance_valid(candidate_skeleton) or candidate_skeleton.get_bone_count()<16
        or not is_instance_valid(candidate_player) or not candidate_player.has_animation("Adım")
        or not candidate_player.has_animation("Bekleme")):
        first.free()
        blocked()
        return false
    var destination:=first
    if index>0:
        destination=rooms[index].instantiate() as Node3D
        if not is_instance_valid(destination) or not resident_in(destination).is_empty():
            if is_instance_valid(destination):destination.free()
            first.free()
            blocked()
            return false
    clear_play()
    add_child(first)
    actor=candidate
    actor.reparent(self,true)
    skeleton=candidate_skeleton
    player=candidate_player
    room=destination
    if first!=destination:
        first.free()
        add_child(room)
    stage=index
    decision_trail=previous_choices.duplicate()
    if index==0:
        var exit_origin:=point(route[0]["cikis"])
        var spawn_x:=0. if uses_diamond() else (-2.10 if exit_origin.x>=0. else 2.10)
        actor.global_position=Vector3(spawn_x,actor.global_position.y,2.13)
        if not uses_diamond():gate=place_gate(route[0]["cikis"],Color("#edb670"))
    else:
        mount_arrival(route[inbound]["varis"])
    mount_story_clue()
    start_button.text="Baştan incele"
    start_button.release_focus()
    controls.visible=true
    play("Bekleme")
    refresh()
    refresh_checkpoint()
    return true

func clear_play() -> void:
    clear_visit_lighting()
    wipe_story_props()
    for old in [actor,room,gate,arrival_gate]:
        if is_instance_valid(old):old.free()
    actor=null;room=null;gate=null;arrival_gate=null;player=null;skeleton=null;story_marker=null
    story_collected=false
    observed_count=0
    reset_story_decision()
    if is_instance_valid(story_label):story_label.hide()
    held.clear()
    decision_trail.clear()
    active_entry.clear()
    stage=-1

func place_gate(row: Dictionary,tone: Color) -> Node3D:
    var marker:=Node3D.new()
    marker.name="OnayliEsik"
    add_child(marker)
    marker.global_position=point(row)
    for piece in [[Vector3(-.25,.25,0),Vector3(.034,.49,.038)],
                  [Vector3(.25,.25,0),Vector3(.034,.49,.038)],
                  [Vector3(0,.50,0),Vector3(.53,.034,.038)],
                  [Vector3(0,.012,0),Vector3(.53,.020,.11)]]:
        var shape:=BoxMesh.new()
        shape.size=piece[1]
        var mesh:=MeshInstance3D.new()
        mesh.mesh=shape
        mesh.position=piece[0]
        var material:=StandardMaterial3D.new()
        material.albedo_color=tone
        material.emission_enabled=true
        material.emission=tone
        material.emission_energy_multiplier=.24
        mesh.material_override=material
        marker.add_child(mesh)
    var title:=Label3D.new()
    title.text=row["ad"]
    title.font_size=32
    title.pixel_size=.0027
    title.outline_size=8
    title.position=Vector3(0,.63,0)
    title.billboard=BaseMaterial3D.BILLBOARD_ENABLED
    marker.add_child(title)
    return marker

func story_enabled() -> bool:
    return not story_clues.is_empty() or not story_tracks.is_empty()

func room_observations(index: int) -> Array:
    if index<0 or index>=rooms.size():return []
    if not story_tracks.is_empty():return story_tracks[index]["gozlemler"]
    return [story_clues[index]] if not story_clues.is_empty() else []

func needs_story_clue() -> bool:
    return story_enabled() and stage>=0 and stage<rooms.size() and not story_collected

func wipe_story_props() -> void:
    for prop in story_props:
        if is_instance_valid(prop):prop.free()
    story_props.clear()
    if is_instance_valid(story_marker):story_marker.free()
    story_marker=null

func mount_story_clue() -> void:
    mount_visit_lighting()
    if not story_enabled():return
    wipe_story_props()
    story_collected=false
    observed_count=0
    reset_story_decision()
    story_label.hide()
    if not story_tracks.is_empty():
        for station in room_observations(stage):
            story_props.append(make_observation(station,story_props.size()+1))
        update_observations()
        return
    var clue:Dictionary=story_clues[stage]
    story_marker=Node3D.new()
    story_marker.name="OnayliYerelIpucu"
    add_child(story_marker)
    story_marker.global_position=point(clue)
    var ring:=TorusMesh.new()
    ring.inner_radius=.13
    ring.outer_radius=.20
    var material:=StandardMaterial3D.new()
    material.albedo_color=Color("#b0a2ff")
    material.emission_enabled=true
    material.emission=Color("#b0a2ff")
    material.emission_energy_multiplier=.45
    var mesh:=MeshInstance3D.new()
    mesh.mesh=ring
    mesh.material_override=material
    story_marker.add_child(mesh)
    var title:=Label3D.new()
    title.text=clue["ad"]
    title.font_size=32
    title.pixel_size=.0027
    title.outline_size=8
    title.position=Vector3(0,.35,0)
    title.billboard=BaseMaterial3D.BILLBOARD_ENABLED
    story_marker.add_child(title)
    story_label.hide()

func mount_observation_mesh(parent: Node3D,mesh: PrimitiveMesh,at: Vector3,palette: Color) -> MeshInstance3D:
    var material:=StandardMaterial3D.new()
    material.albedo_color=palette
    material.roughness=.70
    var component:=MeshInstance3D.new()
    component.mesh=mesh
    component.material_override=material
    parent.add_child(component)
    component.position=at
    return component

func observation_box(parent: Node3D,at: Vector3,size: Vector3,palette: Color) -> void:
    var mesh:=BoxMesh.new()
    mesh.size=size
    mount_observation_mesh(parent,mesh,at,palette)

func make_observation(station: Dictionary,ordinal: int=0) -> Node3D:
    var prop:=Node3D.new()
    prop.name="OnayliGozlemNesnesi"
    prop.set_meta("aura_observation_shape",station["tur"])
    add_child(prop)
    prop.global_position=point(station)
    var room_key:=""
    if stage>=0 and stage<story_tracks.size():
        var group:Dictionary=story_tracks[stage]
        room_key=ledger_key(int(group["paket"]),group["mekan"],ordinal)
    var decor:Dictionary=ledger_decor.get(room_key,{})
    if not decor.is_empty():
        var model:Node3D=decor["scene"].instantiate()
        prop.add_child(model)
        prop.set_meta("aura_ledger_angle",decor["angle"])
        prop.set_meta("aura_ledger_finish",decor["finish"])
        prop.set_meta("aura_ledger_opened",false)
    else:
        var wood:=Color("#4b6873")
        var ivory:=Color("#e4d7af")
        observation_box(prop,Vector3(0,.026,0),Vector3(.34,.05,.27),wood)
        observation_box(prop,Vector3(0,.19,0),Vector3(.10,.30,.11),Color("#274550"))
        observation_box(prop,Vector3(0,.36,0),Vector3(.29,.048,.22),wood)
        match station["tur"]:
            "defter":
                observation_box(prop,Vector3(0,.405,0),Vector3(.23,.045,.155),Color("#426b91"))
                observation_box(prop,Vector3(.023,.428,.003),Vector3(.17,.010,.125),ivory)
                observation_box(prop,Vector3(-.081,.429,0),Vector3(.026,.013,.142),Color("#2b4a65"))
            "mercek":
                var rim:=TorusMesh.new()
                rim.inner_radius=.060
                rim.outer_radius=.085
                var ring:=mount_observation_mesh(prop,rim,Vector3(0,.49,0),Color("#c59257"))
                ring.rotation.x=PI*.5
                var disc:=CylinderMesh.new()
                disc.top_radius=.058
                disc.bottom_radius=.058
                disc.height=.012
                var lens:=mount_observation_mesh(prop,disc,Vector3(0,.486,0),Color("#81c5ba"))
                lens.rotation.x=PI*.5
                observation_box(prop,Vector3(0,.414,0),Vector3(.038,.085,.044),Color("#9a6947"))
            "numune":
                for i in 3:
                    var sample:=SphereMesh.new()
                    sample.radius=.029+i*.009
                    sample.height=.059+i*.013
                    var color:=Color("#a98755") if i==0 else (Color("#699b81") if i==1 else Color("#7299ba"))
                    var chip:=mount_observation_mesh(prop,sample,Vector3(-.071+.073*i,.419,0),color)
                    chip.scale=Vector3(1.,.72,1.04)
    var title:=Label3D.new()
    title.name="GozlemDurumu"
    title.font_size=29
    title.pixel_size=.0027
    title.outline_size=8
    title.position=Vector3(0,.67,0)
    title.billboard=BaseMaterial3D.BILLBOARD_ENABLED
    prop.add_child(title)
    return prop

func open_approved_ledger(prop: Node3D) -> void:
    if not prop.has_meta("aura_ledger_opened") or prop.get_meta("aura_ledger_opened"):return
    var pivot:=prop.find_child("DefterKapagi",true,false) as Node3D
    if not is_instance_valid(pivot):return
    prop.set_meta("aura_ledger_opened",true)
    var motion:=prop.create_tween().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
    motion.tween_property(pivot,"rotation:z",deg_to_rad(float(prop.get_meta("aura_ledger_angle"))),.24)

func update_observations() -> void:
    story_marker=null
    var list:=room_observations(stage)
    for i in story_props.size():
        var prop:=story_props[i]
        var label:=prop.get_node("GozlemDurumu") as Label3D
        if i<observed_count:
            label.text="%d · İncelendi" % [i+1]
            label.modulate=Color("#b7c4c6")
            prop.set_meta("aura_observation_state","read")
            open_approved_ledger(prop)
        elif i==observed_count:
            story_marker=prop
            label.text="%d · %s" % [i+1,list[i]["ad"]]
            label.modulate=Color("#c6b8ff")
            prop.set_meta("aura_observation_state","current")
        else:
            label.text="%d · Sırada" % [i+1]
            label.modulate=Color("#929fa7")
            prop.set_meta("aura_observation_state","locked")

func near_story_clue() -> bool:
    if not needs_story_clue() or not is_instance_valid(story_marker) or not is_instance_valid(actor):return false
    var delta:=actor.global_position-story_marker.global_position
    return Vector2(delta.x,delta.z).length()<=RADIUS

func collect_story_clue() -> void:
    if not near_story_clue():return
    var observations:=room_observations(stage)
    var clue:Dictionary=observations[observed_count]
    observed_count+=1
    update_visit_lighting()
    story_collected=observed_count==observations.size()
    if story_tracks.is_empty():
        story_marker.visible=false
    else:
        update_observations()
    var credited:Variant=clue["karakter"]
    var tag:="Yerel ipucu"
    if credited!=null:
        for node in all_nodes(room):
            if node is Node3D and node.get_meta("aura_spawned_character","")==credited:
                var resident_title:=str(node.get_parent().name).trim_suffix(" başlangıcı")
                if not resident_title.is_empty():tag+=" · "+resident_title
                break
    story_label.text="%s · %s — %s" % [tag,clue["ad"],clue["metin"]]
    story_label.show()
    if needs_story_decision():show_story_decision()
    refresh()

func interact() -> void:
    if needs_story_clue():
        collect_story_clue()
    elif not needs_story_decision():
        cross()

func near_gate() -> bool:
    if (active_edge().is_empty() or needs_story_clue() or needs_story_decision()
        or not is_instance_valid(actor) or not is_instance_valid(gate)):return false
    var delta:=actor.global_position-gate.global_position
    return Vector2(delta.x,delta.z).length()<=RADIUS

func play(clip: String) -> void:
    if is_instance_valid(player) and player.current_animation!=clip:player.play(clip,.10)

func refresh() -> void:
    if needs_story_decision():
        action.hide()
        action.disabled=true
        note.text="Mekân %d/%d · Tüm gözlemler tamamlandı; yerel kararını seç." % [stage+1,rooms.size()]
        return
    if needs_story_clue():
        action.visible=true
        action.text="E · Yerel ipucunu incele" if story_tracks.is_empty() else "E · Sıradaki nesneyi incele"
        action.disabled=not near_story_clue()
        var observations:=room_observations(stage)
        var clue:Dictionary=observations[observed_count]
        if story_tracks.is_empty():
            note.text="Mekân %d/%d · %s — eşiği açmak için mor işarete yaklaş." % [stage+1,rooms.size(),clue["ad"]]
            if stage==route.size():note.text="Son mekân · %s — rotayı tamamlamak için mor işarete yaklaş." % clue["ad"]
        else:
            note.text="Mekân %d/%d · Gözlem %d/%d — %s" % [
                stage+1,rooms.size(),observed_count+1,observations.size(),clue["ad"]]
        if stage>0:note.text="Varış: %s · %s" % [active_entry["ad"],note.text]
        return
    action.visible=not active_edge().is_empty()
    action.text="E · Onaylı eşikten geç"
    action.disabled=not near_gate()
    if action.visible:
        var exit:Dictionary=active_edge()["cikis"]
        var delta:=actor.global_position-gate.global_position
        var here:="Paket %d · %s · %.1f m — ok tuşlarıyla yaklaş." % [exit["paket"],exit["ad"],Vector2(delta.x,delta.z).length()]
        if stage>0:
            if uses_diamond():
                here="Varış: %s · Birleşim eşiği — %s" % [active_entry["ad"],here]
            else:
                here="Varış: %s · Sıradaki eşik %d/%d — %s" % [active_entry["ad"],stage+1,route.size(),here]
        note.text=here
    elif stage==rooms.size()-1:
        var entry:=active_entry
        if story_enabled() and story_collected and not needs_story_decision():
            var complete:=story_clues.size()
            if uses_diamond():
                for index in [0,1+int(decision_trail[0]),3]:complete+=room_observations(index).size()
            else:
                for group in story_tracks:complete+=group["gozlemler"].size()
            note.text="Öykü rotası tamamlandı · %d/%d %s. Başka açık geçit yok." % [
                complete,complete,"ipucu" if story_tracks.is_empty() else "gözlem"]
        else:
            note.text="Paket %d · Varış: %s · Aynı oyuncu. Bu incelemede başka çıkış yok." % [entry["paket"],entry["ad"]]

func cross() -> void:
    if not near_gate():return
    if uses_branch_story():
        var visited:=0 if stage==0 else 1
        if decision_selection not in [0,1] or decision_trail.size()!=(visited if uses_diamond() else stage):return
    var edge:=active_edge()
    if room.scene_file_path!="res://mekanlar/"+edge["cikis"]["scene"]+".tscn":return
    var next_index:=(1+decision_selection if stage==0 else 3) if uses_diamond() else stage+1
    var destination:=rooms[next_index].instantiate() as Node3D
    if not is_instance_valid(destination) or not resident_in(destination).is_empty():
        if is_instance_valid(destination):destination.free()
        clear_play()
        blocked()
        return
    room.free()
    room=destination
    add_child(room)
    var entry:Dictionary=edge["varis"]
    if uses_branch_story():decision_trail.append(decision_selection)
    stage=next_index
    if is_instance_valid(checkpoint_message):checkpoint_message.text=""
    mount_arrival(entry)
    mount_story_clue()
    refresh()
    refresh_checkpoint()

func mount_arrival(entry: Dictionary) -> void:
    active_entry=entry.duplicate()
    var target:=point(entry)
    actor.global_position=Vector3(target.x,actor.global_position.y,target.z)
    held.clear()
    play("Bekleme")
    if is_instance_valid(gate):gate.free()
    if is_instance_valid(arrival_gate):arrival_gate.free()
    gate=null
    arrival_gate=place_gate(entry,Color("#5bcabb"))
    if not active_edge().is_empty():
        gate=place_gate(active_edge()["cikis"],Color("#edb670"))

func move_once(direction: Vector2,step: float) -> void:
    if stage<0 or not is_instance_valid(actor) or not direction.is_finite() or not is_finite(step):return
    var d:=direction.limit_length()*clampf(step,0.,.26)
    var from:=actor.global_position
    var next:=Vector3(clampf(from.x+d.x,-2.25,2.25),from.y,clampf(from.z+d.y,1.02,2.22))
    if not from.is_equal_approx(next):
        actor.global_position=next
        actor.rotation.y=atan2(-d.x,-d.y)
        play("Adım")
    refresh()

func _process(delta: float) -> void:
    if stage<0 or not is_finite(delta):return
    var direction:=Vector2.ZERO
    for code in held:
        direction+=MOVE[code]
    if direction==Vector2.ZERO:
        play("Bekleme")
    else:
        move_once(direction,1.5*clampf(delta,0.,.1))

func _input(event: InputEvent) -> void:
    if not event is InputEventKey:return
    var code:int=event.physical_keycode if event.physical_keycode!=0 else event.keycode
    if stage<0:
        if code==KEY_ESCAPE and event.pressed and not pending_delete.is_empty() and delete_panel.visible:
            cancel_checkpoint_delete()
            get_viewport().set_input_as_handled()
        return
    if code==KEY_E:
        if event.pressed and not event.echo:interact()
    elif MOVE.has(code):
        if needs_story_decision():
            # Leave Tab/Enter/Space to the focused native choice button.
            return
        if event.pressed:held[code]=true
        else:held.erase(code)
    elif code==KEY_ESCAPE and event.pressed:
        clear_play()
        controls.visible=false
        start_button.text="Geçit incelemesini başlat"
        note.text="Geçit incelemesi kapalı. Orijinal paketler değiştirilmedi."
        if is_instance_valid(checkpoint_message):checkpoint_message.text=""
        refresh_checkpoint()
    else:return
    get_viewport().set_input_as_handled()

func _notification(what: int) -> void:
    if what==NOTIFICATION_APPLICATION_FOCUS_OUT:
        held.clear()
