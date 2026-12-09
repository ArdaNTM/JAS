extends RefCounted
## Compact local route: validated native markers, no user supplied scripts or engine commands.
const Staging = preload("res://staging.gd")
const X_MIN=-2.25
const X_MAX=2.25
const DEPTH_MIN=1.02
const DEPTH_MAX=2.22
const VISIT_RADIUS=.37

static func inspect(root: Node3D,row: Dictionary) -> Dictionary:
    var info:Dictionary=row.get("quest_marker",{})
    var marker:Node3D
    for node in Staging.below(root):
        var extras:Dictionary=node.get_meta("extras",{})
        if not ["aura_route_step","aura_route_source","aura_route_actor","aura_route_player","aura_route_dialogue"].any(
            func(key: String) -> bool:return extras.has(key)):
            continue
        if marker!=null or not node is Node3D or info.is_empty():
            return {}
        if (int(extras.get("aura_route_step",-1))!=int(info["index"])
            or extras.get("aura_route_source")!=info["sha256"]
            or extras.get("aura_route_actor")!=info["character"]
            or extras.get("aura_route_player")!=info.get("player")
            or extras.get("aura_route_dialogue")!=info.get("dialogue")):
            return {}
        marker=node
    if info.is_empty():
        return {"plain":true} if marker==null else {}
    if marker==null or marker.get_parent().get_meta("extras",{}).get("aura_location_id")!=row["id"]:
        return {}
    var values:Array=info["origin"]
    var offset:=Vector3(float(values[0]),float(values[1]),float(values[2]))
    if (not marker.position.is_equal_approx(offset) or not marker.basis.is_equal_approx(Basis.IDENTITY)
        or offset.x<X_MIN or offset.x>X_MAX or offset.z<DEPTH_MIN or offset.z>DEPTH_MAX):
        return {}
    var result={"marker":marker,"index":int(info["index"])}
    if info.has("player"):result["player"]=info["player"]
    if info.has("dialogue"):result["dialogue"]=true
    return result

static func spawn(marker: Vector3) -> Vector3:
    return Vector3(-2.10 if marker.x>=0. else 2.10,.225,2.13)

static func travel(position: Vector3,direction: Vector2,step: float) -> Vector3:
    if not direction.is_finite() or not is_finite(step):return position
    var limited:=direction.limit_length()
    var maximum:=clampf(step,0.,.32)
    return Vector3(clampf(position.x+limited.x*maximum,X_MIN,X_MAX),position.y,
                   clampf(position.z+limited.y*maximum,DEPTH_MIN,DEPTH_MAX))

static func distance_to_clue(position: Vector3,marker: Vector3) -> float:
    return Vector2(position.x,position.z).distance_to(Vector2(marker.x,marker.z))

static func beacon(radius: float, color: Color, sphere: bool) -> MeshInstance3D:
    var item:=MeshInstance3D.new()
    var material:=StandardMaterial3D.new()
    material.albedo_color=color
    material.emission_enabled=true
    material.emission=color
    material.emission_energy_multiplier=.45
    if sphere:
        var mesh:=SphereMesh.new()
        mesh.radius=radius
        mesh.height=radius*2.
        item.mesh=mesh
    else:
        var ring:=TorusMesh.new()
        ring.inner_radius=radius*.69
        ring.outer_radius=radius
        ring.rings=26
        ring.ring_segments=12
        item.mesh=ring
    item.material_override=material
    return item

# Save data is distinct from approval. It only resumes a game already
# constructed from independently verified route and scene receipts.
const SAVE_PREFIX="aura-gorev-kaydi-v1:"
const SAVE_MAX=96

static func digest(value: Variant) -> bool:
    if not value is String or value.length()!=64:return false
    for ch in value:
        if ch not in "0123456789abcdef":return false
    return true

static func save_scope(manifest: Variant, route: Variant) -> String:
    if not digest(manifest) or not digest(route):return ""
    return (manifest+":"+route).sha256_text()

static func save_path(scope: String) -> String:
    return "user://gorev-"+scope+".save" if digest(scope) else ""

static func save_exists(scope: String) -> bool:
    var path:=save_path(scope)
    var directory:=DirAccess.open("user://")
    return (directory!=null and not path.is_empty() and not directory.is_link(path.get_file())
        and FileAccess.file_exists(path))

static func encode_save(scope: String,index: int) -> String:
    return SAVE_PREFIX+scope+":"+str(index)+"\n"

static func decode_save(raw: PackedByteArray,scope: String,count: int) -> int:
    if not digest(scope) or raw.is_empty() or raw.size()>SAVE_MAX:return -1
    # Exact canonical byte sequence. No JSON numbers/duplicates, type
    # coercions, input paths, strings to execute, or partial records.
    for index in range(1,count):
        if raw==encode_save(scope,index).to_utf8_buffer():return index
    return -1

static func read_save(scope: String,count: int) -> int:
    if not save_exists(scope):return -1
    var file:=FileAccess.open(save_path(scope),FileAccess.READ)
    if file==null or file.get_length()>SAVE_MAX:return -1
    return decode_save(file.get_buffer(SAVE_MAX+1),scope,count)

static func write_save(scope: String,index: int) -> bool:
    var path:=save_path(scope)
    var directory:=DirAccess.open("user://")
    if directory==null or path.is_empty() or index<1:return false
    var leaf:=path.get_file()
    if directory.is_link(leaf) or directory.dir_exists(leaf):return false
    # Avoid a user-controlled temporary filename or following stale links.
    var partial:=leaf+"."+Crypto.new().generate_random_bytes(8).hex_encode()+".part"
    if directory.file_exists(partial) or directory.dir_exists(partial) or directory.is_link(partial):return false
    var file:=FileAccess.open("user://"+partial,FileAccess.WRITE)
    if file==null:return false
    file.store_string(encode_save(scope,index))
    file.flush()
    var ok:=file.get_error()==OK
    file.close()
    if ok and not directory.is_link(leaf) and directory.rename(partial,leaf)==OK:return true
    directory.remove(partial)
    return false

static func delete_save(scope: String) -> bool:
    if not save_exists(scope):return false
    var directory:=DirAccess.open("user://")
    var leaf:=save_path(scope).get_file()
    return directory!=null and not directory.is_link(leaf) and directory.remove(leaf)==OK
