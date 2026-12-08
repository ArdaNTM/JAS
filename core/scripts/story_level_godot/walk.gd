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

func _ready() -> void:
    index=JSON.parse_string(FileAccess.get_file_as_string("res://mekan.json"))
    var level := load("res://duzenlenebilir-mekan.tscn") as PackedScene
    if not level:
        push_error("Onaylı mekân bulunamadı.")
        return
    add_child(level.instantiate())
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

func _physics_process(delta:float) -> void:
    if index.is_empty() or not is_instance_valid(walker) or not walker.is_inside_tree():
        return
    var heading:=nudge.limit_length()
    if player_input:
        if Input.is_action_just_pressed("aura_walk_tavan") and not index.get("tavanlar",[]).is_empty():
            set_roof_cutaway(not roof_cutaway)
        if Input.is_action_just_pressed("aura_walk_basa"):
            respawn()
        yaw-=Input.get_axis("aura_walk_don_sol","aura_walk_don_sag")*delta*1.76
        camera.rotation.y=yaw
        var input:=Input.get_vector("aura_walk_sol","aura_walk_sag","aura_walk_ileri","aura_walk_geri")
        heading=Vector3(input.x,0,input.y).rotated(Vector3.UP,yaw)
    walker.velocity.x=heading.x*SPEED
    walker.velocity.z=heading.z*SPEED
    walker.velocity.y-=FALL*delta
    walker.move_and_slide()
    refresh()
