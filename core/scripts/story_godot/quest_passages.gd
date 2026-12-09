extends RefCounted
## Only importer-verified Gate anchors are readable here. No resource path comes from a receipt.
const Staging = preload("res://staging.gd")
const FIELDS=["aura_gate_id","aura_gate_role","aura_gate_room","aura_gate_title","aura_gate_route_sha256"]
const RADIUS=.31

static func inspect(root: Node3D,row: Dictionary) -> Dictionary:
    var expected:Array=row.get("passages",[])
    var result:Dictionary={}
    for node in Staging.below(root):
        var extras:Dictionary=node.get_meta("extras",{})
        if not FIELDS.any(func(key: String) -> bool:return extras.has(key)):
            continue
        if not node is Node3D or node.get_parent().get_meta("extras",{}).get("aura_location_id")!=row["id"]:
            return {}
        var role:String=extras.get("aura_gate_role","")
        if result.has(role) or not role in ["cikis","varis"]:return {}
        var record:Dictionary={}
        for endpoint in expected:
            if endpoint["role"]==role:
                if not record.is_empty():return {}
                record=endpoint
        if (record.is_empty() or extras.size()!=FIELDS.size()
            or extras.get("aura_gate_id")!=record["id"] or extras.get("aura_gate_room")!=record["room"]
            or extras.get("aura_gate_title")!=record["title"]
            or extras.get("aura_gate_route_sha256")!=record["sha256"]):
            return {}
        var p:Array=record["origin"]
        var origin:=Vector3(float(p[0]),float(p[1]),float(p[2]))
        if (not node.position.is_equal_approx(origin) or not node.basis.is_equal_approx(Basis.IDENTITY)
            or not is_finite(origin.x) or absf(origin.x)>1.9801 or origin.z<1.0999 or origin.z>2.1001):
            return {}
        result[role]={"node":node,"id":record["id"],"title":record["title"]}
    return {"ends":result} if result.size()==expected.size() else {}

static func visual(caption: String, outbound: bool) -> Node3D:
    var gate:=Node3D.new()
    gate.name="GecitGosterimi"
    var material:=StandardMaterial3D.new()
    var tone:=Color("#e2af63") if outbound else Color("#5fcdbf")
    material.albedo_color=tone
    material.emission_enabled=true
    material.emission=tone
    material.emission_energy_multiplier=.26
    for part in [[Vector3(-.25,.25,0),Vector3(.034,.49,.038)],
                 [Vector3(.25,.25,0),Vector3(.034,.49,.038)],
                 [Vector3(0,.50,0),Vector3(.53,.034,.038)],
                 [Vector3(0,.012,0),Vector3(.53,.020,.11)]]:
        var child:=MeshInstance3D.new()
        var box:=BoxMesh.new()
        box.size=part[1]
        child.mesh=box
        child.position=part[0]
        child.material_override=material
        gate.add_child(child)
    var label:=Label3D.new()
    label.text=caption
    label.font_size=32
    label.pixel_size=.0027
    label.outline_size=8
    label.position=Vector3(0,.63,0)
    label.billboard=BaseMaterial3D.BILLBOARD_ENABLED
    gate.add_child(label)
    return gate
