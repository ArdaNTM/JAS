extends RefCounted
## Exact native geometry mounts and reversible drawer preview, no scripts supplied by a plan.
const Staging = preload("res://staging.gd")
const BODY_PARTS=["side_l","side_r","back","base","top","plinth","mat","rail"]
const DRAWER_PARTS=["front","pan","side_l","side_r","back","knob_l","knob_r","handle"]

static func parts(group: Node3D, wanted: Array, slot: int) -> bool:
    var found:Dictionary={}
    for child in group.get_children():
        if child.get_meta("extras",{}).has("aura_bench_drawer"):
            if slot!=0:return false
            continue
        if not child is MeshInstance3D or not child.mesh or child.mesh.get_surface_count()!=1:
            return false
        var info:Dictionary=child.get_meta("extras",{})
        var role:String=info.get("aura_bench_part","")
        if role not in wanted or found.has(role) or int(info.get("aura_bench_slot",-1))!=slot:
            return false
        found[role]=true
    return found.size()==wanted.size()

static func inspect(root: Node3D,row: Dictionary) -> Dictionary:
    var info:Dictionary=row.get("workbench",{})
    var group:Node3D
    var bench:Node3D
    var drawers:Dictionary={}
    for node in Staging.below(root):
        var extras:Dictionary=node.get_meta("extras",{})
        if extras.has("aura_bench_sha256"):
            if group!=null or not node is Node3D or info.is_empty() or extras["aura_bench_sha256"]!=info["sha256"]:
                return {}
            group=node
        if extras.has("aura_bench_id"):
            if bench!=null or not node is Node3D or info.is_empty() or extras["aura_bench_id"]!=info["id"]:
                return {}
            bench=node
        if extras.has("aura_bench_drawer"):
            var slot:=int(extras["aura_bench_drawer"])
            if slot<1 or drawers.has(slot) or not node is Node3D:
                return {}
            drawers[slot]=node
    if info.is_empty():
        return {"plain":true} if group==null and bench==null and drawers.is_empty() else {}
    if (group==null or bench==null or bench.get_parent()!=group
        or group.get_meta("extras",{}).get("aura_location_id")!=row["id"]
        or not parts(bench,BODY_PARTS,0)):
        return {}
    var origin:=to_point(info["origin"])
    if not bench.position.is_equal_approx(origin) or drawers.size()!=info["drawers"].size():
        return {}
    var mounts:Dictionary={}
    for entry in info["drawers"]:
        var slot:=int(entry["slot"])
        var drawer:=drawers.get(slot) as Node3D
        var closed:=to_point(entry["origin"])
        var travel:=float(entry["travel"])
        if (not drawer or drawer.get_parent()!=bench or not drawer.position.is_equal_approx(closed)
            or not drawer.basis.is_equal_approx(Basis.IDENTITY) or not parts(drawer,DRAWER_PARTS,slot)
            or not is_equal_approx(float(drawer.get_meta("extras",{}).get("aura_drawer_travel_cm",0))/100.,travel)):
            return {}
        mounts[slot]={"closed":closed,"travel":travel,"drawer":drawer}
    return {"bench":bench,"drawers":mounts}

static func to_point(value: Array) -> Vector3:
    return Vector3(float(value[0]),float(value[1]),float(value[2]))

static func move(mount: Dictionary, fraction: float) -> void:
    if mount.is_empty() or not is_finite(fraction):return
    var drawer:Node3D=mount["drawer"]
    if is_instance_valid(drawer):
        drawer.position=mount["closed"]+Vector3.BACK*float(mount["travel"])*clampf(fraction,0.,1.)
