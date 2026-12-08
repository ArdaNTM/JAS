extends Node3D
## User-controlled local game rehearsal; no OS input outside this focused project.

const SPEED:=3.45
const BODY_RADIUS:=.265
const BODY_HEIGHT:=1.68
const FALL:=17.8

var walker := CharacterBody3D.new()
var camera := Camera3D.new()
var index: Dictionary
var status := Label.new()
var mode := Label.new()
var spawn := Vector3.ZERO
var finish := Vector3.ZERO
var yaw := 0.
var arrived := false
var room_id := ""
var player_input := true
var nudge := Vector3.ZERO
var roof_cutaway := false
var gates := {}
var local_switches := {}
var activated_switches := {}
var gate_locks := {}
var signals := {}
var moving_gate: AnimatableBody3D
var swing_time := 0.
var swing_start := 0.
var swing_end := 0.
const SWING_DURATION:=.38
const GATE_REACH:=1.85

func _ready() -> void:
    index=JSON.parse_string(FileAccess.get_file_as_string("res://mekan.json"))
    var level := load("res://duzenlenebilir-mekan.tscn") as PackedScene
    if not level:
        push_error("Onaylı mekân bulunamadı.")
        return
    add_child(level.instantiate())
    for candidate in find_children("*","AnimatableBody3D",true,false):
        var gate:=candidate as AnimatableBody3D
        if gate.has_meta("aura_gate"):
            gates[str(gate.get_meta("aura_gate"))]=gate
    var switches:Dictionary=index.get("kilitler",{})
    for id in switches:
        gate_locks[str(switches[id]["kapi"])]=id
    for child in find_children("*","MeshInstance3D",true,false):
        var mesh:=child as MeshInstance3D
        var info=mesh.get_meta("extras",{})
        if info is Dictionary:
            var id:=str(info.get("aura_level_part",""))
            if info.get("aura_level_kind")=="kilit-panel" and switches.has(id):
                local_switches[id]=mesh
            if info.get("aura_level_kind")=="kilit-sinyal":
                signals[id]=mesh
    setup_input()
    setup_lighting()
    setup_walker()
    interface()
    respawn()

func physical(key: Key) -> InputEventKey:
    var event := InputEventKey.new()
    event.physical_keycode=key
    return event

func add_action(id: String, keys: Array) -> void:
    if InputMap.has_action(id):
        return
    InputMap.add_action(id)
    for code in keys:
        InputMap.action_add_event(id,physical(code))

func setup_input() -> void:
    add_action("aura_walk_ileri",[KEY_W,KEY_UP])
    add_action("aura_walk_geri",[KEY_S,KEY_DOWN])
    add_action("aura_walk_sol",[KEY_A,KEY_LEFT])
    add_action("aura_walk_sag",[KEY_D,KEY_RIGHT])
    add_action("aura_walk_don_sol",[KEY_Q])
    add_action("aura_walk_don_sag",[KEY_E])
    add_action("aura_walk_basa",[KEY_R])
    add_action("aura_walk_tavan",[KEY_T])
    add_action("aura_walk_kapi",[KEY_F])
    add_action("aura_walk_kumanda",[KEY_G])

func setup_lighting() -> void:
    var world := WorldEnvironment.new()
    var env := Environment.new()
    env.background_mode=Environment.BG_COLOR
    env.background_color=Color("#16222b")
    env.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR
    env.ambient_light_color=Color("#cfddea")
    env.ambient_light_energy=.82
    world.environment=env
    add_child(world)
    var sun := DirectionalLight3D.new()
    sun.rotation_degrees=Vector3(-65,-42,0)
    sun.light_color=Color("#fff0d6")
    sun.light_energy=1.28
    sun.shadow_enabled=true
    add_child(sun)

func setup_walker() -> void:
    walker.name="Yürüyüş denetimi"
    walker.floor_snap_length=.17
    walker.safe_margin=.005
    add_child(walker)
    var capsule := CapsuleShape3D.new()
    capsule.radius=BODY_RADIUS
    capsule.height=BODY_HEIGHT
    var hit := CollisionShape3D.new()
    hit.shape=capsule
    walker.add_child(hit)
    walker.add_child(camera)
    camera.position=Vector3(0,.61,0)
    camera.fov=73.
    camera.near=.045
    camera.current=true

func room_point(id: String) -> Vector3:
    for row in index["odalar"]:
        if row["id"]==id:
            var coords: Array=row["konum"]
            return Vector3(coords[0],coords[1],coords[2])
    return Vector3.ZERO

func room_label(id: String) -> String:
    for row in index["odalar"]:
        if row["id"]==id:
            return str(row["etiket"])+" · "+id
    return "Geçit"

func respawn() -> void:
    spawn=room_point(index["baslangic"])
    finish=room_point(index["varis"])
    walker.position=spawn+Vector3.UP*(BODY_HEIGHT/2.+.05)
    walker.velocity=Vector3.ZERO
    var first := room_point(index["ornek_rota"][1])-spawn
    yaw=atan2(-first.x,-first.z)
    camera.rotation.y=yaw
    arrived=false
    room_id=""
    refresh()

func set_roof_cutaway(enabled: bool) -> void:
    roof_cutaway=enabled
    for child in find_children("*","MeshInstance3D",true,false):
        var mesh:=child as MeshInstance3D
        var info=mesh.get_meta("extras",{})
        if info is Dictionary and info.get("aura_level_kind")=="tavan":
            mesh.visible=not enabled

func gate_in_reach() -> AnimatableBody3D:
    var closest:AnimatableBody3D
    var best:=GATE_REACH
    for gate:AnimatableBody3D in gates.values():
        var center:Vector3=gate.get_meta("aura_gate_center")
        var difference:=walker.position-center
        var distance:=Vector2(difference.x,difference.z).length()
        if distance<best and absf(difference.y-BODY_HEIGHT/2.)<.6:
            best=distance
            closest=gate
    return closest

func gate_arc_clear(gate: AnimatableBody3D) -> bool:
    var center:Vector3=gate.get_meta("aura_gate_center")
    var direction:Vector3=gate.get_meta("aura_gate_direction")
    var toward:=Vector2(walker.position.x-center.x,walker.position.z-center.z).dot(Vector2(direction.x,direction.z))
    var sweep:float=gate.get_meta("aura_gate_span")
    var hinge:=Vector2(gate.global_position.x,gate.global_position.z)
    var player:=Vector2(walker.position.x,walker.position.z)
    return toward<-.34 or (toward>.34 and player.distance_to(hinge)>sweep+BODY_RADIUS+.09)

func gate_is_locked(gate: AnimatableBody3D) -> bool:
    var id:=str(gate.get_meta("aura_gate",""))
    var key:=str(gate_locks.get(id,""))
    return key!="" and not activated_switches.has(key)

func switch_in_reach() -> String:
    var id:=""
    var best:=.96
    var specs:Dictionary=index.get("kilitler",{})
    for key in local_switches:
        var plate:MeshInstance3D=local_switches[key]
        var room:=room_point(specs[key]["oda"])
        var inside:=walker.position-room
        if absf(inside.x)>=1.90 or absf(inside.z)>=1.90 or absf(inside.y-BODY_HEIGHT/2.)>.50:
            continue
        var distance:=walker.position.distance_to(plate.global_position)
        if distance<best:
            best=distance
            id=key
    return id

func use_switch() -> void:
    var id:=switch_in_reach()
    if id=="" or activated_switches.has(id):return
    var control:Dictionary=index["kilitler"][id]
    var indicator:MeshInstance3D=signals.get(control["isaret"])
    if not indicator:return
    var original:=indicator.mesh.surface_get_material(0) as StandardMaterial3D
    if not original:return
    var lit:=original.duplicate() as StandardMaterial3D
    lit.albedo_color=Color("#4DD39B")
    lit.emission_enabled=true
    lit.emission=Color("#4DD39B")
    indicator.set_surface_override_material(0,lit)
    activated_switches[id]=true

func begin_gate(gate: AnimatableBody3D) -> void:
    if is_instance_valid(moving_gate) or not is_instance_valid(gate) or gate_is_locked(gate) or not gate_arc_clear(gate):
        return
    moving_gate=gate
    swing_time=0.
    swing_start=gate.rotation_degrees.y
    swing_end=float(gate.get_meta("aura_gate_angle")) if absf(swing_start)<1. else 0.

func animate_gate(delta: float) -> void:
    if not is_instance_valid(moving_gate):return
    swing_time+=delta
    var t:=clampf(swing_time/SWING_DURATION,0.,1.)
    moving_gate.rotation_degrees.y=lerpf(swing_start,swing_end,t*t*(3.-2.*t))
    if t>=1.:moving_gate=null

func interface() -> void:
    var ui := CanvasLayer.new()
    add_child(ui)
    var boundary := MarginContainer.new()
    boundary.set_anchors_preset(Control.PRESET_TOP_WIDE)
    for side in ["top","bottom","left","right"]:
        boundary.add_theme_constant_override("margin_"+side,14)
    ui.add_child(boundary)
    var panel := PanelContainer.new()
    var bg := StyleBoxFlat.new()
    bg.bg_color=Color("#13222be9")
    bg.set_corner_radius_all(10)
    bg.content_margin_left=15
    bg.content_margin_right=15
    bg.content_margin_top=9
    bg.content_margin_bottom=9
    panel.add_theme_stylebox_override("panel",bg)
    boundary.add_child(panel)
    var layout := VBoxContainer.new()
    panel.add_child(layout)
    var title := Label.new()
    title.text="AURA · Öykü mekânında yürü"
    title.add_theme_font_size_override("font_size",22)
    layout.add_child(title)
    layout.add_child(status)
    var instructions := Label.new()
    instructions.text="WASD / oklar: yürü   Q / E: dön   R: başlangıca dön"
    if not index.get("tavanlar",[]).is_empty():
        instructions.text+="   T: tavanı görsel olarak gizle / göster"
    if not gates.is_empty():
        instructions.text+="   F: yakındaki kapıyı aç / kapat"
    if not local_switches.is_empty():
        instructions.text+="   G: yakındaki kilit kumandasını kullan"
    instructions.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    layout.add_child(instructions)
    layout.add_child(mode)

func refresh() -> void:
    if not is_instance_valid(status):
        return
    var found := ""
    for row in index["odalar"]:
        var p := room_point(row["id"])
        var d:=walker.position-p
        if absf(d.x)<1.85 and absf(d.z)<1.85:
            found=row["id"]
            break
    if found!=room_id or status.text.is_empty():
        room_id=found
        status.text="Şu an: "+room_label(room_id)+"    Varış: "+room_label(index["varis"])
    if walker.position.distance_to(finish+Vector3.UP*(BODY_HEIGHT/2.))<.85:
        arrived=true
    mode.text="Varışa ulaştın." if arrived else "Geçitleri kullan; kapalı duvarlar yolu keser."
    if roof_cutaway:
        mode.text+=" Tavan görseli gizli; çarpışma yerinde."
    if is_instance_valid(moving_gate):
        mode.text+=" Kapı hareket ediyor."
    else:
        var nearby:=gate_in_reach()
        if is_instance_valid(nearby):
            if gate_is_locked(nearby):
                mode.text+=" Kapı kilitli. İlgili duvar kumandasını bul."
            else:
                mode.text+=" F: kapıyı aç / kapat." if gate_arc_clear(nearby) else " Kapı kanadı için biraz geri çekil."
    var nearby_switch:=switch_in_reach()
    if nearby_switch!="":
        mode.text+=" Kumanda etkin." if activated_switches.has(nearby_switch) else " G: kilit kumandasını kullan."
    if not local_switches.is_empty():
        mode.text+=" Kumandalar: "+str(activated_switches.size())+"/"+str(local_switches.size())+"."

func _physics_process(delta:float) -> void:
    if index.is_empty() or not is_instance_valid(walker) or not walker.is_inside_tree():
        return
    var heading:=nudge.limit_length()
    if player_input:
        if Input.is_action_just_pressed("aura_walk_tavan") and not index.get("tavanlar",[]).is_empty():
            set_roof_cutaway(not roof_cutaway)
        if Input.is_action_just_pressed("aura_walk_kumanda"):
            use_switch()
        if Input.is_action_just_pressed("aura_walk_kapi"):
            begin_gate(gate_in_reach())
        if Input.is_action_just_pressed("aura_walk_basa"):
            respawn()
        yaw-=Input.get_axis("aura_walk_don_sol","aura_walk_don_sag")*delta*1.76
        camera.rotation.y=yaw
        var input:=Input.get_vector("aura_walk_sol","aura_walk_sag","aura_walk_ileri","aura_walk_geri")
        heading=Vector3(input.x,0,input.y).rotated(Vector3.UP,yaw)
    if is_instance_valid(moving_gate):
        heading=Vector3.ZERO
    animate_gate(delta)
    walker.velocity.x=heading.x*SPEED
    walker.velocity.z=heading.z*SPEED
    walker.velocity.y-=FALL*delta
    walker.move_and_slide()
    refresh()
