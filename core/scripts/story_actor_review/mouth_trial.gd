extends RefCounted
## Only the pinned separate GLB's eighth shape is consulted; it never
## becomes a displayed actor, resource dependency, or a new mouth channel.
const LEAF := "res://derin-dudak-denemesi.glb"
const SHA := "38797363b204d3fa0850128d94a2b44a863ac10734d978353c4eb5e9993e1984"
const BYTES := 30616596
const CENTRAL_LEAF := "res://derin-merkez-dudak-denemesi.glb"
const CENTRAL_SHA := "d030426ee5a200977feac7e40583b4cd71eacc7066b784de0b5c9ff6c31454f5"
const CENTRAL_BYTES := 30616616
const INDEPENDENT_LEAF := "res://derin-bagimsiz-dudak-denemesi.glb"
const INDEPENDENT_SHA := "cb75dc4fadcace4ab0856c6a746d13c43ee7d60a51454ce46edad898631edf91"
const INDEPENDENT_BYTES := 30615072
const INDEPENDENT_CORRECTIVE := "auraOptionalIndependentLipClose"
const CORRECTIVE := "auraLipSealCorrective"
const LEVELS := 16
const DISPLAYED_SHAPES := 7
const BODY_VERTICES := 10256

var source_pin:=""
var is_central:=false
var is_independent:=false
var target:MeshInstance3D
var original:ArrayMesh
var enabled:=false
var applied_level:=0
var cached_level:=0
var cached:ArrayMesh
var position_indices:=PackedInt32Array()
var position_delta:=PackedVector3Array()
var normal_indices:=PackedInt32Array()
var normal_delta:=PackedVector3Array()

func prepare(body:MeshInstance3D, exact_bytes:PackedByteArray, central:bool=false,independent:bool=false)->bool:
    if central and independent:
        return false
    var pinned:=INDEPENDENT_SHA if independent else (CENTRAL_SHA if central else SHA)
    var exact_size:=INDEPENDENT_BYTES if independent else (CENTRAL_BYTES if central else BYTES)
    if target!=null or not body.mesh is ArrayMesh or exact_bytes.size()!=exact_size:
        return false
    var hash:=HashingContext.new()
    if hash.start(HashingContext.HASH_SHA256)!=OK or hash.update(exact_bytes)!=OK or hash.finish().hex_encode()!=pinned:
        return false
    var retained:=body.mesh as ArrayMesh
    if not valid_surface(retained,DISPLAYED_SHAPES):
        return false
    var state:=GLTFState.new()
    var importer:=GLTFDocument.new()
    if importer.append_from_buffer(exact_bytes,"",state)!=OK:
        return false
    var detached:=importer.generate_scene(state) as Node3D
    if detached==null:
        return false
    var model:=source_body(detached,body)
    var valid:=model!=null and extract(retained,model,independent)
    detached.free()
    if not valid:
        return false
    source_pin=pinned
    is_central=central
    is_independent=independent
    target=body
    original=retained
    return true

func valid_surface(mesh:ArrayMesh,count:int)->bool:
    return (mesh.get_blend_shape_count()==count and mesh.get_surface_count()==1
        and mesh.surface_get_primitive_type(0)==Mesh.PRIMITIVE_TRIANGLES
        and mesh.surface_get_array_len(0)==BODY_VERTICES
        and mesh.blend_shape_mode==Mesh.BLEND_SHAPE_MODE_NORMALIZED)

func source_body(detached:Node3D,body:MeshInstance3D)->ArrayMesh:
    var found:ArrayMesh
    var rigs:=0
    var meshes:=0
    var queue:Array[Node]=[detached]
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
            if candidate.mesh==null or candidate.mesh.resource_name!=body.mesh.resource_name:
                continue
            if found!=null or not candidate.mesh is ArrayMesh or candidate.transform!=body.transform:
                return null
            found=candidate.mesh
    return found if rigs==1 and meshes==9 else null

func extract(base:ArrayMesh,source:ArrayMesh,independent:bool)->bool:
    var key:=INDEPENDENT_CORRECTIVE if independent else CORRECTIVE
    if not valid_surface(source,DISPLAYED_SHAPES+1) or source.get_blend_shape_name(DISPLAYED_SHAPES)!=key:
        return false
    var baseline:=base.surface_get_arrays(0)
    if baseline!=source.surface_get_arrays(0):
        return false
    var morphs:=base.surface_get_blend_shape_arrays(0)
    var source_morphs:=source.surface_get_blend_shape_arrays(0)
    if morphs.size()!=DISPLAYED_SHAPES or source_morphs.size()!=DISPLAYED_SHAPES+1:
        return false
    for i in DISPLAYED_SHAPES:
        if base.get_blend_shape_name(i)!=source.get_blend_shape_name(i) or morphs[i]!=source_morphs[i]:
            return false
    var exact:Array=source_morphs[DISPLAYED_SHAPES]
    var vertices:PackedVector3Array=baseline[Mesh.ARRAY_VERTEX]
    var normals:PackedVector3Array=baseline[Mesh.ARRAY_NORMAL]
    var adjusted:PackedVector3Array=exact[Mesh.ARRAY_VERTEX]
    var adjusted_normals:PackedVector3Array=exact[Mesh.ARRAY_NORMAL]
    if normals.size()!=BODY_VERTICES or adjusted.size()!=BODY_VERTICES or adjusted_normals.size()!=BODY_VERTICES:
        return false
    var max_move:=.00301 if independent else .001
    for i in BODY_VERTICES:
        var dp:=adjusted[i]-vertices[i]
        var dn:=adjusted_normals[i]-normals[i]
        if not dp.is_finite() or not dn.is_finite() or dp.length()>=max_move or dn.length()>.5:
            return false
        if dp.length_squared()>1.e-14:
            position_indices.append(i)
            position_delta.append(dp)
        if dn.length_squared()>1.e-12:
            normal_indices.append(i)
            normal_delta.append(dn)
    if independent:
        return position_indices.size()==176 and normal_indices.size()<=267 and normal_indices.size()>100
    return position_indices.size()>100 and position_indices.size()<350 and normal_indices.size()<700

func level_for(jaw:float,left:float,right:float)->int:
    if not enabled:
        return 0
    if is_independent:
        # Keep the existing jaw channel untouched; deliberately fade the
        # partial lip approximation out at rest and in wide openings.
        return clampi(roundi(LEVELS*smoothstep(.055,.20,jaw)*(1.-smoothstep(.28,.47,jaw))
            *(1.-.55*maxf(left,right))),0,LEVELS)
    return clampi(roundi(LEVELS*(1.-smoothstep(0.,.115,jaw))
        *(1.-smoothstep(0.,.13,maxf(left,right)))),0,LEVELS)

func update(enabled_now:bool, slots:Dictionary)->bool:
    if target==null or original==null:
        return false
    var weights:=PackedFloat32Array()
    for i in DISPLAYED_SHAPES:
        weights.append(target.get_blend_shape_value(i))
    var was_enabled:=enabled
    enabled=enabled_now
    var level:=level_for(weights[slots["jawOpen"]],weights[slots["mouthSmileLeft"]],weights[slots["mouthSmileRight"]])
    if level==applied_level:
        return true
    if level>0 and level!=cached_level:
        var candidate:=corrected(float(level)/LEVELS)
        if candidate==null:
            enabled=was_enabled
            return false
        cached=candidate
        cached_level=level
    # Resource is built and validated first. Swap the one visual reference
    # only, restoring all original channels on the same instance and rig.
    target.mesh=original if level==0 else cached
    for i in DISPLAYED_SHAPES:
        target.set_blend_shape_value(i,weights[i])
    applied_level=level
    return true

func apply_sparse(arrays:Array,factor:float)->Array:
    var vertices:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
    var normals:PackedVector3Array=arrays[Mesh.ARRAY_NORMAL]
    if vertices.size()!=BODY_VERTICES or normals.size()!=BODY_VERTICES:
        return []
    for i in position_indices.size():
        vertices[position_indices[i]]+=position_delta[i]*factor
    for i in normal_indices.size():
        normals[normal_indices[i]]+=normal_delta[i]*factor
    arrays[Mesh.ARRAY_VERTEX]=vertices
    arrays[Mesh.ARRAY_NORMAL]=normals
    return arrays

func corrected(factor:float)->ArrayMesh:
    var geometry:=apply_sparse(original.surface_get_arrays(0),factor)
    var shapes:=original.surface_get_blend_shape_arrays(0)
    if geometry.is_empty() or shapes.size()!=DISPLAYED_SHAPES:
        return null
    var revised:=ArrayMesh.new()
    revised.resource_name=original.resource_name
    revised.blend_shape_mode=original.blend_shape_mode
    for i in DISPLAYED_SHAPES:
        revised.add_blend_shape(original.get_blend_shape_name(i))
        shapes[i]=apply_sparse(shapes[i],factor)
        if shapes[i].is_empty():
            return null
    # Preserve skin arrays, UVs, winding, custom format flags, topology and
    # the exact existing material resource. No donor assets or links survive.
    revised.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,geometry,shapes,
        {},original.surface_get_format(0))
    if not valid_surface(revised,DISPLAYED_SHAPES):
        return null
    revised.surface_set_name(0,original.surface_get_name(0))
    revised.surface_set_material(0,original.surface_get_material(0))
    return revised
