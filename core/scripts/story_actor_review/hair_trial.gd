extends RefCounted
## Only the explicitly selected, exact RGBA atlas can become a volatile
## albedo override. No alternate mesh/skin/resource tree is loaded.
const LEAF := "res://derin-sac-cizgisi-denemesi.png"
const SHA := "2535f2401c7d36535cfad4309e16bc407e52887bf44cf0d87d4518b1dcd514d5"
const BYTES := 3887965
const MATERIAL_NAME := "Derin • düzenlenebilir insan anatomisi.ponytail01"
const EDGE := 2048

var target:MeshInstance3D
var original_mesh:ArrayMesh
var original:StandardMaterial3D
var alternate:StandardMaterial3D
var changed:=false

func source_hair(figure:Node3D)->MeshInstance3D:
    var pending:Array[Node]=[figure]
    var chosen:MeshInstance3D
    while not pending.is_empty():
        var node:Node=pending.pop_back()
        pending.append_array(node.get_children())
        if not node is MeshInstance3D:
            continue
        var item:=node as MeshInstance3D
        if not item.mesh is ArrayMesh or item.mesh.get_surface_count()!=1:
            continue
        var surface:=item.mesh.surface_get_material(0) as StandardMaterial3D
        if surface==null or surface.resource_name!=MATERIAL_NAME:
            continue
        if chosen!=null or item.get_surface_override_material(0)!=null or item.material_override!=null:
            return null
        chosen=item
    return chosen

func prepare(figure:Node3D, exact:PackedByteArray)->bool:
    if target!=null or exact.size()!=BYTES:
        return false
    var sha:=HashingContext.new()
    if sha.start(HashingContext.HASH_SHA256)!=OK or sha.update(exact)!=OK or sha.finish().hex_encode()!=SHA:
        return false
    var item:=source_hair(figure)
    if item==null:
        return false
    var stock:=item.mesh.surface_get_material(0) as StandardMaterial3D
    if stock==null or stock.transparency!=BaseMaterial3D.TRANSPARENCY_ALPHA_DEPTH_PRE_PASS or not stock.albedo_texture:
        return false
    var stock_atlas:=stock.albedo_texture.get_image()
    var atlas:=Image.new()
    if stock_atlas==null or stock_atlas.get_size()!=Vector2i(EDGE,EDGE) or atlas.load_png_from_buffer(exact)!=OK:
        return false
    if atlas.get_size()!=stock_atlas.get_size() or atlas.get_format()!=Image.FORMAT_RGBA8:
        return false
    if stock_atlas.has_mipmaps() and atlas.generate_mipmaps()!=OK:
        return false
    var replacement:=stock.duplicate() as StandardMaterial3D
    if replacement==null:
        return false
    replacement.albedo_texture=ImageTexture.create_from_image(atlas)
    if replacement.albedo_texture==null:
        return false
    target=item
    original_mesh=item.mesh
    original=stock
    alternate=replacement
    return true

func select_variant(use_alternate:bool)->bool:
    if target==null or target.mesh!=original_mesh or target.material_override!=null or original_mesh.surface_get_material(0)!=original:
        return false
    if target.get_surface_override_material(0)!=(alternate if changed else null):
        return false
    if use_alternate!=changed:
        target.set_surface_override_material(0,alternate if use_alternate else null)
        changed=use_alternate
    return true
