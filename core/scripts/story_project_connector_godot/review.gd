extends Node3D
## Only the two exact approved scene slices and the original source player.
const MOVE={
    KEY_LEFT:Vector2(-1,0),KEY_A:Vector2(-1,0),
    KEY_RIGHT:Vector2(1,0),KEY_D:Vector2(1,0),
    KEY_UP:Vector2(0,-1),KEY_W:Vector2(0,-1),
    KEY_DOWN:Vector2(0,1),KEY_S:Vector2(0,1),
}
const RADIUS:=.30
var data:Dictionary={}
var rooms:Array[PackedScene]=[]
var room:Node3D
var actor:Node3D
var skeleton:Skeleton3D
var player:AnimationPlayer
var gate:Node3D
var camera:=Camera3D.new()
var held:Dictionary={}
var stage:=-1
var expected_sha:=""
var note:=Label.new()
var action:=Button.new()
var start_button:=Button.new()
var controls:=HBoxContainer.new()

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
    start_button.pressed.connect(start)
    stack.add_child(start_button)
    stack.add_child(controls)
    for item in [["Sol",Vector2(-1,0)],["Sağ",Vector2(1,0)],
                 ["İleri",Vector2(0,-1)],["Geri",Vector2(0,1)]]:
        var b:=Button.new()
        b.text=item[0]
        b.pressed.connect(move_once.bind(item[1],.26))
        controls.add_child(b)
    action.pressed.connect(cross)
    controls.add_child(action)
    controls.visible=false
    if not read_approved():
        blocked()
        return
    note.text="Seçilen aynı oyuncuyla iki ayrı mekânı incele. Geçiş yalnız adlandırılmış yerel eşikte açılır."

func blocked() -> void:
    start_button.disabled=true
    held.clear()
    note.text="Onaylı geçit ve yerel sahneler doğrulanamadı."
    controls.visible=false

func read_approved() -> bool:
    var parsed:Variant=JSON.parse_string(FileAccess.get_file_as_string("res://gecit-inceleme.json"))
    var receipt:Variant=JSON.parse_string(FileAccess.get_file_as_string("res://gecit-onayli.json"))
    if not parsed is Dictionary or not receipt is Dictionary or parsed.get("profil")!="ayri-paket-gecidi-1":
        return false
    data=parsed
    expected_sha=parsed.get("baglanti_sha256","")
    if (expected_sha.length()!=64 or FileAccess.get_sha256("res://gecit-onayli.json")!=expected_sha
        or parsed.get("calisma_sha256")!=receipt.get("calisma_sha256") or int(receipt.get("surum",0))!=1):
        return false
    var raw_edges: Array=receipt.get("baglantilar",[])
    var edge:Dictionary=data.get("baglanti",{})
    var approved_actor:Dictionary=receipt.get("oyuncu",{})
    if (raw_edges.size()!=1 or edge.get("kimlik")!=raw_edges[0].get("kimlik") or approved_actor.get("tasima")!=true
        or data.get("oyuncu",{}).get("kimlik")!=approved_actor.get("kimlik")):
        return false
    var files:Dictionary=parsed.get("paket_dosyalar",{})
    if files.is_empty():return false
    var safe:=RegEx.new()
    safe.compile("^(karakterler/[a-z][a-z0-9-]{0,31}|mekanlar/p[0-9]{4}-[a-z][a-z0-9-]{0,31})[.]tscn$")
    for key in files:
        if safe.search(key)==null or FileAccess.get_sha256("res://"+key)!=files[key].get("sha256"):
            return false
    for role in ["cikis","varis"]:
        var row:Dictionary=edge.get(role,{})
        var raw:Dictionary=raw_edges[0].get(role,{})
        var origin:=point(row)
        if (row.get("paket")!=raw.get("paket") or row.get("mekan")!=raw.get("mekan")
            or row.get("ad")!=str(raw.get("ad","")).strip_edges()
            or not is_equal_approx(origin.x,float(raw.get("x_cm",10000))/100.)
            or not is_equal_approx(origin.z,float(raw.get("derinlik_cm",10000))/100.)):
            return false
        var scene_id: String=row.get("scene","")
        if scene_id!=("p%04d-%s" % [int(raw["paket"]),raw["mekan"]]):return false
        var path:="mekanlar/"+scene_id+".tscn"
        if not files.has(path):return false
        var packed:=load("res://"+path) as PackedScene
        if not packed:return false
        var sample:=packed.instantiate() as Node3D
        if not sample:return false
        var on_ground:=supported_floor(sample,origin)
        sample.free()
        if not on_ground:return false
        rooms.append(packed)
    return rooms.size()==2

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
    if rooms.size()!=2:return
    var first:=rooms[0].instantiate() as Node3D
    var roster:=resident_in(first)
    if roster.size()!=1:
        first.free()
        blocked()
        return
    var candidate:=roster[0]
    var id:String=data["oyuncu"]["kimlik"]
    if candidate.scene_file_path!="res://karakterler/"+id+".tscn":
        first.free()
        blocked()
        return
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
        return
    clear_play()
    room=first
    add_child(room)
    actor=candidate
    actor.reparent(self,true)
    skeleton=candidate_skeleton
    player=candidate_player
    var exit_origin:=point(data["baglanti"]["cikis"])
    actor.global_position=Vector3(-2.10 if exit_origin.x>=0. else 2.10,actor.global_position.y,2.13)
    stage=0
    place_gate(data["baglanti"]["cikis"],Color("#edb670"))
    start_button.text="Baştan incele"
    start_button.release_focus()
    controls.visible=true
    play("Bekleme")
    refresh()

func clear_play() -> void:
    for old in [actor,room,gate]:
        if is_instance_valid(old):old.free()
    actor=null;room=null;gate=null;player=null;skeleton=null
    held.clear()
    stage=-1

func place_gate(row: Dictionary,tone: Color) -> void:
    if is_instance_valid(gate):gate.free()
    gate=Node3D.new()
    gate.name="OnayliEsik"
    add_child(gate)
    gate.global_position=point(row)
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
        gate.add_child(mesh)
    var title:=Label3D.new()
    title.text=row["ad"]
    title.font_size=32
    title.pixel_size=.0027
    title.outline_size=8
    title.position=Vector3(0,.63,0)
    title.billboard=BaseMaterial3D.BILLBOARD_ENABLED
    gate.add_child(title)

func near_gate() -> bool:
    if stage!=0 or not is_instance_valid(actor) or not is_instance_valid(gate):return false
    var delta:=actor.global_position-gate.global_position
    return Vector2(delta.x,delta.z).length()<=RADIUS

func play(clip: String) -> void:
    if is_instance_valid(player) and player.current_animation!=clip:player.play(clip,.10)

func refresh() -> void:
    action.visible=stage==0
    action.text="E · Onaylı eşikten geç"
    action.disabled=not near_gate()
    if stage==0:
        var exit:Dictionary=data["baglanti"]["cikis"]
        var delta:=actor.global_position-gate.global_position
        note.text="Paket %d · %s · %.1f m — ok tuşlarıyla yaklaş." % [exit["paket"],exit["ad"],Vector2(delta.x,delta.z).length()]
    elif stage==1:
        var entry:Dictionary=data["baglanti"]["varis"]
        note.text="Paket %d · Varış: %s · Aynı oyuncu. Bu incelemede başka çıkış yok." % [entry["paket"],entry["ad"]]

func cross() -> void:
    if not near_gate():return
    var destination:=rooms[1].instantiate() as Node3D
    if not is_instance_valid(destination) or not resident_in(destination).is_empty():
        if is_instance_valid(destination):destination.free()
        blocked()
        return
    room.free()
    room=destination
    add_child(room)
    var entry:Dictionary=data["baglanti"]["varis"]
    var target:=point(entry)
    actor.global_position=Vector3(target.x,actor.global_position.y,target.z)
    held.clear()
    play("Bekleme")
    stage=1
    place_gate(entry,Color("#5bcabb"))
    refresh()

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
    if not event is InputEventKey or stage<0:return
    var code:int=event.physical_keycode if event.physical_keycode!=0 else event.keycode
    if code==KEY_E:
        if event.pressed and not event.echo:cross()
    elif MOVE.has(code):
        if event.pressed:held[code]=true
        else:held.erase(code)
    elif code==KEY_ESCAPE and event.pressed:
        clear_play()
        controls.visible=false
        start_button.text="Geçit incelemesini başlat"
        note.text="Geçit incelemesi kapalı. Orijinal paketler değiştirilmedi."
    else:return
    get_viewport().set_input_as_handled()

func _notification(what: int) -> void:
    if what==NOTIFICATION_APPLICATION_FOCUS_OUT:
        held.clear()
