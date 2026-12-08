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
    var ordinal=group.get_meta("extras",{}).get("aura_staging_sequence")
    if info.has("ordinal"):
        if ordinal==null or int(ordinal)!=int(info["ordinal"]):return {}
    elif ordinal!=null:
        return {}
    var plan: Dictionary=info["plan"]
    var cinematic:=int(plan["surum"])==2
    var cuts: Array=plan.get("kesmeler",[{"kare":1,"kamera":plan["kamera"]}])
    if spots.size()!=plan["oyuncular"].size() or shots.size()!=cuts.size()*2:
        return {}
    for actor in plan["oyuncular"]:
        var spot: Node3D=spots.get(actor["karakter"])
        if (not is_instance_valid(spot) or spot.get_parent()!=group
            or not spot.position.is_equal_approx(xyz(actor["x_cm"],actor["y_cm"],10.))):
            return {}
        var expected:=Basis(Vector3.UP,deg_to_rad(float(actor["yon"])))
        if not spot.basis.is_equal_approx(expected):return {}
    var checked: Array=[]
    for i in cuts.size():
        var cut: Dictionary=cuts[i]
        var camera: Dictionary=cut["kamera"]
        var frame:=int(cut["kare"])
        var prefix: String="" if i==0 else "%d:" % i
        var eye:=shots.get(prefix+"kamera") as Node3D
        var target:=shots.get(prefix+"hedef") as Node3D
        if not eye or not target:return {}
        if (eye.get_parent()!=group or target.get_parent()!=group
            or not eye.position.is_equal_approx(xyz(camera["x_cm"],camera["y_cm"],camera["z_cm"]))
            or not target.position.is_equal_approx(xyz(camera["hedef_x_cm"],camera["hedef_y_cm"],camera["hedef_z_cm"]))):
            return {}
        for node in [eye,target]:
            var extras: Dictionary=node.get_meta("extras",{})
            if int(extras.get("aura_stage_fov",0))!=int(camera["aci"]):return {}
            if cinematic and int(extras.get("aura_stage_frame",0))!=frame:return {}
            if not cinematic and extras.has("aura_stage_frame"):return {}
        checked.append({"eye":eye,"target":target,"fov":float(camera["aci"]),
                         "frame":frame,"id":"kare-%d" % frame,
                         "camera_name":"MizansenKamerasi_%d" % frame if cinematic else "MizansenKamerasi"})
    return {"shots":checked,"last_frame":int(cuts[-1]["kare"])+47 if cinematic else 1}

static func stage_camera(root: Node3D, shot: Dictionary) -> Camera3D:
    var eye: Node3D=shot["eye"]
    var target: Node3D=shot["target"]
    var camera:=Camera3D.new()
    camera.name=shot["camera_name"]
    if int(shot["frame"])>1:camera.set_meta("aura_stage_frame",shot["frame"])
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
    var camera:=eye.get_parent().get_node_or_null(shot["camera_name"]) as Camera3D
    if (camera==null or camera.keep_aspect!=Camera3D.KEEP_HEIGHT
        or not is_equal_approx(camera.fov,float(shot["fov"]))
        or not camera.position.is_equal_approx(eye.position)
        or not camera.basis.is_equal_approx(Basis.looking_at(target.position-eye.position,Vector3.UP))):
        return null
    return camera

static func shot_at(sequence: Array, frame: int) -> Dictionary:
    for i in range(sequence.size()-1,-1,-1):
        if frame>=sequence[i]["frame"]:return sequence[i]
    return {}
