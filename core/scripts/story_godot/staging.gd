extends RefCounted
## Inspects native imported transforms and supplies a fixed review camera.
static func below(root: Node) -> Array[Node]:
    var stack: Array[Node] = [root]
    var cursor:=0
    while cursor<stack.size():
        stack.append_array(stack[cursor].get_children())
        cursor+=1
    return stack

static func xyz(x: float, y: float, z: float) -> Vector3:
    return Vector3(x,z,-y)/100.

static func inspect(root: Node3D, row: Dictionary) -> Dictionary:
    var info: Dictionary=row.get("stage",{})
    var group: Node3D
    var spots: Dictionary={}
    var shots: Dictionary={}
    for child in below(root):
        var extras: Dictionary=child.get_meta("extras",{})
        if extras.has("aura_staging_sha256"):
            if group!=null or not child is Node3D or info.is_empty() or extras.get("aura_staging_sha256")!=info["sha256"]:
                return {}
            group=child
        if extras.has("aura_actor_facing"):
            var id: String=extras.get("aura_character_id","")
            if spots.has(id) or not child is Node3D:return {}
            spots[id]=child
        if extras.has("aura_stage_shot"):
            var id: String=extras.get("aura_stage_shot","")
            if shots.has(id) or not child is Node3D:return {}
            shots[id]=child
    if info.is_empty():
        return {"plain":true} if group==null and spots.is_empty() and shots.is_empty() else {}
    if group==null or group.get_meta("extras",{}).get("aura_location_id")!=row["id"]:
        return {}
    var plan: Dictionary=info["plan"]
    var camera: Dictionary=plan["kamera"]
    if spots.size()!=plan["oyuncular"].size() or shots.size()!=2 or not shots.has("hedef") or not shots.has("kamera"):
        return {}
    for actor in plan["oyuncular"]:
        var spot: Node3D=spots.get(actor["karakter"])
        if (not is_instance_valid(spot) or spot.get_parent()!=group
            or not spot.position.is_equal_approx(xyz(actor["x_cm"],actor["y_cm"],10.))):
            return {}
        var expected:=Basis(Vector3.UP,deg_to_rad(float(actor["yon"])))
        if not spot.basis.is_equal_approx(expected):return {}
    var eye: Node3D=shots["kamera"]
    var target: Node3D=shots["hedef"]
    if (eye.get_parent()!=group or target.get_parent()!=group
        or not eye.position.is_equal_approx(xyz(camera["x_cm"],camera["y_cm"],camera["z_cm"]))
        or not target.position.is_equal_approx(xyz(camera["hedef_x_cm"],camera["hedef_y_cm"],camera["hedef_z_cm"]))
        or int(eye.get_meta("extras",{}).get("aura_stage_fov",0))!=int(camera["aci"])
        or int(target.get_meta("extras",{}).get("aura_stage_fov",0))!=int(camera["aci"])):
        return {}
    return {"eye":eye,"target":target,"fov":float(camera["aci"])}

static func stage_camera(root: Node3D, shot: Dictionary) -> Camera3D:
    var eye: Node3D=shot["eye"]
    var target: Node3D=shot["target"]
    var camera:=Camera3D.new()
    camera.name="MizansenKamerasi"
    camera.keep_aspect=Camera3D.KEEP_HEIGHT
    camera.fov=shot["fov"]
    camera.position=eye.position
    camera.basis=Basis.looking_at(target.position-eye.position,Vector3.UP)
    eye.get_parent().add_child(camera)
    camera.owner=root
    return camera

static func packed_camera(shot: Dictionary) -> Camera3D:
    if not shot.has("eye"):return null
    var eye: Node3D=shot["eye"]
    var target: Node3D=shot["target"]
    var camera:=eye.get_parent().get_node_or_null("MizansenKamerasi") as Camera3D
    if (camera==null or camera.keep_aspect!=Camera3D.KEEP_HEIGHT
        or not is_equal_approx(camera.fov,float(shot["fov"]))
        or not camera.position.is_equal_approx(eye.position)
        or not camera.basis.is_equal_approx(Basis.looking_at(target.position-eye.position,Vector3.UP))):
        return null
    return camera
