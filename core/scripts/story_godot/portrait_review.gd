extends VBoxContainer
## Selected actor only. Review values are transient and never write scenes.
signal close_up_changed(enabled: bool)

const CHANNELS := [
    ["smile","Gülümseme","Gülümseme",""],
    ["left_eye","Sol göz kapama","Göz kapama","L"],
    ["right_eye","Sağ göz kapama","Göz kapama","R"],
    ["brows","Kaş kaldır","Kaş kaldır",""],
]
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
    var actions := HBoxContainer.new()
    detail.add_child(actions)
    preset(actions,"Hafif gülümseme",{"smile":.42})
    preset(actions,"Sol göz kırpma",{"left_eye":1.,"brows":.33})
    preset(actions,"Sıfırla",{})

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
        if (extras.get("aura_eye_gaze") == "yatay-bakis-1" and mesh.get_blend_shape_count() == 3
            and mesh.mesh.get_blend_shape_name(1) == "Bakış sol" and mesh.mesh.get_blend_shape_name(2) == "Bakış sağ"):
            gaze_bindings.append(mesh)
        var side := str(extras.get("aura_face_side",""))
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
        face=null
        caption.text="Bu karakterde dört ayrı mimik denetimi yok."
        return
    gaze_row.visible = gaze_bindings.size() == 8
    if not gaze_row.visible:
        gaze_bindings.clear()
    trigger.disabled=false
    caption.text="Geçici önizleme; karakter dosyaları değişmez."

func release() -> void:
    if close_up:
        toggle_close_up(false)
    gaze_bindings.clear()
    gaze_row.visible=false
    bindings.clear()
    face=null
    trigger.disabled=true
    caption.text="Mimikleri incelemek için bir karakter seç."

func toggle_close_up(enabled: bool) -> void:
    if (enabled and trigger.disabled) or enabled==close_up:
        return
    close_up=enabled
    trigger.text="Portreden çık" if close_up else "Portreye yaklaş"
    detail.visible=close_up
    if not close_up:
        set_mix({})
    close_up_changed.emit(close_up)

func apply(value: float, id: String) -> void:
    if not bindings.has(id) or not is_finite(value):
        return
    var safe := clampf(value,0.,1.) if close_up else 0.
    for record in bindings[id]:
        if is_instance_valid(record[0]):
            record[0].set_blend_shape_value(record[1],lerpf(record[2],1.,safe))

func apply_gaze(value: float) -> void:
    if not is_finite(value):
        return
    var safe := clampf(value,-1.,1.) if close_up else 0.
    for mesh in gaze_bindings:
        if is_instance_valid(mesh):
            mesh.set_blend_shape_value(1,maxf(0.,safe))
            mesh.set_blend_shape_value(2,maxf(0.,-safe))

func set_mix(channels: Dictionary) -> void:
    gaze_slider.set_value_no_signal(0.)
    apply_gaze(0.)
    for id in sliders:
        var value:float=float(channels.get(id,0.))
        sliders[id].set_value_no_signal(value)
        apply(value,id)

func frame_box() -> AABB:
    return face.global_transform*face.get_aabb() if is_instance_valid(face) else AABB()
