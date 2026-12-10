extends RefCounted
## One inactive, explicitly selected optics alternative in the existing scene.
## The GLB cannot supply any script, shader or external resource to this viewer.
const LEAF := "res://derin-goz-denemesi.glb"
const SHA := "1564fa0b8f28a6a31dbbbfc6a520f7331418ec5fa7424b1a343b62737fa268d9"
const BYTES := 31377704
const BASE_MATERIAL := "Derin • düzenlenebilir insan anatomisi.high-poly"
const IRIS_MATERIAL := "Derin • düzenlenebilir iris stroma"
const SHELL_MATERIAL := "AURA_CORNEA_COMPAT_OPT_IN"
var target:MeshInstance3D
var original:ArrayMesh
var alternate:ArrayMesh
var changed:=false

func get_material(mesh:MeshInstance3D, surface:int)->StandardMaterial3D:
    if not mesh.mesh is ArrayMesh or surface>=mesh.mesh.get_surface_count():
        return null
    return mesh.mesh.surface_get_material(surface) as StandardMaterial3D

func eye_of(actor:Node3D, label:String)->MeshInstance3D:
    var pending:Array[Node]=[actor]
    var selected:MeshInstance3D
    var i:=0
    var meshes:=0
    var rigs:=0
    while i<pending.size():
        var node:=pending[i]
        i+=1
        pending.append_array(node.get_children())
        if node.get_script()!=null or node is AnimationPlayer:
            return null
        if node is Skeleton3D:
            rigs+=1
            if (node as Skeleton3D).get_bone_count()!=53:
                return null
        if node is MeshInstance3D:
            meshes+=1
            var candidate:=node as MeshInstance3D
            var mat:=get_material(candidate,0)
            if mat!=null and mat.resource_name==label:
                if selected!=null or candidate.get_blend_shape_count()!=0:
                    return null
                selected=candidate
    return selected if meshes==9 and rigs==1 else null

func same_bind(a:MeshInstance3D,b:MeshInstance3D)->bool:
    if a==null or b==null or a.name!=b.name or a.skeleton!=b.skeleton or a.transform!=b.transform:
        return false
    if a.skin==null or b.skin==null or a.skin.get_bind_count()!=53 or b.skin.get_bind_count()!=53:
        return false
    for i in a.skin.get_bind_count():
        if a.skin.get_bind_name(i)!=b.skin.get_bind_name(i) or a.skin.get_bind_bone(i)!=b.skin.get_bind_bone(i) or a.skin.get_bind_pose(i)!=b.skin.get_bind_pose(i):
            return false
    return true

func passive(loaded:MeshInstance3D)->bool:
    if loaded==null or loaded.mesh.get_surface_count()!=2:
        return false
    var tissue:=get_material(loaded,0)
    var shell:=get_material(loaded,1)
    if tissue==null or shell==null or tissue.resource_name!=IRIS_MATERIAL or shell.resource_name!=SHELL_MATERIAL:
        return false
    if tissue.transparency!=BaseMaterial3D.TRANSPARENCY_DISABLED or not tissue.albedo_texture or not tissue.normal_texture or not tissue.roughness_texture:
        return false
    if shell.transparency==BaseMaterial3D.TRANSPARENCY_DISABLED or not is_zero_approx(shell.albedo_color.a) or shell.refraction_enabled:
        return false
    var inner:=loaded.mesh.surface_get_arrays(0)
    var outer:=loaded.mesh.surface_get_arrays(1)
    return inner[Mesh.ARRAY_INDEX].size()==3180 and outer[Mesh.ARRAY_INDEX].size()==2940

func prepare(figure:Node3D, exact_bytes:PackedByteArray)->bool:
    if target!=null or exact_bytes.size()!=BYTES:
        return false
    var hash:=HashingContext.new()
    if hash.start(HashingContext.HASH_SHA256)!=OK or hash.update(exact_bytes)!=OK or hash.finish().hex_encode()!=SHA:
        return false
    var track:=eye_of(figure,BASE_MATERIAL)
    if track==null or track.mesh.get_surface_count()!=1:
        return false
    var doc:=GLTFDocument.new()
    var state:=GLTFState.new()
    if doc.append_from_buffer(exact_bytes,"",state)!=OK:
        return false
    # This optional import is never put in the visible world. Only its
    # verified eye-mesh resource is retained; the original active rig stays.
    var detached:=doc.generate_scene(state) as Node3D
    if detached==null:
        return false
    var eye:=eye_of(detached,IRIS_MATERIAL)
    if not same_bind(track,eye) or not passive(eye) or not track.mesh.get_aabb().is_equal_approx(eye.mesh.get_aabb()):
        detached.free()
        return false
    target=track
    original=track.mesh
    alternate=eye.mesh
    detached.free()
    return alternate!=null

func select_variant(use_alternate:bool)->bool:
    if target==null or original==null or alternate==null:
        return false
    if target.mesh!=(alternate if changed else original):
        return false
    if changed==use_alternate:
        return true
    target.mesh=alternate if use_alternate else original
    changed=use_alternate
    return true
