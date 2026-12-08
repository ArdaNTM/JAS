extends RefCounted
## Rebuild real editable local lights from checked portable markers, never from strings or scripts.
const Staging = preload("res://staging.gd")
const PARTS=["base","stem","arm","shade","diffuser"]

static func inspect(root: Node3D, row: Dictionary, packed: bool) -> Dictionary:
    var info:Dictionary=row.get("practical_lights",{})
    var group:Node3D
    var lamps:Dictionary={}
    var native:Dictionary={}
    var diffusers:Dictionary={}
    for node in Staging.below(root):
        var extras:Dictionary=node.get_meta("extras",{})
        if extras.has("aura_light_plan_sha256"):
            if group!=null or not node is Node3D or info.is_empty() or extras["aura_light_plan_sha256"]!=info["sha256"]:
                return {}
            group=node
        if extras.has("aura_practical_light_id"):
            var id:String=extras["aura_practical_light_id"]
            if not node is Node3D or lamps.has(id):
                return {}
            lamps[id]=node
        if node.has_meta("aura_godot_practical_id"):
            var id:String=node.get_meta("aura_godot_practical_id")
            if not node is OmniLight3D or native.has(id):
                return {}
            native[id]=node
    if info.is_empty():
        return {"plain":true} if group==null and lamps.is_empty() and native.is_empty() else {}
    if group==null or group.get_meta("extras",{}).get("aura_location_id")!=row["id"]:
        return {}
    var fixtures:Array=info["fixtures"]
    if lamps.size()!=fixtures.size() or native.size()!=(fixtures.size() if packed else 0):
        return {}
    for fixture in fixtures:
        var anchor:=lamps.get(fixture["id"]) as Node3D
        var position:=Vector3(float(fixture["origin"][0]),float(fixture["origin"][1]),float(fixture["origin"][2]))
        if not is_instance_valid(anchor) or anchor.get_parent()!=group or not anchor.position.is_equal_approx(position):
            return {}
        var found:Dictionary={}
        for child in anchor.get_children():
            if child is OmniLight3D:continue
            if not child is MeshInstance3D or not child.mesh or child.mesh.get_surface_count()!=1:
                return {}
            var part:String=child.get_meta("extras",{}).get("aura_practical_part","")
            if part not in PARTS or found.has(part):return {}
            var material:=child.mesh.surface_get_material(0) as BaseMaterial3D
            if not material or material.emission_enabled!=(part=="diffuser"):
                return {}
            if part=="diffuser" and float(material.emission.r+material.emission.g+material.emission.b)<.3:
                return {}
            found[part]=true
            if part=="diffuser":diffusers[fixture["id"]]=child
        if found.size()!=PARTS.size():return {}
        if packed:
            var bulb:=native.get(fixture["id"]) as OmniLight3D
            if (not is_instance_valid(bulb) or bulb.get_parent()!=anchor or bulb.position!=Vector3.ZERO
                or not is_equal_approx(bulb.omni_range,float(fixture["menzil_cm"])/100.)
                or not is_equal_approx(bulb.light_energy,float(fixture["guc"])/100.)
                or not bulb.light_color.is_equal_approx(Color(fixture["color"])) or not bulb.shadow_enabled):
                return {}
    return {"fixtures":fixtures,"anchors":lamps,"lamps":native,"diffusers":diffusers}

static func mount(root: Node3D, checked: Dictionary) -> void:
    for fixture in checked.get("fixtures",[]):
        var anchor:Node3D=checked["anchors"][fixture["id"]]
        var lamp:=OmniLight3D.new()
        lamp.name="Lamba_"+fixture["id"]
        lamp.set_meta("aura_godot_practical_id",fixture["id"])
        lamp.light_color=Color(fixture["color"])
        lamp.light_energy=float(fixture["guc"])/100.
        lamp.omni_range=float(fixture["menzil_cm"])/100.
        lamp.omni_attenuation=1.6
        lamp.shadow_enabled=true
        anchor.add_child(lamp)
        lamp.owner=root
