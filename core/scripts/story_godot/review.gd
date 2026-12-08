extends Node3D
## Local viewer for the editable exported Godot scenes; no device or network work.

var room_anchor := Node3D.new()
var camera := Camera3D.new()
var focus := Vector3.ZERO
var radius := 8.0
var yaw := -0.5
var active_room: Node3D
var status := Label.new()
var picker := OptionButton.new()
var data: Dictionary

func _ready() -> void:
    data = JSON.parse_string(FileAccess.get_file_as_string("res://aura-story.json"))
    add_child(room_anchor)
    add_child(camera)
    camera.fov = 43.0
    camera.current = true
    var ambient := WorldEnvironment.new()
    var ambient_light := Environment.new()
    ambient_light.background_mode = Environment.BG_COLOR
    ambient_light.background_color = Color("#171f2a")
    ambient_light.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    ambient_light.ambient_light_color = Color("#c4d6ff")
    ambient_light.ambient_light_energy = 0.62
    ambient.environment = ambient_light
    add_child(ambient)
    var key := DirectionalLight3D.new()
    key.rotation_degrees = Vector3(-47, -38, 0)
    key.light_color = Color("#fff1da")
    key.light_energy = 1.15
    key.shadow_enabled = true
    add_child(key)
    controls()
    if not data["locations"].is_empty():
        show_location(0)

func controls():
    var ui := CanvasLayer.new()
    add_child(ui)
    var margin := MarginContainer.new()
    margin.set_anchors_preset(Control.PRESET_TOP_WIDE)
    for side in ["top", "bottom", "left", "right"]:
        margin.add_theme_constant_override("margin_" + side, 14)
    ui.add_child(margin)
    var panel := PanelContainer.new()
    var background := StyleBoxFlat.new()
    background.bg_color = Color("#101923e8")
    background.set_corner_radius_all(10)
    background.content_margin_left = 12
    background.content_margin_right = 12
    background.content_margin_top = 8
    background.content_margin_bottom = 8
    panel.add_theme_stylebox_override("panel", background)
    margin.add_child(panel)
    var layout := VBoxContainer.new()
    panel.add_child(layout)
    var title := Label.new()
    title.text = "AURA · " + data["title"]
    title.add_theme_font_size_override("font_size", 22)
    layout.add_child(title)
    var navigation := HBoxContainer.new()
    layout.add_child(navigation)
    for row in data["locations"]:
        picker.add_item(row["name"])
    picker.tooltip_text = "İncelenecek öykü mekânı"
    picker.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    picker.item_selected.connect(show_location)
    navigation.add_child(picker)
    make_button(navigation, "Sola dön", func(): yaw -= 0.3; aim_camera())
    make_button(navigation, "Sağa dön", func(): yaw += 0.3; aim_camera())
    make_button(navigation, "Yaklaş", func(): radius *= 0.82; aim_camera())
    make_button(navigation, "Uzaklaş", func(): radius *= 1.22; aim_camera())
    make_button(navigation, "Adım", func(): play_clip("Adım"))
    make_button(navigation, "Selamlama", func(): play_clip("Selamlama"))
    make_button(navigation, "Bekleme", func(): play_clip("Bekleme"))
    layout.add_child(status)

func make_button(row: HBoxContainer, text: String, on_press: Callable):
    var button := Button.new()
    button.text = text
    button.custom_minimum_size = Vector2(0, 40)
    button.pressed.connect(on_press)
    row.add_child(button)

func walk(start: Node) -> Array[Node]:
    var items: Array[Node] = [start]
    var index := 0
    while index < items.size():
        items.append_array(items[index].get_children())
        index += 1
    return items

func show_location(index: int):
    var info: Dictionary = data["locations"][index]
    var packed := load("res://mekanlar/" + info["id"] + ".tscn") as PackedScene
    if packed == null:
        status.text = "Mekân açılamadı."
        return
    if active_room != null:
        active_room.free()
    active_room = packed.instantiate() as Node3D
    room_anchor.add_child(active_room)
    var valid := false
    var envelope := AABB()
    for node in walk(active_room):
        if node is MeshInstance3D and node.mesh != null:
            var bounds: AABB = node.global_transform * node.get_aabb()
            envelope = envelope.merge(bounds) if valid else bounds
            valid = true
    focus = envelope.get_center() if valid else Vector3.ZERO
    radius = maxf(4.0, envelope.size.length() * 1.02) if valid else 8.0
    yaw = -0.48
    aim_camera()
    status.text = "%s · %d karakter · Düzenlemek için Godot'ta mekân sahnesini aç." % [info["name"], info["cast"].size()]

func aim_camera():
    radius = clampf(radius, 1.4, 125.0)
    var offset := Vector3(sin(yaw) * radius, radius * 0.54, cos(yaw) * radius)
    camera.look_at_from_position(focus + offset, focus)

func play_clip(clip: String):
    if active_room == null:
        return
    var started := 0
    for node in walk(active_room):
        if node is AnimationPlayer and node.has_animation(clip):
            node.stop()
            node.play(clip)
            started += 1
    status.text = "%s · %d karakter" % [clip, started]
