extends RefCounted
# In regular PBR the import keeps the painted array but can leave albedo
# binding disabled. The artist's own archived material remains immutable.
const PROFILE := "kulak-kikirdak-1"
const MARK := "aura_ear_sculpt"
const ANCHORS := "aura_ear_profile_um"
const points_min := 578
const points_max := 2000
const triangle_indices := 3456

static func authored_material(ear:MeshInstance3D)->StandardMaterial3D:
    if not ear.skin or not ear.mesh or ear.mesh.get_surface_count()!=1 or ear.get_blend_shape_count()!=0:
        return null
    if not ear.get_aabb().has_volume():
        return null
    var raw:=ear.mesh.surface_get_material(0) as StandardMaterial3D
    if not raw or not is_finite(raw.roughness) or not is_finite(raw.metallic):
        return null
    if absf(raw.roughness-.67)>.005 or absf(raw.metallic)>.002 or raw.albedo_texture!=null:
        return null
    if raw.albedo_color!=Color.WHITE or raw.transparency!=BaseMaterial3D.TRANSPARENCY_DISABLED:
        return null
    var arrays:=ear.mesh.surface_get_arrays(0)
    if arrays.size()!=Mesh.ARRAY_MAX:return null
    var vertices=arrays[Mesh.ARRAY_VERTEX]
    var normals=arrays[Mesh.ARRAY_NORMAL]
    var triangles=arrays[Mesh.ARRAY_INDEX]
    var colors=arrays[Mesh.ARRAY_COLOR]
    if (not vertices is PackedVector3Array or not normals is PackedVector3Array
        or not triangles is PackedInt32Array or not colors is PackedColorArray):
        return null
    var count:int=vertices.size()
    if count<points_min or count>points_max or normals.size()!=count or colors.size()!=count or triangles.size()!=triangle_indices:
        return null
    var palette:Dictionary={}
    var low:=1.
    var high:=0.
    for color:Color in colors:
        if not Vector4(color.r,color.g,color.b,color.a).is_finite() or absf(color.a-1.)>.005:
            return null
        if minf(color.r,minf(color.g,color.b))<0. or maxf(color.r,maxf(color.g,color.b))>1.:
            return null
        palette[color]=true
        low=minf(low,color.r)
        high=maxf(high,color.r)
    if palette.size()<16 or high-low<.014:return null
    return raw

static func collect(root:Node,face_approved:bool)->Variant:
    var pending:Array[Node]=[root]
    var sides:Dictionary={}
    var source:Dictionary={}
    var rig_seen:=false
    while not pending.is_empty():
        var node:=pending.pop_back() as Node
        pending.append_array(node.get_children())
        var info:Dictionary=node.get_meta("extras",{})
        if not info.has(MARK):
            if info.has(ANCHORS):return null
            continue
        if not face_approved or info[MARK]!=PROFILE:return null
        if info.get("aura_role")=="character-rig":
            if rig_seen or info.has(ANCHORS) or node is MeshInstance3D:return null
            rig_seen=true
            continue
        var side:=String(info.get("aura_face_side",""))
        if info.get("aura_portrait_part")!="ear" or not info.has(ANCHORS) or not side in ["L","R"] or sides.has(side) or not node is MeshInstance3D:
            return null
        var ear:=node as MeshInstance3D
        var original:=authored_material(ear)
        if original==null:return null
        sides[side]=ear
        source[side]=original
    # Archived heads may not have the later ear sculpt at all.
    if sides.is_empty():return null if rig_seen else []
    if sides.size()!=2 or not rig_seen or sides["L"].mesh==sides["R"].mesh:return null
    return [sides,source]

static func bind(root:Node,face_approved:bool)->bool:
    var reviewed=collect(root,face_approved)
    if reviewed==null:return false
    if reviewed.is_empty():return true
    var sides:Dictionary=reviewed[0]
    var source:Dictionary=reviewed[1]
    var finish:Dictionary={}
    for side in ["L","R"]:
        var lit:=source[side].duplicate() as StandardMaterial3D
        if lit==null:return false
        lit.vertex_color_use_as_albedo=true
        finish[side]=lit
    # Commit only after both real sides validated; leave unrelated or
    # shared imported materials entirely untouched, including archives.
    for side in ["L","R"]:
        sides[side].set_surface_override_material(0,finish[side])
    return true


static func verify_saved(root:Node,face_approved:bool)->bool:
    var reviewed=collect(root,face_approved)
    if reviewed==null:return false
    if reviewed.is_empty():return true
    var sides:Dictionary=reviewed[0]
    var source:Dictionary=reviewed[1]
    var applied:Dictionary={}
    for side in ["L","R"]:
        var original:StandardMaterial3D=source[side]
        var ear:MeshInstance3D=sides[side]
        var active:=ear.get_surface_override_material(0) as StandardMaterial3D
        if (active==null or active==original or applied.has(active) or not active.vertex_color_use_as_albedo
            or active.albedo_color!=original.albedo_color or active.albedo_texture!=null
            or active.roughness!=original.roughness or active.metallic!=original.metallic
            or active.cull_mode!=original.cull_mode or active.transparency!=original.transparency
            or active.shading_mode!=original.shading_mode or active.vertex_color_is_srgb!=original.vertex_color_is_srgb):
            return false
        if ear.material_override!=null:return false
        applied[active]=true
    return true
