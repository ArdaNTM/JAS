extends SceneTree

const ROOM = "res://mekanlar/p0001-oda-1.tscn"
const ROLE = "aura_station_trim_part"
const APPROVAL = "aura_station_trim_approval"

func all_nodes(start: Node) -> Array[Node]:
    var result: Array[Node] = [start]
    var cursor := 0
    while cursor < result.size():
        for child in result[cursor].get_children():
            result.append(child)
        cursor += 1
    return result

func proof(args: PackedStringArray) -> bool:
    if args.size()!=3:
        return false
    var packed := load(ROOM) as PackedScene
    if packed==null:
        return false
    var node := packed.instantiate() as Node3D
    root.add_child(node)
    var stable: Dictionary = {}
    var trim: Dictionary = {}
    var collisions: Dictionary = {}
    for child in all_nodes(node):
        var extras: Dictionary = child.get_meta("extras",{})
        if child is CollisionObject3D or child is CollisionShape3D:
            collisions[str(node.get_path_to(child))]=str(child.transform)
        if extras.has("aura_character_id"):
            stable[extras["aura_character_id"]]=str(child.position)
        if not child is MeshInstance3D or child.mesh==null:
            continue
        var bounds: AABB = child.global_transform*child.mesh.get_aabb()
        if not extras.has(ROLE):
            stable[str(node.get_path_to(child))]=str(bounds)
            continue
        var key: String = extras[ROLE]
        if trim.has(key) or extras.get(APPROVAL)!=args[2] or child.get_child_count()!=0:
            return false
        if not child.mesh is ArrayMesh or bounds.position.z> -2.69 or bounds.end.z> -2.69:
            return false
        if child.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX].size()<8:
            return false
        trim[key]=str(bounds)
    if trim.size()!=int(args[1]) or stable.is_empty():
        return false
    var output:=FileAccess.open(args[0],FileAccess.WRITE)
    if output==null:
        return false
    output.store_string(JSON.stringify({"unchanged":stable,"collision":collisions,"trim":trim})+"\n")
    output.close()
    print("AURA_NATIVE_STATION_TRIM_OK: ",trim.size())
    return true

func _initialize() -> void:
    call_deferred("_start")

func _start() -> void:
    quit(0 if proof(OS.get_cmdline_user_args()) else 2)
