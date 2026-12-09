extends RefCounted
## Mounted only from the verified prebuilt local character scene, never from arbitrary content paths.
const Staging = preload("res://staging.gd")
const Route = preload("res://quest_route.gd")
const FLOOR_Y=.10

static func record(characters: Array,id: String) -> Dictionary:
    for row in characters:
        if row.get("id")==id:return row
    return {}

static func inspect(person: Node3D,row: Dictionary) -> Dictionary:
    var player:AnimationPlayer
    var skeleton:Skeleton3D
    var rigs:=0
    var mesh_count:=0
    for node in Staging.below(person):
        var extras:Dictionary=node.get_meta("extras",{})
        if extras.get("aura_role")=="character-rig":
            if extras.get("aura_story_id")!=row["id"]:return {}
            rigs+=1
        if node is AnimationPlayer:
            if player:return {}
            player=node
        if node is Skeleton3D:
            if skeleton:return {}
            skeleton=node
        if node is MeshInstance3D and node.mesh and node.skin:
            mesh_count+=1
    if rigs!=1 or not player or not skeleton or skeleton.get_bone_count()!=int(row["bones"]) or mesh_count<8:
        return {}
    for clip in ["Adım","Bekleme"]:
        if not player.has_animation(clip) or player.get_animation(clip).get_track_count()<1:
            return {}
    return {"skeleton":skeleton,"player":player}

static func mount(parent: Node3D,marker: Node3D,actor_id: String,characters: Array,resident: Node3D) -> Dictionary:
    var row:=record(characters,actor_id)
    if row.is_empty():return {}
    # Absolute story IDs were checked before the package was built. Repeat
    # the small character rule before constructing the one known path.
    var grammar:=RegEx.create_from_string("^[a-z][a-z0-9-]{0,31}$")
    if not grammar or not grammar.search(actor_id):return {}
    var path: String="res://karakterler/"+actor_id+".tscn"
    var source:=load(path) as PackedScene
    if not source:return {}
    var person:=source.instantiate() as Node3D
    if not person:return {}
    var found:=inspect(person,row)
    if found.is_empty():
        person.free()
        return {}
    parent.add_child(person)
    person.set_meta("aura_playable_actor",actor_id)
    var controller: AnimationPlayer=found["player"]
    controller.play("Bekleme")
    controller.seek(0.,true)
    controller.advance(0.)
    var ground:=floor_offset(person)
    if not is_finite(ground) or absf(ground)>.27:
        person.free()
        return {}
    var at:=Route.spawn(marker.global_position)
    at.y=FLOOR_Y+ground
    person.global_position=at
    found["person"]=person
    found["ground"]=ground
    found["resident"]=resident
    if is_instance_valid(resident):
        found["resident_visible"]=resident.visible
        resident.hide()
    return found

static func floor_offset(person: Node3D) -> float:
    # Fit the ordinary rest-pose mesh envelope to the known flat floor.
    # This isn't collision, animated contact correction or physics simulation.
    var bottom:=INF
    for node in Staging.below(person):
        if node is MeshInstance3D and node.mesh and node.skin:
            var bounds:AABB=node.global_transform*node.get_aabb()
            bottom=minf(bottom,bounds.position.y-person.global_position.y)
    return -bottom

static func pose(mounted: Dictionary,clip: String,heading: Vector2=Vector2.ZERO) -> void:
    if mounted.is_empty():return
    var person: Node3D=mounted["person"]
    var controller: AnimationPlayer=mounted["player"]
    if not is_instance_valid(person) or not is_instance_valid(controller):return
    if heading.length_squared()>.0001:
        person.rotation.y=atan2(heading.x,heading.y)
    if controller.current_animation!=clip or not controller.is_playing():
        controller.play(clip,.10)

static func restore(mounted: Dictionary) -> void:
    if mounted.is_empty():return
    var resident=mounted.get("resident")
    if is_instance_valid(resident):
        resident.visible=mounted["resident_visible"]
