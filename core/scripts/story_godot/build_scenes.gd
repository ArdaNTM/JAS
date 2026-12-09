extends SceneTree

const Staging = preload("res://staging.gd")
const Lights = preload("res://practical_lights.gd")
const Bench = preload("res://workbench.gd")
const Rack = preload("res://wall_rack.gd")
const Quest = preload("res://quest_route.gd")
const Gates = preload("res://quest_passages.gd")

var failure := ""
var characters: Dictionary = {}
var character_reports: Array = []
var location_reports: Array = []

func _initialize() -> void:
    var input = JSON.parse_string(FileAccess.get_file_as_string("res://aura-story.json"))
    if not input is Dictionary or not build(input):
        printerr("AURA Godot: ", failure)
        quit(2)
        return
    var report := FileAccess.open("res://godot-aktarim.json", FileAccess.WRITE)
    if report == null:
        printerr("AURA Godot: aktarım raporu yazılamadı.")
        quit(2)
        return
    report.store_string(JSON.stringify({
        "engine": Engine.get_version_info()["string"],
        "manifest_sha256": input["manifest_sha256"],
        "characters": character_reports, "locations": location_reports,
    }, "  ", false) + "\n")
    report.close()
    print("AURA_GODOT_OK: PackedScene dosyaları yazıldı.")
    quit()

func error(message: String) -> bool:
    failure = message
    return false

func load_glb(row: Dictionary) -> Node3D:
    var state := GLTFState.new()
    var importer := GLTFDocument.new()
    if importer.append_from_file("res://incoming/" + row["file"], state) != OK:
        error("GLB içe aktarılamadı: " + row["id"])
        return null
    var imported := importer.generate_scene(state) as Node3D
    if imported == null:
        error("3B sahne oluşturulamadı: " + row["id"])
    return imported

func all_nodes(root_node: Node) -> Array[Node]:
    var queued: Array[Node] = [root_node]
    var nodes: Array[Node] = []
    while not queued.is_empty():
        var node: Node = queued.pop_back()
        nodes.append(node)
        queued.append_array(node.get_children())
    return nodes

func inspect_dialogue(node: Node3D, player: AnimationPlayer, data: Dictionary) -> bool:
    if data.is_empty():
        return not player.has_animation("Diyalog")
    if not player.has_animation("Diyalog"):
        return false
    var lamps:Dictionary={}
    var shapes:={"a":"A · Açık","e":"E · Geniş","i":"İ · Dar","o":"O · Yuvarlak","u":"U · Büzük","m":"M · Dudak kapanışı"}
    for child in all_nodes(node):
        if not child is MeshInstance3D:continue
        var info:Dictionary=child.get_meta("extras",{})
        var part:String=str(info.get("aura_dialogue_part",""))
        if part=="":continue
        if lamps.has(part) or not part in ["lip-upper","lip-lower","lip-seam"]:return false
        var mesh:=child as MeshInstance3D
        var ids:Dictionary={}
        for i in mesh.get_blend_shape_count():
            var label:=str(mesh.mesh.get_blend_shape_name(i))
            var pose=shapes.find_key(label)
            if pose!=null:ids[pose]=i
        if ids.size()!=shapes.size():return false
        lamps[part]=[mesh,ids]
    if lamps.size()!=3:return false
    var frames:Array=data["kareler"]
    var length:=float(frames.back()["kare"]-1.)/24.
    var clip:=player.get_animation("Diyalog")
    if absf(clip.length-length)>.001:return false
    player.play("Diyalog")
    for frame in frames:
        var time:float=float(frame["kare"]-1.)/24.
        player.seek(time,true)
        for binding in lamps.values():
            var mesh:MeshInstance3D=binding[0]
            var ids:Dictionary=binding[1]
            for pose in ids:
                var expected:=1. if frame["agiz"]==pose else 0.
                if absf(mesh.get_blend_shape_value(ids[pose])-expected)>.005:return false
    player.stop()
    return true

func inspect_haircraft(node: Node3D, data: Dictionary) -> bool:
    var count:=0
    var clusters:=0
    var zones:Dictionary={}
    var tones:Dictionary={}
    for child in all_nodes(node):
        if not child is MeshInstance3D:continue
        var item:=child as MeshInstance3D
        var info:Dictionary=item.get_meta("extras",{})
        if info.get("aura_portrait_part")!="hair-lock":continue
        if data.is_empty() or not item.skin or not item.mesh or item.mesh.get_surface_count()!=1:
            return false
        var zone:=str(info.get("aura_haircraft_zone",""))
        var tone:=int(info.get("aura_haircraft_tone",-1))
        var amount:=int(info.get("aura_haircraft_count",0))
        var arrays:=item.mesh.surface_get_arrays(0)
        if (not zone in ["tepe","sol","sag","ense"] or tone<0 or tone>2 or amount<=0 or
            arrays[Mesh.ARRAY_INDEX].size()!=amount*3*int(data["yuzler"])):
            return false
        var paint:=item.mesh.surface_get_material(0) as StandardMaterial3D
        if not paint or absf(paint.roughness-[.77,.66,.59][tone])>.005:
            return false
        zones[zone]=true
        tones[tone]=true
        clusters+=1
        count+=amount
    if data.is_empty():return clusters==0
    return count==int(data["adet"]) and clusters==int(data["aglar"]) and zones.size()==4 and tones.size()==3

func inspect_iris(node: Node3D, expected: bool) -> bool:
    var sides:Dictionary={}
    for child in all_nodes(node):
        if not child is MeshInstance3D:continue
        var item:=child as MeshInstance3D
        var extras:Dictionary=item.get_meta("extras",{})
        if extras.get("aura_portrait_part")!="iris" or extras.get("aura_iris_detail")!="radial-pigment-1":continue
        var side:=str(extras.get("aura_face_side",""))
        if (not expected or not side in ["L","R"] or sides.has(side) or not item.skin or
            not item.mesh or item.mesh.get_surface_count()!=1
            or item.get_blend_shape_count()!=(3 if extras.get("aura_eye_gaze")=="yatay-bakis-1" else 1)
            or item.mesh.get_blend_shape_name(0)!="Göz kapama"):
            return false
        var material:=item.mesh.surface_get_material(0) as BaseMaterial3D
        if not material or absf(material.roughness-.36)>.002:
            return false
        var arrays:=item.mesh.surface_get_arrays(0)
        var colors:PackedColorArray=arrays[Mesh.ARRAY_COLOR]
        if colors.size()!=1730 or arrays[Mesh.ARRAY_INDEX].size()!=10368:
            return false
        var granularity:Dictionary={}
        var low:=Vector3.ONE
        var high:=Vector3.ZERO
        for color in colors:
            granularity[color]=true
            var rgb:=Vector3(color.r,color.g,color.b)
            low=low.min(rgb);high=high.max(rgb)
        # Godot's internal surface quantizes vertex RGB, independently of
        # the 32-bit portable buffer. Ensure actual contrast survives.
        var span:=high-low
        if granularity.size()<24 or span.x+span.y+span.z<.035:return false
        # The importer preserves COLOR_0 but some Godot builds leave the
        # material's albedo toggle off. Make the reviewed surface explicit.
        var painted:=material.duplicate() as StandardMaterial3D
        if not painted:return false
        painted.vertex_color_use_as_albedo=true
        item.set_surface_override_material(0,painted)
        sides[side]=true
    return sides.size()==(2 if expected else 0)

func inspect_face_craft(node: Node3D, expected: bool) -> bool:
    var count:=0
    for child in all_nodes(node):
        if not child is MeshInstance3D:continue
        var item:=child as MeshInstance3D
        var extras:Dictionary=item.get_meta("extras",{})
        if extras.get("aura_face_craft")!="ten-mimik-1":continue
        count+=1
        if (count>1 or not expected or extras.get("aura_portrait_part")!="face" or not item.skin
            or not item.mesh or item.mesh.get_surface_count()!=1 or item.get_blend_shape_count()!=3
            or item.mesh.get_blend_shape_name(0)!="Gülümseme"
            or item.mesh.get_blend_shape_name(1)!="Yanak kaldırma"
            or item.mesh.get_blend_shape_name(2)!="Çene gerilimi"):
            return false
        var material:=item.mesh.surface_get_material(0) as StandardMaterial3D
        if not material or absf(material.roughness-.60)>.001 or material.metallic>.001:
            return false
        var arrays:=item.mesh.surface_get_arrays(0)
        var colors:PackedColorArray=arrays[Mesh.ARRAY_COLOR]
        if colors.size()!=arrays[Mesh.ARRAY_VERTEX].size() or colors.size()<700 or colors.size()>1200:
            return false
        var tones:Dictionary={}
        var lo:=1.
        var hi:=0.
        for color in colors:
            tones[color]=true
            lo=minf(lo,color.r)
            hi=maxf(hi,color.r)
        if tones.size()<24 or hi-lo<.032:return false
        var painted:=material.duplicate() as StandardMaterial3D
        if not painted:return false
        painted.vertex_color_use_as_albedo=true
        item.set_surface_override_material(0,painted)
    return count==(1 if expected else 0)

func bind_lip_pigment(node: Node3D, face_craft: bool, authored_dialogue: bool) -> bool:
    # Old authorized packages are still readable. New contours identify the
    # actual lip parts; do not enable vertex-color painting on any other mesh.
    var contours:Dictionary={}
    var paints:Dictionary={}
    var painted_chamber:bool=false
    for child in all_nodes(node):
        if not child is MeshInstance3D:continue
        var item:=child as MeshInstance3D
        var extras:Dictionary=item.get_meta("extras",{})
        if not extras.has("aura_lip_contour"):
            if extras.has("aura_oral_interior"):return false
            continue
        var part:=str(extras.get("aura_portrait_part",""))
        if (not face_craft or extras["aura_lip_contour"]!="biçimli-dudak-1"
            or part not in ["lip-upper","lip-lower","lip-seam"] or contours.has(part)
            or not item.skin or not item.mesh or item.mesh.get_surface_count()!=1
            or item.get_blend_shape_count()<1 or item.mesh.get_blend_shape_name(0)!="Gülümseme"):
            return false
        contours[part]=true
        var arrays:=item.mesh.surface_get_arrays(0)
        var vertices:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
        var raw=arrays[Mesh.ARRAY_COLOR]
        if extras.has("aura_oral_interior") and part!="lip-seam":
            return false
        if part=="lip-seam" and not extras.has("aura_oral_interior"):
            if vertices.size()<148 or vertices.size()>350 or (raw!=null and raw.size()!=0):
                return false
            continue
        if part=="lip-seam":
            if (not authored_dialogue or extras.get("aura_dialogue_part")!="lip-seam"
                or extras.get("aura_oral_interior")!="bicimli-agiz-ici-1" or item.get_blend_shape_count()!=7):
                return false
            painted_chamber=true
        var material:=item.mesh.surface_get_material(0) as StandardMaterial3D
        var roughness:float=.68 if part=="lip-upper" else (.61 if part=="lip-lower" else .83)
        if not material or absf(material.roughness-roughness)>.005 or material.metallic>.002:
            return false
        var min_count:int=850 if part=="lip-seam" else 592
        var max_count:int=1900 if part=="lip-seam" else 1200
        if raw==null or vertices.size()<min_count or vertices.size()>max_count or raw.size()!=vertices.size():
            return false
        var colors:PackedColorArray=raw
        var granularity:Dictionary={}
        var lo:=Vector3.ONE
        var hi:=Vector3.ZERO
        for color in colors:
            if not Vector4(color.r,color.g,color.b,color.a).is_finite() or absf(color.a-1.)>.005:
                return false
            var rgb:=Vector3(color.r,color.g,color.b)
            # Authored GLB VEC4 colors are normalized linear reflectance.
            # HDR/negative values are not a valid additional lip finish.
            if minf(rgb.x,minf(rgb.y,rgb.z))<0. or maxf(rgb.x,maxf(rgb.y,rgb.z))>1.:
                return false
            lo=lo.min(rgb)
            hi=hi.max(rgb)
            granularity[color]=true
        var span:=hi-lo
        if granularity.size()<8 or span.x+span.y+span.z<.028:
            return false
        if part=="lip-seam" and (granularity.size()<24 or span.x+span.y+span.z<.28):
            return false
        var paint:=material.duplicate() as StandardMaterial3D
        if not paint:return false
        paint.vertex_color_use_as_albedo=true
        paints[item]=paint
    if contours.is_empty():return true
    if contours.size()!=3 or paints.size()!=(3 if painted_chamber else 2):return false
    # Commit only after the two lips and the authorized seam all passed. Never mutate the material also held by an imported source mesh.
    for item:MeshInstance3D in paints:
        item.set_surface_override_material(0,paints[item])
    return true

func bind_brow_pigment(node: Node3D, face_craft: bool, brow_expression: bool) -> bool:
    # Preserve old brow material in archived or single-scope sources.
    # Completed validation of both real surfaces precedes either override.
    var sides:Dictionary={}
    var paints:Dictionary={}
    for child in all_nodes(node):
        var extras:Dictionary=child.get_meta("extras",{})
        if not extras.has("aura_brow_contour"):continue
        var side:=str(extras.get("aura_face_side",""))
        if (not face_craft or not brow_expression or not child is MeshInstance3D or side not in ["L","R"]
            or sides.has(side) or extras.get("aura_brow_contour")!="yerlesik-kas-lifi-1"
            or extras.get("aura_brow_expression")!="kas-kavis-1" or extras.get("aura_portrait_part")!="brow"):
            return false
        var piece:=child as MeshInstance3D
        if not piece.skin or not piece.mesh or piece.mesh.get_surface_count()!=1 or piece.get_blend_shape_count()!=3:
            return false
        var material:=piece.mesh.surface_get_material(0) as StandardMaterial3D
        if not material or absf(material.roughness-.74)>.005 or material.metallic>.002:
            return false
        var arrays:=piece.mesh.surface_get_arrays(0)
        var vertices:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
        var raw=arrays[Mesh.ARRAY_COLOR]
        if raw==null or vertices.size()<518 or vertices.size()>780 or raw.size()!=vertices.size():return false
        var colors:PackedColorArray=raw
        var tones:Dictionary={}
        for color:Color in colors:
            if not Vector4(color.r,color.g,color.b,color.a).is_finite() or absf(color.a-1.)>.005:
                return false
            if minf(color.r,minf(color.g,color.b))<0. or maxf(color.r,maxf(color.g,color.b))>1.:
                return false
            tones[color]=true
        if tones.size()<16:return false
        var paint:=material.duplicate() as StandardMaterial3D
        if paint==null:return false
        paint.vertex_color_use_as_albedo=true
        paints[piece]=paint
        sides[side]=true
    if not sides.is_empty() and sides.size()!=2:return false
    for piece:MeshInstance3D in paints:
        piece.set_surface_override_material(0,paints[piece])
    return true

func bind_neck_pigment(node: Node3D, approved: bool) -> bool:
    var marked:MeshInstance3D
    for child in all_nodes(node):
        var extras:Dictionary=child.get_meta("extras",{})
        if not extras.has("aura_neck_relief"):continue
        if marked!=null or not approved or not child is MeshInstance3D: return false
        if extras.get("aura_neck_relief")!="boyun-gecisi-1" or extras.get("aura_portrait_part")!="neck":return false
        marked=child as MeshInstance3D
    if marked==null:return true
    if not marked.skin or not marked.mesh or marked.mesh.get_surface_count()!=1 or marked.get_blend_shape_count()!=0:
        return false
    var material:=marked.mesh.surface_get_material(0) as StandardMaterial3D
    if not material or absf(material.roughness-.65)>.005 or material.metallic>.002:return false
    var arrays:=marked.mesh.surface_get_arrays(0)
    var vertices:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
    var raw=arrays[Mesh.ARRAY_COLOR]
    if raw==null or vertices.size()<322 or vertices.size()>550 or raw.size()!=vertices.size():return false
    var colors:PackedColorArray=raw
    var palette:Dictionary={}
    for color:Color in colors:
        if not Vector4(color.r,color.g,color.b,color.a).is_finite() or absf(color.a-1.)>.005:
            return false
        if minf(color.r,minf(color.g,color.b))<0. or maxf(color.r,maxf(color.g,color.b))>1.:
            return false
        palette[color]=true
    if palette.size()<14:return false
    var paint:=material.duplicate() as StandardMaterial3D
    if not paint:return false
    paint.vertex_color_use_as_albedo=true
    marked.set_surface_override_material(0,paint)
    return true

func bind_lid_pigment(node: Node3D, face_craft: bool, expression: bool) -> bool:
    # Preserve untagged and archived characters. A new complete pair only
    # enables actual imported opaque pigments on its four fitted eyelids.
    var sides:Dictionary={}
    var paints:Dictionary={}
    for child in all_nodes(node):
        if not child is MeshInstance3D:continue
        var item:=child as MeshInstance3D
        var extras:Dictionary=item.get_meta("extras",{})
        if not extras.has("aura_lid_contour"):
            if extras.has("aura_lid_contour_region"):return false
            continue
        var side:=str(extras.get("aura_face_side",""))
        var region:=str(extras.get("aura_lid_contour_region",""))
        var key:=side+"-"+region
        if (not face_craft or extras["aura_lid_contour"]!="bicimli-goz-kapagi-1"
            or extras.get("aura_portrait_part")!="lid" or side not in ["L","R"]
            or region not in ["ust","alt"] or sides.has(key)
            or not item.skin or not item.mesh or item.mesh.get_surface_count()!=1
            or item.get_blend_shape_count()!=(3 if expression else 1)
            or item.mesh.get_blend_shape_name(0)!="Göz kapama"):
            return false
        if expression:
            var expected_role:="upper" if region=="ust" else "lower"
            if (extras.get("aura_lid_role")!=expected_role or item.mesh.get_blend_shape_name(1)!="Göz kısma"
                or item.mesh.get_blend_shape_name(2)!="Gözü geniş açma"):return false
        var material:=item.mesh.surface_get_material(0) as StandardMaterial3D
        var roughness:float=.71 if region=="ust" else .74
        if not material or absf(material.roughness-roughness)>.005 or material.metallic>.002:
            return false
        var arrays:=item.mesh.surface_get_arrays(0)
        var vertices:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
        var raw=arrays[Mesh.ARRAY_COLOR]
        if raw==null or vertices.size()<500 or vertices.size()>900 or raw.size()!=vertices.size():
            return false
        var tones:Dictionary={}
        var lo:=Vector3.ONE
        var hi:=Vector3.ZERO
        var colors:PackedColorArray=raw
        for color in colors:
            var rgba:=Vector4(color.r,color.g,color.b,color.a)
            var rgb:=Vector3(color.r,color.g,color.b)
            if (not rgba.is_finite() or absf(color.a-1.)>.005 or minf(rgb.x,minf(rgb.y,rgb.z))<0.
                or maxf(rgb.x,maxf(rgb.y,rgb.z))>1.):
                return false
            tones[color]=true
            lo=lo.min(rgb)
            hi=hi.max(rgb)
        var span:=hi-lo
        if tones.size()<10 or span.x+span.y+span.z<.026:return false
        var paint:=material.duplicate() as StandardMaterial3D
        if not paint:return false
        paint.vertex_color_use_as_albedo=true
        paints[item]=paint
        sides[key]=true
    if sides.is_empty():return true
    if sides.size()!=4 or paints.size()!=4:return false
    for item:MeshInstance3D in paints:
        item.set_surface_override_material(0,paints[item])
    return true

func inspect_character(node: Node3D, row: Dictionary) -> Dictionary:
    var skeleton: Skeleton3D = null
    var player: AnimationPlayer = null
    var rig_count := 0
    var objects := 0
    var accessories := 0
    var blend_shapes := 0
    for child in all_nodes(node):
        var extras: Dictionary = child.get_meta("extras", {})
        if extras.get("aura_story_id") == row["id"] and extras.get("aura_location_id") == row["location"]:
            rig_count += 1
        if extras.get("aura_accessory_id") == row["accessory"] and child is MeshInstance3D and child.skin != null:
            accessories += 1
        if child is Skeleton3D:
            if skeleton != null:
                return {}
            skeleton = child
        if child is AnimationPlayer:
            if player != null:
                return {}
            player = child
        if child is MeshInstance3D and child.mesh != null:
            objects += 1
            if extras.get("aura_portrait_part") == "face":
                blend_shapes += child.get_blend_shape_count()
    if (skeleton == null or skeleton.get_bone_count() != int(row["bones"]) or player == null
        or rig_count != 1 or accessories < 1 or objects < 8 or blend_shapes < 1):
        return {}
    var clips: Array = []
    for clip in row["clips"]:
        if not player.has_animation(clip):
            return {}
        var animation: Animation = player.get_animation(clip)
        if animation.length <= 0.1 or animation.get_track_count() == 0:
            return {}
        clips.append(clip)
    if not inspect_face_craft(node,row.get("face_craft","")=="ten-mimik-1"):
        return {}
    if not bind_lip_pigment(node,row.get("face_craft","")=="ten-mimik-1",not row.get("dialogue",{}).is_empty()):
        return {}
    if not bind_brow_pigment(node,row.get("face_craft","")=="ten-mimik-1",row.get("brow_expression",false)):
        return {}
    if not preload("res://ear_pigment.gd").bind(node,row.get("face_craft","")=="ten-mimik-1"):
        return {}
    if not bind_neck_pigment(node,row.get("face_craft","")=="ten-mimik-1"):
        return {}
    if not bind_lid_pigment(node,row.get("face_craft","")=="ten-mimik-1",row.get("lid_expression",false)):
        return {}
    if not inspect_iris(node,row.get("iris_detail",false)):
        return {}
    if not inspect_haircraft(node,row.get("haircraft",{})) or not inspect_dialogue(node,player,row.get("dialogue",{})):
        return {}
    return {
        "id": row["id"], "source_sha256": row["sha256"], "bones": skeleton.get_bone_count(),
        "clips": clips, "meshes": objects, "skinned_accessories": accessories, "face_morphs": blend_shapes,
    }

func save_scene(node: Node, path: String) -> PackedScene:
    var packed := PackedScene.new()
    if packed.pack(node) != OK:
        error("Düzenlenebilir sahne hazırlanamadı: " + path)
        return null
    if ResourceSaver.save(packed, path) != OK:
        error("Sahne kaydedilemedi: " + path)
        return null
    # ResourceSaver may not set the path on the resource passed to it.
    return ResourceLoader.load(path, "PackedScene", ResourceLoader.CACHE_MODE_IGNORE) as PackedScene

# Packed art remains editable; approved wall trim must survive import as four
# original material values on its own MeshInstance3D, never a collider or script.
func inspect_station_trim(root_node: Node3D, row: Dictionary) -> bool:
    var reviewed: Dictionary = row.get("station_trim", {})
    var expected: Dictionary = reviewed.get("parcalar", {})
    var seen: Dictionary = {}
    for child in all_nodes(root_node):
        var extras: Dictionary = child.get_meta("extras", {})
        if not extras.has("aura_station_trim_approval") and not extras.has("aura_station_trim_part"):
            continue
        var key: String = extras.get("aura_station_trim_part", "")
        if not child is MeshInstance3D or not expected.has(key) or seen.has(key) or child.get_child_count()!=0:
            return false
        if extras.get("aura_station_trim_approval","")!=reviewed.get("sha256"):
            return false
        var expected_part: Dictionary = expected[key]
        var position: Array = expected_part["konum"]
        var wanted := Vector3(position[0],position[1],position[2])
        if child.position.distance_to(wanted)>.0001 or child.mesh==null or child.mesh.get_surface_count()!=1:
            return false
        var material: Material = child.mesh.surface_get_material(0)
        if not material is StandardMaterial3D or material.albedo_texture!=null:
            return false
        var color: Array = expected_part["renk"]
        var pbr: Array = expected_part["pbr"]
        # Godot exposes the glTF linear base color here as sRGB.
        var rgb: Color = material.albedo_color.srgb_to_linear()
        if Vector3(rgb.r,rgb.g,rgb.b).distance_to(Vector3(color[0],color[1],color[2]))>.001:
            return false
        if absf(material.roughness-pbr[0])>.001 or absf(material.metallic-pbr[1])>.001:
            return false
        seen[key]=true
    return seen.size()==expected.size()

func pack_location(row: Dictionary) -> bool:
    var node := load_glb(row)
    if node == null:
        return false
    if not inspect_station_trim(node,row):
        node.free()
        return error("Onaylı peron kaplaması Godot içinde değişti: " + row["id"])
    var staged_view:=Staging.inspect(node,row)
    if staged_view.is_empty():
        node.free()
        return error("Mizansen yerleşimi veya kamera Godot içinde değişti: " + row["id"])
    var practical:=Lights.inspect(node,row,false)
    if practical.is_empty():
        node.free()
        return error("Düzenlenebilir yerel lamba montajı doğrulanamadı: " + row["id"])
    Lights.mount(node,practical)
    if Bench.inspect(node,row).is_empty():
        node.free()
        return error("Düzenlenebilir tezgâh ve çekmeceler doğrulanamadı: " + row["id"])
    if Rack.inspect(node,row).is_empty():
        node.free()
        return error("Düzenlenebilir duvar rafı doğrulanamadı: " + row["id"])
    if Quest.inspect(node,row).is_empty() or Gates.inspect(node,row).is_empty():
        node.free()
        return error("Onaylı yerel görev işareti doğrulanamadı: " + row["id"])
    var markers: Dictionary = {}
    var meshes := 0
    var textures := 0
    for child in all_nodes(node):
        var extra: Dictionary = child.get_meta("extras", {})
        if extra.has("aura_character_id"):
            var key: String = extra["aura_character_id"]
            if markers.has(key) or not child is Node3D:
                node.free()
                return error("Başlangıç işareti yineleniyor: " + key)
            markers[key] = child
        if child is MeshInstance3D and child.mesh != null:
            meshes += 1
            for i in child.mesh.get_surface_count():
                var mat: Material = child.mesh.surface_get_material(i)
                if mat is StandardMaterial3D and mat.albedo_texture != null:
                    textures += 1
    if meshes < 6 or markers.size() != row["cast"].size() or (row["textured"] and textures == 0):
        node.free()
        return error("Mekân geometri, doku veya başlangıç sayısı değişti: " + row["id"])
    for key in row["cast"]:
        if not markers.has(key) or not characters.has(key):
            node.free()
            return error("Mekânda karakter bağlantısı eksik: " + key)
        var marker: Node3D = markers[key]
        var person := (characters[key] as PackedScene).instantiate() as Node3D
        person.name = "Karakter_" + key
        person.set_meta("aura_spawned_character", key)
        marker.add_child(person)
        person.owner = node
    for shot in staged_view.get("shots",[]):
        Staging.stage_camera(node,shot)
    var path: String = "res://mekanlar/" + row.get("scene_id",row["id"]) + ".tscn"
    var saved := save_scene(node, path)
    node.free()
    if saved == null:
        return error("Mekân sahnesi yeniden yüklenemedi: " + path)
    location_reports.append({
        "id": row["id"], "source_sha256": row["sha256"], "cast_count": markers.size(),
        "mesh_count": meshes, "textured_surfaces": textures,
    })
    if row.has("scene_id"):location_reports.back()["scene_id"]=row["scene_id"]
    return true

func build(input: Dictionary) -> bool:
    for folder in ["karakterler", "mekanlar"]:
        if DirAccess.make_dir_absolute("res://" + folder) != OK:
            return error("Proje klasörü oluşturulamadı: " + folder)
    for row in input["characters"]:
        var node := load_glb(row)
        if node == null:
            return false
        var check := inspect_character(node, row)
        if check.is_empty():
            node.free()
            return error("İskelet, klipler, yüz şekli veya aksesuar korunmadı: " + row["id"])
        var path: String = "res://karakterler/" + row["id"] + ".tscn"
        var saved := save_scene(node, path)
        node.free()
        if saved == null:
            return error("Karakter sahnesi yeniden yüklenemedi: " + path)
        characters[row["id"]] = saved
        character_reports.append(check)
    for row in input["locations"]:
        if not pack_location(row):
            return false
    return true
