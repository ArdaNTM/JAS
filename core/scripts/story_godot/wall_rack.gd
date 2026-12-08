extends RefCounted
## Reopens vetted portable modules and moves only explicitly removable bins.
const Staging = preload("res://staging.gd")
const FRAME=["rear","left","right","crown","tray","lip"]
const BIN=["bottom","front","back","side_l","side_r","grip_l","grip_r","handle"]
const MODULE_PARTS={
    "saklama":["shelf","divider_l","divider_r"],
    "dosya":["shelf","divider_l","divider_r","file_a","file_b","file_c"],
    "acik":["shelf","divider_l","divider_r","spool_l","spool_r"],
}

static func mesh_roles(group: Node3D,wanted: Array,slot: int,structural_key: String="") -> bool:
    var found:Dictionary={}
    for child in group.get_children():
        var info:Dictionary=child.get_meta("extras",{})
        if not structural_key.is_empty() and info.has(structural_key):
            if not child is Node3D:return false
            continue
        if not child is MeshInstance3D or not child.mesh or child.mesh.get_surface_count()!=1:
            return false
        var piece:String=info.get("aura_rack_piece","")
        if piece not in wanted or found.has(piece) or int(info.get("aura_rack_slot",-1))!=slot:
            return false
        found[piece]=true
    return found.size()==wanted.size()

static func point(value: Array) -> Vector3:
    return Vector3(float(value[0]),float(value[1]),float(value[2]))

static func inspect(root: Node3D,row: Dictionary) -> Dictionary:
    var info:Dictionary=row.get("wall_storage",{})
    var group:Node3D
    var kit:Node3D
    var modules:Dictionary={}
    var baskets:Dictionary={}
    for child in Staging.below(root):
        var extras:Dictionary=child.get_meta("extras",{})
        if extras.has("aura_wall_rack_sha256"):
            if group!=null or not child is Node3D or info.is_empty() or extras["aura_wall_rack_sha256"]!=info["sha256"]:
                return {}
            group=child
        if extras.has("aura_wall_rack_id"):
            if kit!=null or not child is Node3D or info.is_empty() or extras["aura_wall_rack_id"]!=info["id"]:
                return {}
            kit=child
        if extras.has("aura_rack_module"):
            var slot:=int(extras.get("aura_rack_slot",-1))
            if slot<1 or modules.has(slot) or not child is Node3D:return {}
            modules[slot]=child
        if extras.has("aura_rack_bin"):
            var slot:=int(extras["aura_rack_bin"])
            if slot<1 or baskets.has(slot) or not child is Node3D:return {}
            baskets[slot]=child
    if info.is_empty():
        return {"plain":true} if group==null and kit==null and modules.is_empty() and baskets.is_empty() else {}
    if (group==null or kit==null or kit.get_parent()!=group
        or group.get_meta("extras",{}).get("aura_location_id")!=row["id"]
        or not kit.position.is_equal_approx(point(info["origin"]))
        or modules.size()!=info["modules"].size() or not mesh_roles(kit,FRAME,0,"aura_rack_module")):
        return {}
    var moves:Dictionary={}
    for approved in info["modules"]:
        var slot:=int(approved["slot"])
        var module:=modules.get(slot) as Node3D
        var kind:String=approved["kind"]
        if (not module or module.get_parent()!=kit or not module.position.is_equal_approx(point(approved["origin"]))
            or module.get_meta("extras",{}).get("aura_rack_module")!=kind
            or not mesh_roles(module,MODULE_PARTS[kind],slot,"aura_rack_bin")):
            return {}
        if approved["movable"]:
            var basket:=baskets.get(slot) as Node3D
            var shut:=Vector3(0.,.14,.153)
            if (not basket or basket.get_parent()!=module or not basket.position.is_equal_approx(shut)
                or not basket.basis.is_equal_approx(Basis.IDENTITY) or not mesh_roles(basket,BIN,slot)
                or not is_equal_approx(float(basket.get_meta("extras",{}).get("aura_rack_travel_cm",0))/100.,float(info["travel"]))):
                return {}
            moves[slot]={"basket":basket,"closed":shut,"travel":float(info["travel"])}
    if moves.size()!=baskets.size():return {}
    return {"rack":kit,"moves":moves,"modules":modules}

static func move(mount: Dictionary, fraction: float) -> void:
    if mount.is_empty() or not is_finite(fraction):return
    var basket:Node3D=mount["basket"]
    if is_instance_valid(basket):
        basket.position=mount["closed"]+Vector3.BACK*float(mount["travel"])*clampf(fraction,0.,1.)
