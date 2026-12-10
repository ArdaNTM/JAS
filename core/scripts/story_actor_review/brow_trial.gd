extends RefCounted
## Comparison of one fixed editable brow correction. Import only to extract its
## checked ArrayMesh; the preview keeps its own actor, skeleton and material.
const LEAF := "res://derin-kas-yuzeyi-denemesi.glb"
const SHA := "acd8fdd682004b7e237d2bed421b348c3c808666678d74efba44120ac80730a0"
const BYTES := 30608216
const BROW_NAME := "eyebrow006"
const VERTICES := 124
const SHAPES := 5

var target:MeshInstance3D
var original:ArrayMesh
var alternate:ArrayMesh
var changed:=false

func locate(root:Node3D)->MeshInstance3D:
    var found:MeshInstance3D
    var rigs:=0
    var meshes:=0
    var queue:Array[Node]=[root]
    while not queue.is_empty():
        var node:Node=queue.pop_back()
        queue.append_array(node.get_children())
        if node.get_script()!=null or node is AnimationPlayer:
            return null
        if node is Skeleton3D:
            rigs+=1
            if (node as Skeleton3D).get_bone_count()!=53:
                return null
        if node is MeshInstance3D:
            meshes+=1
            var candidate:=node as MeshInstance3D
            if not candidate.mesh is ArrayMesh or str(candidate.name)!="Kaşlar" or not candidate.mesh.resource_name.ends_with(BROW_NAME):
                continue
            if found!=null:
                return null
            found=candidate
    return found if rigs==1 and meshes==9 else null

func profile(mesh:ArrayMesh)->bool:
    return (mesh.get_blend_shape_count()==SHAPES and mesh.get_surface_count()==1
        and mesh.surface_get_primitive_type(0)==Mesh.PRIMITIVE_TRIANGLES
        and mesh.surface_get_array_len(0)==VERTICES
        and mesh.blend_shape_mode==Mesh.BLEND_SHAPE_MODE_NORMALIZED)

func matching_surface(base:ArrayMesh,next:ArrayMesh)->bool:
    if not profile(base) or not profile(next) or base.surface_get_format(0)!=next.surface_get_format(0):
        return false
    for i in SHAPES:
        if base.get_blend_shape_name(i)!=next.get_blend_shape_name(i):
            return false
    # Godot may represent the normalized glTF target arrays relative to
    # the altered base; compare offsets as well as indices and weights.
    var a:=base.surface_get_arrays(0)
    var b:=next.surface_get_arrays(0)
    var ma:=base.surface_get_blend_shape_arrays(0)
    var mb:=next.surface_get_blend_shape_arrays(0)
    if a.size()!=Mesh.ARRAY_MAX or b.size()!=Mesh.ARRAY_MAX or ma.size()!=SHAPES or mb.size()!=SHAPES:
        return false
    for channel in Mesh.ARRAY_MAX:
        if channel not in [Mesh.ARRAY_VERTEX,Mesh.ARRAY_NORMAL,Mesh.ARRAY_TANGENT] and a[channel]!=b[channel]:
            return false
    var old:PackedVector3Array=a[Mesh.ARRAY_VERTEX]
    var revised:PackedVector3Array=b[Mesh.ARRAY_VERTEX]
    var movement:=0
    for i in VERTICES:
        var change:=revised[i]-old[i]
        if not change.is_finite() or change.length()>.00121:
            return false
        if change.length_squared()>1.e-14:
            movement+=1
    if movement!=VERTICES:
        return false
    for shape in SHAPES:
        for channel in Mesh.ARRAY_MAX:
            var x:Variant=ma[shape][channel]
            var y:Variant=mb[shape][channel]
            if x==y:
                continue
            if channel in [Mesh.ARRAY_VERTEX,Mesh.ARRAY_NORMAL] and x is PackedVector3Array and y is PackedVector3Array:
                if x.size()!=VERTICES or y.size()!=VERTICES:
                    return false
                for i in VERTICES:
                    # Godot renormalizes imported shape normals after the
                    # base normal changes. The GLB raw morph buffers are exact.
                    var tolerance:=.025 if channel==Mesh.ARRAY_NORMAL else .0002
                    if not x[i].is_finite() or not y[i].is_finite() or ((x[i]-a[channel][i])-(y[i]-b[channel][i])).length()>tolerance:
                        return false
            elif channel==Mesh.ARRAY_TANGENT and x is PackedFloat32Array and y is PackedFloat32Array:
                if x.size()!=VERTICES*4 or y.size()!=VERTICES*4:
                    return false
                for i in VERTICES*4:
                    if absf((x[i]-a[channel][i])-(y[i]-b[channel][i]))>.002:
                        return false
            else:
                return false
    return true

func prepare(figure:Node3D,raw:PackedByteArray)->bool:
    if target!=null or raw.size()!=BYTES:
        return false
    var check:=HashingContext.new()
    if check.start(HashingContext.HASH_SHA256)!=OK or check.update(raw)!=OK or check.finish().hex_encode()!=SHA:
        return false
    var retained:=locate(figure)
    if retained==null:
        return false
    var state:=GLTFState.new()
    var importer:=GLTFDocument.new()
    if importer.append_from_buffer(raw,"",state)!=OK:
        return false
    var detached:=importer.generate_scene(state) as Node3D
    if detached==null:
        return false
    var found:=locate(detached)
    var value:ArrayMesh
    if found!=null and found.transform==retained.transform and matching_surface(retained.mesh,found.mesh):
        value=found.mesh
        value.surface_set_material(0,retained.mesh.surface_get_material(0))
    detached.free()
    if value==null:
        return false
    original=retained.mesh
    alternate=value
    target=retained
    return true

func values()->PackedFloat32Array:
    var result:=PackedFloat32Array()
    for i in SHAPES:
        result.append(target.get_blend_shape_value(i))
    return result

func select_variant(enabled:bool)->bool:
    if target==null or target.mesh!=(alternate if changed else original):
        return false
    if enabled==changed:
        return true
    var weights:=values()
    target.mesh=alternate if enabled else original
    for i in SHAPES:
        target.set_blend_shape_value(i,weights[i])
    changed=enabled
    return true
