extends Node3D
## Local viewer for the editable exported Godot scenes; no device or network work.

const PortraitReview = preload("res://portrait_review.gd")
const Staging = preload("res://staging.gd")
const Lights = preload("res://practical_lights.gd")
const Bench = preload("res://workbench.gd")
const Rack = preload("res://wall_rack.gd")
const Quest = preload("res://quest_route.gd")
const Gates = preload("res://quest_passages.gd")
const QuestReview = preload("res://quest_route_review.gd")
var quest := QuestReview.new()
var portrait := PortraitReview.new()

var room_anchor := Node3D.new()
var camera := Camera3D.new()
# Rendering only: the close-up camera borrows a private environment and a
# softer reviewer key, then restores this original viewer state exactly.
var world_lighting:Environment
var viewer_key:DirectionalLight3D
var portrait_render_scope:Dictionary={}
var portrait_detail_frame:=""
var staging_button: Button
var light_button: Button
var bench_row := HBoxContainer.new()
var rack_row := HBoxContainer.new()
var rack_mount: Dictionary={}
var rack_sliders: Dictionary={}
var bench_mount: Dictionary={}
var bench_sliders: Dictionary={}
var room_lamps: Dictionary={}
var room_diffusers: Dictionary={}
var montage_button: Button
var montage_active := false
var montage_switch := false
var current_location := -1
var staged_view: Dictionary={}
var cut_row := HBoxContainer.new()
var cut_play := Button.new()
var cut_slider := HSlider.new()
var cut_label := Label.new()
var cut_running := false
var cut_clock := 0.
var current_cut := ""
var focus := Vector3.ZERO
var radius := 8.0
var yaw := -0.5
var portrait_rise := .11
var active_room: Node3D
var status := Label.new()
var picker := OptionButton.new()
var cast_picker := OptionButton.new()
var project_cast_picker: OptionButton
var timeline := HSlider.new()
var time_label := Label.new()
var playback_button := Button.new()
var grip_button: Button
var dialogue_button: Button
var cast_nodes: Dictionary = {}
var focused_character := ""
var current_clip := ""
var active_players: Array[AnimationPlayer] = []
var paused := false
var data: Dictionary

func _ready() -> void:
    data = JSON.parse_string(FileAccess.get_file_as_string("res://aura-story.json"))
    add_child(room_anchor)
    add_child(camera)
    camera.fov = 43.0
    camera.current = true
    get_viewport().size_changed.connect(refit_portrait_detail_for_viewport)
    var ambient := WorldEnvironment.new()
    var ambient_light := Environment.new()
    ambient_light.background_mode = Environment.BG_COLOR
    ambient_light.background_color = Color("#171f2a")
    ambient_light.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    ambient_light.ambient_light_color = Color("#c4d6ff")
    ambient_light.ambient_light_energy = 0.62
    world_lighting=ambient_light
    ambient.environment = world_lighting
    add_child(ambient)
    viewer_key=DirectionalLight3D.new()
    viewer_key.rotation_degrees = Vector3(-47, -38, 0)
    viewer_key.light_color = Color("#fff1da")
    viewer_key.light_energy = 1.15
    viewer_key.shadow_enabled = true
    add_child(viewer_key)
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
    staging_button = make_button(navigation,"Mizanseni göster",show_staged_view)
    staging_button.visible=false
    light_button=make_button(navigation,"Lambaları kapat",toggle_practical_lights)
    light_button.visible=false
    montage_button=make_button(navigation,"Öykü kurgusunu göster",show_montage)
    montage_button.visible=data.has("montage")
    if data.has("reviewed_project"):
        add_project_cast(layout)
    layout.add_child(cut_row)
    cut_row.visible=false
    cut_play.text="Kesmeleri oynat"
    cut_play.pressed.connect(toggle_cuts)
    cut_row.add_child(cut_play)
    cut_slider.min_value=1.
    cut_slider.step=1.
    cut_slider.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    cut_slider.tooltip_text="Mizansen kesmeleri · ok tuşlarıyla kare seç"
    cut_slider.value_changed.connect(scrub_cuts)
    cut_row.add_child(cut_slider)
    cut_row.add_child(cut_label)
    layout.add_child(bench_row)
    bench_row.visible=false
    make_button(bench_row,"Tezgâhı incele",frame_bench)
    for slot in [1,2,3]:
        var label:=Label.new()
        label.text="Çekmece %d" % slot
        bench_row.add_child(label)
        var slider:=HSlider.new()
        slider.min_value=0.
        slider.max_value=1.
        slider.step=.01
        slider.custom_minimum_size.x=29.
        slider.size_flags_horizontal=Control.SIZE_EXPAND_FILL
        slider.tooltip_text="Çekmece %d · aç/kapat" % slot
        slider.value_changed.connect(move_drawer.bind(slot))
        bench_row.add_child(slider)
        bench_sliders[slot]=[label,slider]
    make_button(bench_row,"Kapat",close_drawers)
    layout.add_child(rack_row)
    rack_row.visible=false
    make_button(rack_row,"Duvar rafını incele",frame_rack)
    for slot in [1,2,3]:
        var label:=Label.new()
        label.text="Raf kutusu %d" % slot
        rack_row.add_child(label)
        var slider:=HSlider.new()
        slider.min_value=0.
        slider.max_value=1.
        slider.step=.01
        slider.custom_minimum_size.x=29.
        slider.size_flags_horizontal=Control.SIZE_EXPAND_FILL
        slider.tooltip_text="Raf kutusu %d · çıkar/yerleştir" % slot
        slider.value_changed.connect(move_rack_bin.bind(slot))
        rack_row.add_child(slider)
        rack_sliders[slot]=[label,slider]
    make_button(rack_row,"Kutuları yerleştir",reset_rack_bins)
    var acting := HBoxContainer.new()
    layout.add_child(acting)
    cast_picker.tooltip_text = "İncelenecek öykü karakteri"
    cast_picker.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    cast_picker.item_selected.connect(select_cast)
    acting.add_child(cast_picker)
    make_button(acting, "Adım", func(): play_clip("Adım"))
    make_button(acting, "Selamlama", func(): play_clip("Selamlama"))
    make_button(acting, "Bekleme", func(): play_clip("Bekleme"))
    grip_button = make_button(acting, "Kavrama", func(): play_clip("Kavrama"))
    dialogue_button=make_button(acting,"Diyalog",func():
        portrait.set_mix({})
        portrait.toggle_close_up(true)
        play_clip("Diyalog"))
    dialogue_button.visible=false
    playback_button.text = "Duraklat"
    playback_button.custom_minimum_size = Vector2(102, 40)
    playback_button.pressed.connect(toggle_playback)
    playback_button.disabled = true
    acting.add_child(playback_button)
    var transport := HBoxContainer.new()
    layout.add_child(transport)
    timeline.min_value = 0.0
    timeline.max_value = 1.0
    timeline.step = 0.01
    timeline.editable = false
    timeline.tooltip_text = "Klipteki konum · ok tuşlarıyla kare seç"
    timeline.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    timeline.value_changed.connect(scrub)
    transport.add_child(timeline)
    time_label.text = "Klip seçilmedi"
    time_label.custom_minimum_size.x = 112.0
    transport.add_child(time_label)
    layout.add_child(status)
    layout.add_child(portrait)
    layout.add_child(quest)
    quest.configure(self,data.get("quest_route",{}))
    portrait.close_up_changed.connect(frame_portrait)
    portrait.studio_frame_requested.connect(studio_portrait_frame)

func make_button(row: HBoxContainer, text: String, on_press: Callable) -> Button:
    var button := Button.new()
    button.text = text
    button.custom_minimum_size = Vector2(0, 40)
    button.pressed.connect(on_press)
    row.add_child(button)
    return button

func walk(start: Node) -> Array[Node]:
    var items: Array[Node] = [start]
    var index := 0
    while index < items.size():
        items.append_array(items[index].get_children())
        index += 1
    return items

func add_project_cast(layout: VBoxContainer) -> void:
    var row := HBoxContainer.new()
    var label := Label.new()
    label.text = "Proje kadrosu"
    label.tooltip_text = "Diğer paketlerdeki karakterleri de doğrudan aç."
    row.add_child(label)
    project_cast_picker = OptionButton.new()
    project_cast_picker.tooltip_text = "İncelenen proje genelinde bir karakter seç"
    project_cast_picker.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    project_cast_picker.fit_to_longest_item = false
    project_cast_picker.add_item("Karakter seç")
    for item in data["characters"]:
        project_cast_picker.add_item(item["name"])
        project_cast_picker.set_item_metadata(project_cast_picker.item_count-1,item["id"])
    project_cast_picker.item_selected.connect(show_project_actor)
    row.add_child(project_cast_picker)
    layout.add_child(row)

func show_project_actor(index: int) -> void:
    if project_cast_picker == null or index < 1 or index >= project_cast_picker.item_count:
        return
    var actor: String = str(project_cast_picker.get_item_metadata(index))
    for room_index in int(data["locations"].size()):
        var room: Dictionary = data["locations"][room_index]
        if actor in room["cast"]:
            if current_location != room_index or not is_instance_valid(active_room):
                show_location(room_index)
            if current_location != room_index or not cast_nodes.has(actor):
                status.text = "Seçilen karakterin mekânı açılamadı."
                return
            picker.select(room_index)
            for item in range(1,cast_picker.item_count):
                if str(cast_picker.get_item_metadata(item)) == actor:
                    cast_picker.select(item)
                    select_cast(item)
                    return
            return
    status.text = "Seçilen karakterin proje kaydı bulunamadı."

func show_location(index: int):
    if quest.is_active() and not quest.entering:quest.cancel()
    var info: Dictionary = data["locations"][index]
    var packed := load("res://mekanlar/" + info.get("scene_id",info["id"]) + ".tscn") as PackedScene
    if packed == null:
        status.text = "Mekân açılamadı."
        return
    reset_transport()
    portrait.release()
    if active_room != null:
        active_room.free()
    active_room = packed.instantiate() as Node3D
    current_location=index
    room_anchor.add_child(active_room)
    rack_mount=Rack.inspect(active_room,info)
    rack_row.visible=rack_mount.has("rack")
    var rack_moves:Dictionary=rack_mount.get("moves",{})
    for k in rack_sliders:
        rack_sliders[k][0].visible=rack_moves.has(k)
        rack_sliders[k][1].visible=rack_moves.has(k)
        rack_sliders[k][1].set_value_no_signal(0.)
    bench_mount=Bench.inspect(active_room,info)
    bench_row.visible=bench_mount.has("bench")
    var known_drawers:Dictionary=bench_mount.get("drawers",{})
    for k in bench_sliders:
        bench_sliders[k][0].visible=known_drawers.has(k)
        bench_sliders[k][1].visible=known_drawers.has(k)
        bench_sliders[k][1].set_value_no_signal(0.)
    var approved_lights:=Lights.inspect(active_room,info,true)
    room_lamps=approved_lights.get("lamps",{})
    room_diffusers=approved_lights.get("diffusers",{})
    light_button.visible=not room_lamps.is_empty()
    light_button.text="Lambaları kapat"
    staged_view=Staging.inspect(active_room,info)
    var cut_sequence: Array=staged_view.get("shots",[])
    staging_button.visible=not cut_sequence.is_empty() and Staging.packed_camera(cut_sequence[0])!=null
    cast_nodes.clear()
    cast_picker.clear()
    cast_picker.add_item("Mekânın tamamı")
    cast_picker.set_item_metadata(0, "")
    var names: Dictionary = {}
    for char_row in data["characters"]:
        names[char_row["id"]] = char_row["name"]
    for node in walk(active_room):
        if node is Node3D and node.has_meta("aura_spawned_character"):
            cast_nodes[node.get_meta("aura_spawned_character")] = node
    for character_id in info["cast"]:
        if cast_nodes.has(character_id):
            cast_picker.add_item(names[character_id])
            cast_picker.set_item_metadata(cast_picker.item_count - 1, character_id)
    cast_picker.select(0)
    select_cast(0)

func toggle_practical_lights() -> void:
    if room_lamps.is_empty():return
    var first: OmniLight3D=room_lamps.values()[0]
    var enabled:=not first.visible
    for id in room_lamps:
        var bulb: OmniLight3D=room_lamps[id]
        bulb.visible=enabled
        var diffuser: MeshInstance3D=room_diffusers[id]
        if enabled:
            diffuser.set_surface_override_material(0,null)
        else:
            # Preview only: do not mutate the mesh's shared authored material.
            var shaded:=diffuser.mesh.surface_get_material(0).duplicate() as BaseMaterial3D
            shaded.emission_enabled=false
            diffuser.set_surface_override_material(0,shaded)
    light_button.text="Lambaları kapat" if enabled else "Lambaları aç"

func move_drawer(value: float, slot: int) -> void:
    var known:Dictionary=bench_mount.get("drawers",{})
    if bench_row.visible and known.has(slot):
        Bench.move(known[slot],value)

func close_drawers() -> void:
    for slot in bench_sliders:
        bench_sliders[slot][1].set_value_no_signal(0.)
        move_drawer(0.,slot)

func frame_bench() -> void:
    if not bench_mount.has("bench"):return
    if portrait.close_up:portrait.toggle_close_up(false)
    close_cuts()
    var stand:Node3D=bench_mount["bench"]
    focus=stand.global_position+Vector3(0.,.49,.03)
    radius=2.1
    yaw=.30
    aim_camera()

func move_rack_bin(value: float, slot: int) -> void:
    var moves:Dictionary=rack_mount.get("moves",{})
    if rack_row.visible and moves.has(slot):
        Rack.move(moves[slot],value)

func reset_rack_bins() -> void:
    for slot in rack_sliders:
        rack_sliders[slot][1].set_value_no_signal(0.)
        move_rack_bin(0.,slot)

func frame_rack() -> void:
    if not rack_mount.has("rack"):return
    if portrait.close_up:portrait.toggle_close_up(false)
    close_cuts()
    var stand:Node3D=rack_mount["rack"]
    focus=stand.global_position+Vector3(0.,.40,.11)
    radius=2.3
    yaw=-.28
    aim_camera()

func bounds_of(hierarchy: Node3D) -> AABB:
    var valid := false
    var envelope := AABB()
    for node in walk(hierarchy):
        if node is MeshInstance3D and node.mesh != null:
            var bounds: AABB = node.global_transform * node.get_aabb()
            envelope = envelope.merge(bounds) if valid else bounds
            valid = true
    return envelope

func select_cast(index: int):
    if active_room == null or index < 0 or index >= cast_picker.item_count:
        return
    reset_transport()
    portrait.release()
    focused_character = str(cast_picker.get_item_metadata(index))
    var target: Node3D = cast_nodes.get(focused_character, active_room)
    var envelope := bounds_of(target)
    focus = envelope.get_center() if envelope.has_volume() else target.global_position
    var all := focused_character.is_empty()
    radius = maxf(4.0 if all else 1.8, envelope.size.length() * (1.02 if all else 1.27))
    yaw = -0.48
    aim_camera()
    grip_button.visible = false
    dialogue_button.visible = false
    for node in walk(target):
        if node is AnimationPlayer and node.has_animation("Kavrama"):
            grip_button.visible = true
        if not all and node is AnimationPlayer and node.has_animation("Diyalog"):
            dialogue_button.visible=true
    if not all:
        portrait.bind_actor(target)
    if all:
        status.text = "%s · %d karakter" % [picker.get_item_text(picker.selected), cast_nodes.size()]
    else:
        status.text = "%s · Karakteri düzenlemek için kendi Godot sahnesini aç." % cast_picker.get_item_text(index)
        for record:Dictionary in data["characters"]:
            if record.get("id")==focused_character and record.get("hair_attachment",{}).get("durum")=="kaynak-korundu":
                status.text += " Saç biçimi korundu; yeni yerleşim geometri sınırını aştı."
                break

func restore_portrait_render_scope() -> void:
    if portrait_render_scope.is_empty():return
    camera.cull_mask=portrait_render_scope["katman"]
    camera.environment=portrait_render_scope["ortam"]
    viewer_key.light_energy=portrait_render_scope["guc"]
    viewer_key.light_color=portrait_render_scope["renk"]
    viewer_key.shadow_enabled=portrait_render_scope["golge"]
    viewer_key.layers=portrait_render_scope["kaynak_katman"]
    portrait_render_scope.clear()
    portrait.studio.set_clean_frame(false)

func isolate_portrait_render_scope(actor:Node3D) -> void:
    if not portrait_render_scope.is_empty():return
    var scope_mask:int=portrait.studio.camera_layer(actor)
    if scope_mask==0 or not is_instance_valid(world_lighting) or not is_instance_valid(viewer_key):
        return
    var balanced:=world_lighting.duplicate() as Environment
    if balanced==null:return
    balanced.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR
    balanced.ambient_light_color=Color("#eaf0fb")
    balanced.ambient_light_energy=.41
    portrait_render_scope={"katman":camera.cull_mask,"ortam":camera.environment,
        "guc":viewer_key.light_energy,"renk":viewer_key.light_color,"golge":viewer_key.shadow_enabled,
        "kaynak_katman":viewer_key.layers}
    # Without touching room or character resources, ignore occluding room
    # meshes and the selected role's removable costume/props in this view.
    # The same skinned (noncopied) portrait meshes retain their active pose.
    camera.cull_mask=scope_mask
    camera.environment=balanced
    viewer_key.layers=viewer_key.layers | scope_mask
    viewer_key.light_energy=.46
    viewer_key.light_color=Color("#fff3e7")
    viewer_key.shadow_enabled=false
    portrait.studio.set_clean_frame(true)

func portrait_eye_bounds(actor:Node3D) -> AABB:
    var eyes:Dictionary={}
    var envelope:=AABB()
    for item in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=item as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        var side:=str(info.get("aura_face_side",""))
        if info.get("aura_portrait_part")!="eye" or side not in ["L","R"] or eyes.has(side):
            continue
        var area:=mesh.global_transform*mesh.get_aabb()
        if not area.has_volume() or not area.get_center().is_finite() or not area.size.is_finite():
            continue
        envelope=envelope.merge(area) if not eyes.is_empty() else area
        eyes[side]=true
    return envelope if eyes.size()==2 else AABB()

func fit_portrait_detail_lens(bounds:AABB) -> void:
    if not bounds.has_volume():return
    # Fit the actual projected portrait detail plus its anatomy margin.
    # Narrow screens need extra setback instead of cutting far corners.
    var stage:=get_viewport().get_visible_rect().size
    if stage.x<=0. or stage.y<=0.:return
    var aspect:=stage.x/stage.y
    var extra:=Vector3(.013,.014,.006)
    var padded:=AABB(bounds.position-extra,bounds.size+2.*extra)
    var inverse:=camera.global_transform.affine_inverse()
    var target_tan:=tan(deg_to_rad(59.)*.5)
    var samples:Array[Vector2]=[]
    var setback:=0.
    for i in 8:
        var p:=inverse*padded.get_endpoint(i)
        var depth:float=-p.z
        if not p.is_finite() or depth<=camera.near:return
        var span:=maxf(absf(p.y),absf(p.x)/aspect)
        if camera.keep_aspect!=Camera3D.KEEP_HEIGHT:
            span=maxf(absf(p.x),absf(p.y)*aspect)
        var margin:=span*1.22
        setback=maxf(setback,margin/target_tan-depth)
        samples.append(Vector2(margin,depth))
    setback=clampf(setback,0.,.44)
    if setback>0.:
        camera.global_position+=camera.global_basis.z*setback
    var tangent:=0.
    for p in samples:tangent=maxf(tangent,p.x/(p.y+setback))
    camera.fov=clampf(rad_to_deg(2.*atan(tangent)),22.,65.)

func refit_portrait_detail_for_viewport() -> void:
    if portrait_detail_frame.is_empty() or not portrait.close_up:return
    var actor:=cast_nodes.get(focused_character) as Node3D
    if not is_instance_valid(actor):return
    var envelope:=portrait_eye_bounds(actor) if portrait_detail_frame=="goz" else portrait.studio.mouth_bounds(actor)
    if portrait_detail_frame=="boyun":envelope=portrait.studio.neck_bounds(actor)
    if portrait_detail_frame in ["kapak-sol","kapak-sag"]:
        envelope=portrait.studio.lid_bounds(actor,portrait_detail_frame)
    if not envelope.has_volume():return
    aim_camera()
    fit_portrait_detail_lens(envelope)

func frame_portrait(enabled: bool) -> void:
    portrait_rise=.11
    portrait_detail_frame=""
    if not enabled:restore_portrait_render_scope()
    if active_room==null:
        return
    var actor: Node3D=cast_nodes.get(focused_character,active_room)
    if enabled:
        var frame: AABB=portrait.frame_box()
        if not frame.has_volume():
            return
        focus=frame.get_center()+Vector3(0,frame.size.y*.04,0)
        radius=clampf(frame.size.length()*1.60,.31,.68)
        var forward:=actor.global_basis.z
        yaw=atan2(forward.x,forward.z)-.14
        isolate_portrait_render_scope(actor)
    else:
        var envelope:=bounds_of(actor)
        focus=envelope.get_center() if envelope.has_volume() else actor.global_position
        radius=maxf(1.8,envelope.size.length()*1.27)
        yaw=-.48
    aim_camera()

func studio_portrait_frame(heading: float, incline: float, framing: String) -> void:
    if (active_room==null or not portrait.close_up or focused_character.is_empty()
        or not is_finite(heading) or not is_finite(incline)):
        return
    var pose_actor: Node3D=cast_nodes.get(focused_character)
    if not is_instance_valid(pose_actor):
        return
    var mesh:MeshInstance3D=portrait.studio.framing_mesh(framing)
    if not is_instance_valid(mesh) or not pose_actor.is_ancestor_of(mesh):
        return
    var face_bounds: AABB=mesh.global_transform * mesh.get_aabb()
    if not face_bounds.has_volume() or not face_bounds.get_center().is_finite():
        return
    var forward:=pose_actor.global_basis.z
    if not forward.is_finite() or Vector2(forward.x,forward.z).length() < .0001:
        return
    var head_on:=atan2(forward.x,forward.z)
    yaw=head_on+deg_to_rad(clampf(heading,-80.,80.))
    portrait_rise=tan(deg_to_rad(clampf(incline,-12.,20.)))
    var focal_point:=face_bounds.get_center()
    var ear_close:=framing in ["kulak-sol","kulak-sag"]
    var eye_line:=framing=="goz"
    var mouth:=framing=="agiz"
    var detail_box:=portrait_eye_bounds(pose_actor) if eye_line else AABB()
    if mouth:detail_box=portrait.studio.mouth_bounds(pose_actor)
    var neck:=framing=="boyun"
    if neck:detail_box=portrait.studio.neck_bounds(pose_actor)
    var lid:=framing in ["kapak-sol","kapak-sag"]
    if lid:detail_box=portrait.studio.lid_bounds(pose_actor,framing)
    if (mouth or neck or lid) and not detail_box.has_volume():return
    portrait_detail_frame=framing if detail_box.has_volume() else ""
    focus=focal_point + Vector3(0.,face_bounds.size.y*(0. if ear_close else (.19 if eye_line else .04)),0.)
    if detail_box.has_volume():focus=detail_box.get_center()+Vector3(0.,0. if neck or lid else (.002 if mouth else .006),0.)
    # Mouth and eye use real bounded geometry without modifying head pose.
    radius=.28 if ear_close else clampf(face_bounds.size.length()*(1.12 if eye_line or mouth or neck or lid else 1.62),.26,.68)
    aim_camera()
    if detail_box.has_volume():fit_portrait_detail_lens(detail_box)
    if ear_close:
        # Keep the whole helix/lobe within an independently bounded true crop,
        # without moving the actor, resizing geometry, or widening other modes.
        camera.fov=clampf(rad_to_deg(2.*atan(face_bounds.size.length()*.75/radius)),14.,32.)

func show_staged_view() -> void:
    var sequence: Array=staged_view.get("shots",[])
    if sequence.is_empty() or not Staging.packed_camera(sequence[0]):
        return
    cast_picker.select(0)
    select_cast(0)
    cut_row.visible=sequence.size()>1
    cut_slider.max_value=staged_view["last_frame"]
    cut_slider.set_value_no_signal(1.)
    cut_clock=0.
    use_cut(1)
    status.text="Onaylı mizansen · %d oyuncu" % cast_nodes.size()

func show_montage() -> void:
    if not data.has("montage"):return
    close_cuts()
    var segments: Array=data["montage"]["rooms"]
    if segments.is_empty():return
    montage_active=true
    cut_row.visible=true
    cut_slider.max_value=segments[-1]["last"]
    cut_slider.set_value_no_signal(1.)
    cut_clock=0.
    use_cut(1)

func use_cut(frame: int) -> void:
    var local_frame:=frame
    if montage_active:
        var window: Dictionary={}
        for segment in data["montage"]["rooms"]:
            if frame>=int(segment["first"]) and frame<=int(segment["last"]):
                window=segment
                break
        if window.is_empty():
            close_cuts()
            return
        var room_index:=-1
        for i in data["locations"].size():
            if data["locations"][i]["id"]==window["id"]:
                room_index=i
                break
        if room_index<0:
            close_cuts()
            return
        if room_index!=current_location or not focused_character.is_empty():
            # Loading an approved room resets its actor and portrait state
            # without stopping the project-level clock. Manual navigation
            # still cancels it through aim_camera().
            montage_switch=true
            picker.select(room_index)
            show_location(room_index)
            montage_switch=false
            current_cut=""
        if room_index!=current_location:
            close_cuts()
            return
        local_frame=frame-int(window["first"])+1
    var shot:=Staging.shot_at(staged_view.get("shots",[]),local_frame)
    var authored:=Staging.packed_camera(shot)
    if not is_instance_valid(authored):
        close_cuts()
        return
    if current_cut!=shot["id"]:
        camera.fov=authored.fov
        camera.global_transform=authored.global_transform
        current_cut=shot["id"]
    if montage_active:
        var room_name: String=data["locations"][current_location]["name"]
        cut_label.text="Kare %d / %d · mekân karesi %d" % [frame,int(cut_slider.max_value),local_frame]
        status.text="Öykü kurgusu · "+room_name
    else:
        cut_label.text="Kare %d / %d · kesme %d" % [frame,staged_view["last_frame"],shot["frame"]]

func scrub_cuts(value: float) -> void:
    if not cut_row.visible or not is_finite(value):return
    cut_clock=(value-1.)/24.
    use_cut(int(value))

func toggle_cuts() -> void:
    if not cut_row.visible:return
    if not cut_running and cut_slider.value>=cut_slider.max_value:
        cut_slider.set_value_no_signal(1.)
        scrub_cuts(1.)
    cut_running=not cut_running
    cut_play.text="Kesmeleri duraklat" if cut_running else "Kesmeleri oynat"

func advance_cuts(delta: float) -> void:
    if not cut_running or not cut_row.visible:return
    cut_clock+=maxf(0.,delta)
    var frame:=mini(int(cut_slider.max_value),1+int(floor(cut_clock*24.)))
    cut_slider.set_value_no_signal(frame)
    use_cut(frame)
    if frame>=int(cut_slider.max_value):
        cut_running=false
        cut_play.text="Kesmeleri oynat"

func close_cuts() -> void:
    cut_running=false
    cut_row.visible=false
    montage_active=false
    current_cut=""
    cut_play.text="Kesmeleri oynat"

func aim_camera():
    if quest.is_active() and not quest.entering:quest.cancel()
    if not montage_switch:
        close_cuts()
    camera.fov=43.0
    radius = clampf(radius, .26 if portrait.close_up else 1.4, 125.0)
    var rise:=portrait_rise if portrait.close_up else .54
    var offset := Vector3(sin(yaw) * radius, radius * rise, cos(yaw) * radius)
    camera.look_at_from_position(focus + offset, focus)

func reset_transport():
    portrait.studio.restore_mouth_pose()
    for player in active_players:
        if is_instance_valid(player):
            if current_clip=="Diyalog":player.seek(0.,true)
            player.stop()
    active_players.clear()
    paused = false
    current_clip = ""
    portrait.studio.set_mouth_busy(false)
    timeline.set_value_no_signal(0.0)
    timeline.editable = false
    time_label.text = "Klip seçilmedi"
    playback_button.text = "Duraklat"
    playback_button.disabled = true

func play_clip(clip: String):
    if active_room == null:
        return
    reset_transport()
    var target: Node3D = cast_nodes.get(focused_character, active_room)
    for node in walk(target):
        if node is AnimationPlayer and node.has_animation(clip):
            node.stop()
            node.play(clip)
            active_players.append(node)
    if active_players.is_empty():
        status.text = "Bu seçimde klip yok."
        return
    current_clip = clip
    # A running or paused authored dialogue owns these same six channels.
    # Keep manual preview unavailable until it is no longer selected.
    portrait.studio.set_mouth_busy(clip=="Diyalog")
    timeline.editable = true
    playback_button.disabled = false
    status.text = "%s · %d karakter" % [clip, active_players.size()]
    refresh_time(0.)

func refresh_time(progress: float):
    if active_players.is_empty():
        return
    var duration := active_players[0].get_animation(current_clip).length
    time_label.text = "%.2f / %.2f sn" % [duration * progress, duration]

func scrub(position: float):
    if active_players.is_empty():
        return
    for player in active_players:
        if not player.is_playing():
            player.play(current_clip)
        var duration := player.get_animation(current_clip).length
        player.seek(minf(position * duration, duration - 0.0001), true)
        player.pause()
    paused = true
    playback_button.text = "Sürdür"
    refresh_time(position)

func toggle_playback():
    if active_players.is_empty():
        return
    var resume := paused or not active_players[0].is_playing()
    for player in active_players:
        if resume:
            if timeline.value >= 0.999:
                player.stop()
            player.play(current_clip)
        else:
            player.pause()
    paused = not resume
    playback_button.text = "Sürdür" if paused else "Duraklat"

func _process(_delta: float):
    quest.tick(_delta)
    advance_cuts(_delta)
    if active_players.is_empty() or paused:
        return
    var first := active_players[0]
    var duration := first.get_animation(current_clip).length
    var progress := clampf(first.current_animation_position / duration, 0.0, 1.0) if first.is_playing() else 1.0
    timeline.set_value_no_signal(progress)
    refresh_time(progress)
    if not first.is_playing():
        playback_button.text = "Yeniden oynat"

func open_quest_room(room_id: String) -> Dictionary:
    for index in data["locations"].size():
        var row:Dictionary=data["locations"][index]
        if row["id"]!=room_id:continue
        picker.select(index)
        show_location(index)
        if current_location==index and is_instance_valid(active_room):
            var route=Quest.inspect(active_room,row)
            var passage=Gates.inspect(active_room,row)
            if route.is_empty() or passage.is_empty():return {}
            route["passages"]=passage["ends"]
            return route
    return {}

func frame_quest() -> void:
    close_cuts()
    var selected:=Vector3(0.,.15,1.62)
    camera.fov=52.
    camera.look_at_from_position(Vector3(0.,5.18,5.37),selected)

func _input(event: InputEvent) -> void:
    if event is InputEventKey and quest.route_input(event):
        get_viewport().set_input_as_handled()
