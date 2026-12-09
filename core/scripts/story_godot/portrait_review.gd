extends VBoxContainer
## Selected actor only. Review values are transient and never write scenes.
signal close_up_changed(enabled: bool)
signal studio_frame_requested(heading: float, incline: float, framing: String)
const Studio = preload("res://portrait_studio_controls.gd")
var studio := Studio.new()
var review_actor: Node3D

const CHANNELS := [
    ["smile","Gülümseme","Gülümseme",""],
    ["left_eye","Sol göz kapama","Göz kapama","L"],
    ["right_eye","Sağ göz kapama","Göz kapama","R"],
    ["brows","Kaş kaldır","Kaş kaldır",""],
]
const FACE_CRAFT := ["Yanak kaldırma","Çene gerilimi"]
var craft_row := HFlowContainer.new()
var craft_sliders: Array[HSlider] = []
var craft_mesh: MeshInstance3D
var face: MeshInstance3D
var trigger := Button.new()
var detail := VBoxContainer.new()
var caption := Label.new()
var sliders: Dictionary = {}
var bindings: Dictionary = {}
var close_up := false
var gaze_row := HBoxContainer.new()
var gaze_slider := HSlider.new()
var gaze_bindings: Array[MeshInstance3D] = []
const GAZE_STAMP:="goz-akina-oturan-bakis-1"
const GAZE_PARTS:=["iris-edge","iris","pupil","eye-glint"]
var gaze_compare:=Button.new()
var gaze_hint:=Label.new()
var _curved_gaze:=false
var _gaze_comparison:Dictionary={}
var brow_row := VBoxContainer.new()
var brow_sliders: Dictionary = {}
var brow_bindings: Dictionary = {}
var lid_row := VBoxContainer.new()
var lid_sliders: Dictionary = {}
var lid_bindings: Dictionary = {}
const BLINK_STAMP := "birlesen-kirpik-cizgisi-1"
const BLINK_PARTS := ["upper","lower","lash"]
const EYE_CONTROLS := ["left_eye","right_eye"]
const BLINK_SECONDS := [.38,1.20]
var blink_row := HFlowContainer.new()
var blink_side := OptionButton.new()
var blink_rate := OptionButton.new()
var blink_start := Button.new()
var blink_cancel := Button.new()
var blink_note := Label.new()
var blink_active := false
var blink_elapsed := 0.
var _blink_duration := 0.
var _blink_actor_id := 0
var _blink_seal := false
var _blink_saved: Dictionary = {}
var _blink_channels: Array[String] = []

var brow_readouts: Dictionary = {}
var brow_compare := Button.new()
var brow_reset := Button.new()
var brow_preset := OptionButton.new()
var brow_note := Label.new()
# Visual references only. No presets or neutral comparison are written to files.
const BROW_POSES := [
    ["Özel",0.,0.],
    ["Dikkat",.36,.36],
    ["Düşünceli",-.46,-.46],
    ["Kuşkulu",.61,-.37],
    ["Temkinli",-.47,.53],
]

func _ready() -> void:
    name = "PortreInceleme"
    var heading := HBoxContainer.new()
    add_child(heading)
    trigger.text = "Portreye yaklaş"
    trigger.custom_minimum_size = Vector2(158,36)
    trigger.disabled = true
    trigger.pressed.connect(func(): toggle_close_up(not close_up))
    heading.add_child(trigger)
    caption.text = "Mimikleri incelemek için bir karakter seç."
    caption.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    caption.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    heading.add_child(caption)
    add_child(detail)
    detail.visible = false
    detail.add_child(studio)
    studio.frame_requested.connect(func(heading:float,incline:float,framing:String):
        studio_frame_requested.emit(heading,incline,framing))
    for i in [0,2]:
        var row := HBoxContainer.new()
        detail.add_child(row)
        for j in [i,i+1]:
            var channel: Array = CHANNELS[j]
            var name_label := Label.new()
            name_label.text = channel[1]
            name_label.custom_minimum_size.x = 105.
            row.add_child(name_label)
            var slider := HSlider.new()
            slider.min_value = 0.
            slider.max_value = 1.
            slider.step = .01
            slider.custom_minimum_size.x = 38.
            slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
            slider.tooltip_text = channel[1] + " · ok tuşlarıyla ayarla"
            slider.value_changed.connect(apply.bind(channel[0]))
            row.add_child(slider)
            sliders[channel[0]] = slider
    studio.attach_smile_slider(sliders["smile"])
    studio.smile_preview_requested.connect(apply.bind("smile"))
    detail.add_child(craft_row)
    craft_row.visible=false
    for index in FACE_CRAFT.size():
        var pair := HBoxContainer.new()
        craft_row.add_child(pair)
        var label := Label.new()
        label.text=FACE_CRAFT[index]
        pair.add_child(label)
        var slider := HSlider.new()
        slider.min_value=0.
        slider.max_value=1.
        slider.step=.01
        slider.custom_minimum_size.x=96.
        slider.tooltip_text=FACE_CRAFT[index]+" · ok tuşlarıyla ayarla"
        slider.value_changed.connect(apply_face_craft.bind(index))
        pair.add_child(slider)
        craft_sliders.append(slider)
    detail.add_child(gaze_row)
    var gaze_label := Label.new()
    gaze_label.text = "Bakış · sağ / sol"
    gaze_row.add_child(gaze_label)
    gaze_row.add_child(gaze_slider)
    gaze_row.visible = false
    gaze_slider.min_value = -1.
    gaze_slider.max_value = 1.
    gaze_slider.step = .01
    gaze_slider.tooltip_text = "Karakterin sağı, orta, karakterin solu · ok tuşlarıyla ayarla"
    gaze_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    gaze_slider.value_changed.connect(apply_gaze)
    gaze_compare.text="Merkezle karşılaştır"
    gaze_compare.tooltip_text="Bakışı geçici ortala; kırpma, göz kapağı ve diğer mimikler sürer."
    gaze_compare.toggle_mode=true
    gaze_compare.toggled.connect(show_neutral_gaze)
    gaze_row.add_child(gaze_compare)
    gaze_hint.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    detail.add_child(gaze_hint)
    refresh_gaze_comparison()
    detail.add_child(brow_row)
    brow_row.visible = false
    for side in ["L","R"]:
        var row := HBoxContainer.new()
        brow_row.add_child(row)
        var label := Label.new()
        label.text = "Sol kaş" if side=="L" else "Sağ kaş"
        label.custom_minimum_size.x = 105.
        row.add_child(label)
        var slider := HSlider.new()
        slider.min_value = -1.
        slider.max_value = 1.
        slider.step = .01
        slider.tooltip_text = label.text + " · çat, nötr, kavisle"
        slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
        slider.value_changed.connect(apply_brow.bind(side))
        row.add_child(slider)
        brow_sliders[side]=slider
        var reading := Label.new()
        reading.custom_minimum_size.x = 106.
        reading.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
        row.add_child(reading)
        brow_readouts[side]=reading
    var expression_actions:=HFlowContainer.new()
    brow_row.add_child(expression_actions)
    for pose in BROW_POSES:
        brow_preset.add_item(pose[0])
    brow_preset.tooltip_text="Yalnız bu karakterin kaşlarını örnek bir konuma getir."
    brow_preset.item_selected.connect(select_brow_preset)
    expression_actions.add_child(brow_preset)
    brow_compare.text="Nötrle karşılaştır"
    brow_compare.toggle_mode=true
    brow_compare.tooltip_text="Kaşları geçici olarak nötr gösterir; bakış ve kırpma korunur."
    brow_compare.toggled.connect(compare_brows)
    expression_actions.add_child(brow_compare)
    brow_reset.text="Yalnız kaşları sıfırla"
    brow_reset.pressed.connect(reset_brows)
    expression_actions.add_child(brow_reset)
    for control in [brow_preset,brow_compare,brow_reset]:
        control.custom_minimum_size.y=36.
    brow_note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    brow_row.add_child(brow_note)
    update_brow_review()
    detail.add_child(lid_row)
    lid_row.visible=false
    for side in ["L","R"]:
        var row := HBoxContainer.new()
        lid_row.add_child(row)
        var label := Label.new()
        label.text = "Sol göz açıklığı" if side=="L" else "Sağ göz açıklığı"
        label.custom_minimum_size.x = 105.
        row.add_child(label)
        var slider := HSlider.new()
        slider.min_value = -1.
        slider.max_value = 1.
        slider.step = .01
        slider.tooltip_text = label.text + " · kıs, nötr, geniş aç"
        slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
        slider.value_changed.connect(apply_lid.bind(side))
        row.add_child(slider)
        lid_sliders[side]=slider
    build_blink_preview()
    var actions := HBoxContainer.new()
    detail.add_child(actions)
    preset(actions,"Hafif gülümseme",{"smile":.42})
    preset(actions,"Sol göz kırpma",{"left_eye":1.,"brows":.33})
    preset(actions,"Sıfırla",{})

func build_blink_preview() -> void:
    set_process(false)
    detail.add_child(blink_row)
    blink_side.accessibility_name = "Önizlenecek göz"
    blink_rate.accessibility_name = "Göz kırpma hızı"
    for label in ["İki göz","Yalnız sol","Yalnız sağ"]:
        blink_side.add_item(label)
    for label in ["Normal kırpma","Yavaş inceleme"]:
        blink_rate.add_item(label)
    blink_side.tooltip_text = "Taraflar karakterin soluna ve sağına göredir."
    blink_rate.tooltip_text = "Yavaş hız, kapakların temasını incelemek içindir."
    blink_start.text = "Göz kırpmayı oynat"
    blink_start.tooltip_text = "Seçili portreyi bir kez hareket ettir, ardından mevcut ifadeye dön."
    blink_start.pressed.connect(start_blink_preview)
    blink_cancel.text = "Kırpmayı durdur"
    blink_cancel.pressed.connect(stop_blink_preview.bind(true))
    for control in [blink_side,blink_rate,blink_start,blink_cancel]:
        control.custom_minimum_size.y=34.
        blink_row.add_child(control)
    blink_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
    detail.add_child(blink_note)
    refresh_blink_controls()

func has_fitted_lids() -> bool:
    # The portable importer separately checks provenance/geometry. Do not
    # infer availability from the presence of generic blink controls.
    for side in ["L","R"]:
        var selected: Array = lid_bindings.get(side,[])
        if selected.size()!=4:
            return false
        var trusted: Dictionary = {}
        var seen_sclera:=false
        for node in selected:
            if not is_instance_valid(node):
                return false
            var extra: Variant = node.get_meta("extras",{})
            if not extra is Dictionary:
                return false
            var role: String = extra.get("aura_lid_role","")
            if role in BLINK_PARTS:
                if trusted.has(role) or extra.get("aura_blink_seal")!=BLINK_STAMP:
                    return false
                trusted[role]=true
            elif role=="sclera" and not seen_sclera and not extra.has("aura_blink_seal"):
                seen_sclera=true
            else:
                return false
        if not seen_sclera or trusted.size()!=BLINK_PARTS.size():
            return false
    return true

func refresh_blink_controls() -> void:
    var can_preview := _blink_seal and close_up and is_instance_valid(review_actor)
    blink_row.visible = can_preview
    blink_note.visible = can_preview
    blink_start.disabled = not can_preview or blink_active
    blink_cancel.disabled = not blink_active
    blink_side.disabled = blink_active
    blink_rate.disabled = blink_active
    if can_preview:
        blink_note.text = ("Sadece seçili göz hareket ediyor; durdurunca mevcut ifadeye dönülür."
            if blink_active else "Bir defalık yerel önizleme. Göz, bakış ve sahne ayarların kalıcı olarak değiştirilmez.")

func start_blink_preview() -> void:
    if blink_start.disabled or blink_active or not _blink_seal or not close_up or not is_instance_valid(review_actor):
        return
    if blink_side.selected not in [0,1,2] or blink_rate.selected not in [0,1]:
        return
    var had_focus := blink_start.has_focus()
    _blink_channels.clear()
    if blink_side.selected!=2: _blink_channels.append("left_eye")
    if blink_side.selected!=1: _blink_channels.append("right_eye")
    _blink_saved.clear()
    for channel in _blink_channels:
        var slider := sliders[channel] as HSlider
        _blink_saved[channel]=[slider.value,slider.editable]
        slider.editable=false
    _blink_actor_id=review_actor.get_instance_id()
    _blink_duration=BLINK_SECONDS[blink_rate.selected]
    blink_elapsed=0.
    blink_active=true
    refresh_blink_controls()
    if had_focus: blink_cancel.grab_focus()
    set_process(true)

func _process(delta: float) -> void:
    if not blink_active:
        set_process(false)
        return
    if not is_instance_valid(review_actor) or review_actor.get_instance_id()!=_blink_actor_id or not close_up:
        stop_blink_preview(false)
        return
    if not is_finite(delta) or delta<0.:
        stop_blink_preview(true)
        return
    blink_elapsed+=delta
    var progress:=clampf(blink_elapsed/_blink_duration,0.,1.)
    if progress>=1.:
        stop_blink_preview(true)
        return
    var weight:=smoothstep(0.,.40,progress)*(1.-smoothstep(.53,1.,progress))
    for channel in _blink_channels:
        var slider:=sliders[channel] as HSlider
        var value:=lerpf(float(_blink_saved[channel][0]),1.,weight)
        slider.set_value_no_signal(value)
        apply(slider.value,channel)

func stop_blink_preview(restore_pose:bool=false, keep_focus:bool=true) -> void:
    if not blink_active:
        return
    var had_focus:=blink_cancel.has_focus()
    var same_actor:=is_instance_valid(review_actor) and review_actor.get_instance_id()==_blink_actor_id
    set_process(false)
    blink_active=false
    for channel in _blink_saved:
        var slider:=sliders[channel] as HSlider
        var initial:Array=_blink_saved[channel]
        if restore_pose and same_actor and close_up:
            slider.set_value_no_signal(initial[0])
            apply(slider.value,channel)
        slider.editable=initial[1]
    _blink_channels.clear()
    _blink_saved.clear()
    _blink_actor_id=0
    refresh_blink_controls()
    if keep_focus and had_focus and can_focus_blink_start(): blink_start.grab_focus()

func can_focus_blink_start() -> bool:
    return blink_start.is_visible_in_tree() and not blink_start.disabled

func preset(row: HBoxContainer, title: String, channels: Dictionary) -> void:
    var button := Button.new()
    button.text = title
    button.custom_minimum_size.y = 32.
    button.pressed.connect(set_mix.bind(channels))
    row.add_child(button)

func bind_actor(candidate: Node3D) -> void:
    release()
    if not is_instance_valid(candidate):
        return
    for channel in CHANNELS:
        bindings[channel[0]] = []
    for node in candidate.find_children("*","MeshInstance3D",true,false):
        var mesh := node as MeshInstance3D
        if not mesh.mesh:
            continue
        var extras=mesh.get_meta("extras",{})
        if not extras is Dictionary:
            continue
        if extras.get("aura_portrait_part")=="face" and mesh.get_blend_shape_count()>0:
            face=mesh
            if (extras.get("aura_face_craft")=="ten-mimik-1" and mesh.get_blend_shape_count()==3
                and mesh.mesh.get_blend_shape_name(0)=="Gülümseme"
                and mesh.mesh.get_blend_shape_name(1)==FACE_CRAFT[0]
                and mesh.mesh.get_blend_shape_name(2)==FACE_CRAFT[1]):
                craft_mesh=mesh
        if (extras.get("aura_eye_gaze") == "yatay-bakis-1" and mesh.get_blend_shape_count() == 3
            and mesh.mesh.get_blend_shape_name(1) == "Bakış sol" and mesh.mesh.get_blend_shape_name(2) == "Bakış sağ"):
            gaze_bindings.append(mesh)
        var side := str(extras.get("aura_face_side",""))
        if (extras.get("aura_brow_expression")=="kas-kavis-1" and extras.get("aura_portrait_part")=="brow"
            and side in ["L","R"] and mesh.get_blend_shape_count()==3
            and mesh.mesh.get_blend_shape_name(0)=="Kaş kaldır"
            and mesh.mesh.get_blend_shape_name(1)=="Kaş çatma" and mesh.mesh.get_blend_shape_name(2)=="Kaş kavisleme"):
            brow_bindings[side]=mesh
        if (extras.get("aura_lid_expression")=="goz-acikligi-1" and side in ["L","R"]
            and mesh.get_blend_shape_count()==3 and mesh.mesh.get_blend_shape_name(0)=="Göz kapama"
            and mesh.mesh.get_blend_shape_name(1)=="Göz kısma" and mesh.mesh.get_blend_shape_name(2)=="Gözü geniş açma"):
            if not lid_bindings.has(side):
                lid_bindings[side]=[]
            lid_bindings[side].append(mesh)
        for channel in CHANNELS:
            if channel[3]!="" and channel[3]!=side:
                continue
            for index in mesh.get_blend_shape_count():
                if mesh.mesh.get_blend_shape_name(index)==channel[2]:
                    bindings[channel[0]].append([mesh,index,mesh.get_blend_shape_value(index)])
    var full := is_instance_valid(face)
    for id in bindings:
        full=full and not bindings[id].is_empty()
    if not full:
        bindings.clear()
        craft_mesh=null
        face=null
        caption.text="Bu karakterde dört ayrı mimik denetimi yok."
        return
    craft_row.visible=is_instance_valid(craft_mesh)
    gaze_row.visible = gaze_bindings.size() == 8
    if not gaze_row.visible:
        gaze_bindings.clear()
    brow_row.visible = brow_bindings.size()==2
    if not brow_row.visible:
        brow_bindings.clear()
    update_brow_review()
    lid_row.visible=lid_bindings.get("L",[]).size()==4 and lid_bindings.get("R",[]).size()==4
    if not lid_row.visible:
        lid_bindings.clear()
    trigger.disabled=false
    review_actor=candidate
    _blink_seal=has_fitted_lids()
    _curved_gaze=has_curved_gaze()
    refresh_blink_controls()
    refresh_gaze_comparison()
    caption.text="Geçici önizleme; karakter dosyaları değişmez."

func release() -> void:
    stop_blink_preview(true,false)
    restore_gaze_comparison()
    _curved_gaze=false
    refresh_gaze_comparison()
    _blink_seal=false
    refresh_blink_controls()
    if close_up:
        toggle_close_up(false)
    studio.close_study()
    review_actor=null
    reset_face_craft()
    craft_mesh=null
    craft_row.visible=false
    gaze_bindings.clear()
    gaze_row.visible=false
    brow_bindings.clear()
    brow_row.visible=false
    lid_bindings.clear()
    lid_row.visible=false
    bindings.clear()
    face=null
    trigger.disabled=true
    caption.text="Mimikleri incelemek için bir karakter seç."

func toggle_close_up(enabled: bool) -> void:
    if (enabled and trigger.disabled) or enabled==close_up:
        return
    if not enabled:
        stop_blink_preview(true,false)
        restore_gaze_comparison()
    close_up=enabled
    trigger.text="Portreden çık" if close_up else "Portreye yaklaş"
    detail.visible=close_up
    if close_up:
        studio.open_study(review_actor,face,_curved_gaze)
    else:
        studio.close_study()
        set_mix({})
    update_brow_review()
    refresh_blink_controls()
    refresh_gaze_comparison()
    close_up_changed.emit(close_up)

func apply(value: float, id: String) -> void:
    if not bindings.has(id) or not is_finite(value):
        return
    var safe := clampf(value,0.,1.) if close_up else 0.
    if id=="brows" and not brow_bindings.is_empty():
        for side in brow_bindings:
            apply_brow(brow_sliders[side].value,side)
        update_brow_review()
        return
    for record in bindings[id]:
        if is_instance_valid(record[0]):
            record[0].set_blend_shape_value(record[1],lerpf(record[2],1.,safe))
    if id=="left_eye" or id=="right_eye":
        var side := "L" if id=="left_eye" else "R"
        apply_lid(lid_sliders[side].value,side)

func has_curved_gaze() -> bool:
    if not is_instance_valid(review_actor) or not is_instance_valid(craft_mesh) or gaze_bindings.size()!=8:
        return false
    var scope:Dictionary={}
    for mesh in gaze_bindings:
        if not is_instance_valid(mesh) or not review_actor.is_ancestor_of(mesh) or mesh.skin==null:
            return false
        var info:Dictionary=mesh.get_meta("extras",{})
        var side:=str(info.get("aura_face_side",""))
        var part:=str(info.get("aura_portrait_part",""))
        var key:=side+"-"+part
        if side not in ["L","R"] or part not in GAZE_PARTS or info.get("aura_gaze_curvature")!=GAZE_STAMP or scope.has(key):
            return false
        scope[key]=true
    return scope.size()==8

func refresh_gaze_comparison() -> void:
    var scope:=close_up and _curved_gaze and is_instance_valid(review_actor)
    var comparing:=not _gaze_comparison.is_empty()
    gaze_compare.visible=scope
    gaze_hint.visible=scope
    gaze_compare.disabled=not scope or (not comparing and absf(gaze_slider.value)<.001)
    gaze_compare.set_pressed_no_signal(comparing)
    gaze_compare.text="Önceki bakışa dön" if comparing else "Merkezle karşılaştır"
    gaze_hint.text=("Geçici merkez bakışı. Önceki yön ve şiddet korunuyor." if comparing
        else "Göz akına oturan yatay bakış. Göz kırpma ve açıklık bağımsızdır.")

func show_neutral_gaze(enabled:bool) -> void:
    if not enabled:
        restore_gaze_comparison()
        return
    if not _gaze_comparison.is_empty() or not has_curved_gaze() or not close_up or gaze_compare.disabled:
        refresh_gaze_comparison()
        return
    var stored:Array[Array]=[]
    for mesh in gaze_bindings:
        var a:=mesh.get_blend_shape_value(1)
        var b:=mesh.get_blend_shape_value(2)
        if not is_finite(a) or not is_finite(b):
            refresh_gaze_comparison()
            return
        stored.append([weakref(mesh),a,b])
    _gaze_comparison={"actor":weakref(review_actor),"bakis":stored,"slider":gaze_slider.value,
        "editable":gaze_slider.editable}
    gaze_slider.editable=false
    for mesh in gaze_bindings:
        mesh.set_blend_shape_value(1,0.)
        mesh.set_blend_shape_value(2,0.)
    refresh_gaze_comparison()

func restore_gaze_comparison() -> void:
    if _gaze_comparison.is_empty():return
    var saved:=_gaze_comparison
    _gaze_comparison={}
    gaze_slider.editable=saved["editable"]
    if is_instance_valid(review_actor) and review_actor==saved["actor"].get_ref():
        gaze_slider.set_value_no_signal(saved["slider"])
        for entry:Array in saved["bakis"]:
            var mesh:=entry[0].get_ref() as MeshInstance3D
            if is_instance_valid(mesh) and review_actor.is_ancestor_of(mesh):
                mesh.set_blend_shape_value(1,entry[1])
                mesh.set_blend_shape_value(2,entry[2])
    refresh_gaze_comparison()

func apply_gaze(value: float) -> void:
    if not is_finite(value) or not _gaze_comparison.is_empty():
        return
    var safe := clampf(value,-1.,1.) if close_up else 0.
    for mesh in gaze_bindings:
        if is_instance_valid(mesh):
            mesh.set_blend_shape_value(1,maxf(0.,safe))
            mesh.set_blend_shape_value(2,maxf(0.,-safe))
    refresh_gaze_comparison()

func apply_brow(value: float, side: String) -> void:
    if not brow_bindings.has(side) or not is_finite(value):
        return
    var brow := brow_bindings[side] as MeshInstance3D
    if not is_instance_valid(brow):
        return
    var editing := close_up and not brow_compare.button_pressed
    var safe := clampf(value,-1.,1.) if editing else 0.
    var base := float(sliders["brows"].value) if editing else 0.
    # A full authored expression takes priority over global lift. Avoid
    # adding two max-strength targets and pushing the knit through the face.
    brow.set_blend_shape_value(0,base*(1.-absf(safe)))
    brow.set_blend_shape_value(1,maxf(0.,-safe))
    brow.set_blend_shape_value(2,maxf(0.,safe))
    update_brow_review()

func describe_brow(value:float)->String:
    if is_zero_approx(value):
        return "Nötr"
    return ("Çatma" if value<0. else "Kavis")+" %"+str(roundi(absf(value)*100.))

func update_brow_review()->void:
    # _ready builds these controls before any actor can be bound.
    var available:=close_up and brow_bindings.size()==2
    var comparing:=available and brow_compare.button_pressed
    var left:float=brow_sliders["L"].value
    var right:float=brow_sliders["R"].value
    var global_lift:float=sliders["brows"].value
    var posed:=not (is_zero_approx(left) and is_zero_approx(right) and is_zero_approx(global_lift))
    var match_index:=0
    for i in range(1,BROW_POSES.size()):
        if is_equal_approx(left,BROW_POSES[i][1]) and is_equal_approx(right,BROW_POSES[i][2]):
            match_index=i
            break
    brow_preset.select(match_index)
    brow_preset.disabled=not available or comparing
    brow_compare.disabled=not available or not (posed or comparing)
    brow_compare.text="Mimiğe geri dön" if comparing else "Nötrle karşılaştır"
    brow_reset.disabled=not available or not (posed or comparing)
    for side in ["L","R"]:
        brow_sliders[side].editable=available and not comparing
        brow_readouts[side].text=describe_brow(0. if comparing else brow_sliders[side].value)
    sliders["brows"].editable=not comparing
    brow_note.text=("Geçici nötr görünüm. Önceki kaş değerleri korunuyor." if comparing
        else "Sol ve sağ karaktere göredir. Bakış ve göz kapama bağımsızdır.")

func compare_brows(enabled:bool)->void:
    if not close_up or brow_bindings.size()!=2:
        brow_compare.set_pressed_no_signal(false)
        update_brow_review()
        return
    brow_compare.set_pressed_no_signal(enabled)
    apply_brow(brow_sliders["L"].value,"L")
    apply_brow(brow_sliders["R"].value,"R")
    update_brow_review()

func select_brow_preset(index:int)->void:
    if not close_up or brow_bindings.size()!=2 or brow_compare.button_pressed or index<=0 or index>=BROW_POSES.size():
        update_brow_review()
        return
    brow_sliders["L"].set_value_no_signal(BROW_POSES[index][1])
    brow_sliders["R"].set_value_no_signal(BROW_POSES[index][2])
    apply_brow(brow_sliders["L"].value,"L")
    apply_brow(brow_sliders["R"].value,"R")
    update_brow_review()

func reset_brows()->void:
    brow_compare.set_pressed_no_signal(false)
    sliders["brows"].set_value_no_signal(0.)
    for side in brow_sliders:
        brow_sliders[side].set_value_no_signal(0.)
        apply_brow(0.,side)
    apply(0.,"brows")
    update_brow_review()

func apply_lid(value: float, side: String) -> void:
    if not lid_bindings.has(side) or not is_finite(value):
        return
    var safe := clampf(value,-1.,1.) if close_up else 0.
    var blink := float(sliders["left_eye" if side=="L" else "right_eye"].value)
    # A closed eyelid masks expression; restoration is local to this side.
    var available := 1.-blink
    for mesh in lid_bindings[side]:
        if is_instance_valid(mesh):
            mesh.set_blend_shape_value(1,maxf(0.,-safe)*available)
            mesh.set_blend_shape_value(2,maxf(0.,safe)*available)

func apply_face_craft(value: float,index: int) -> void:
    if is_instance_valid(craft_mesh) and is_finite(value) and index>=0 and index<FACE_CRAFT.size():
        craft_mesh.set_blend_shape_value(index+1,clampf(value,0.,1.))

func reset_face_craft() -> void:
    for index in craft_sliders.size():
        craft_sliders[index].set_value_no_signal(0.)
        apply_face_craft(0.,index)

func set_mix(channels: Dictionary) -> void:
    stop_blink_preview(true,false)
    restore_gaze_comparison()
    studio.restore_mouth_pose()
    reset_face_craft()
    for side in lid_sliders:
        lid_sliders[side].set_value_no_signal(0.)
        apply_lid(0.,side)
    brow_compare.set_pressed_no_signal(false)
    for side in brow_sliders:
        brow_sliders[side].set_value_no_signal(0.)
        apply_brow(0.,side)
    gaze_slider.set_value_no_signal(0.)
    apply_gaze(0.)
    for id in sliders:
        var value:float=float(channels.get(id,0.))
        sliders[id].set_value_no_signal(value)
        apply(value,id)
    update_brow_review()

func frame_box() -> AABB:
    return face.global_transform*face.get_aabb() if is_instance_valid(face) else AABB()
