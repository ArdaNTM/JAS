extends SceneTree
## Exercise the same selector/portrait button as the local review application.
## Read real vertex colors and morph displacements from loaded skinned meshes.
const LABELS:=["lip-upper","lip-lower","lip-seam"]
const APPROVED:=["kisi-1","kisi-11","kisi-25"]
const SCULPT:="biçimli-dudak-1"
var issues:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(condition:bool,note:String)->void:
    if not condition:
        issues.append(note)
        printerr(note)

func select_role(viewer:Node,role:String)->bool:
    for i:int in viewer.data["locations"].size():
        if role not in viewer.data["locations"][i]["cast"]:
            continue
        viewer.show_location(i)
        var picker:OptionButton=viewer.cast_picker
        for row:int in picker.item_count:
            if picker.get_item_metadata(row)==role:
                picker.select(row)
                picker.item_selected.emit(row)
                return true
    return false

func surface_parts(actor:Node)->Dictionary:
    var parts:Dictionary={}
    for candidate:Node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        var label:String=str(info.get("aura_portrait_part",""))
        if label not in LABELS:
            continue
        need(not parts.has(label),"Dudak örtüsü aynı parçada yinelendi.")
        parts[label]=mesh
    return parts

func colors(mesh:MeshInstance3D,expect:bool,label:String)->int:
    var source:Array=mesh.mesh.surface_get_arrays(0)
    var vertices:PackedVector3Array=source[Mesh.ARRAY_VERTEX]
    var material:=mesh.get_active_material(0) as BaseMaterial3D
    var imported:=mesh.mesh.surface_get_material(0) as BaseMaterial3D
    var override:=mesh.get_surface_override_material(0) as BaseMaterial3D
    need(material!=null and imported!=null,"%s: standart taşınabilir yüzey malzemesi eksik."%label)
    if not expect:
        need(override==null,"%s: onaysız ya da iç yüzeye ayrı pigment malzemesi bağlandı."%label)
        need(source[Mesh.ARRAY_COLOR]==null or source[Mesh.ARRAY_COLOR].size()==0,
            "%s: onaysız ya da iç yüzeye boya karıştı."%label)
        return 0
    var attribute:PackedColorArray=source[Mesh.ARRAY_COLOR] if source[Mesh.ARRAY_COLOR]!=null else PackedColorArray()
    need(attribute.size()==vertices.size() and attribute.size()>=592,
        "%s: gerçek dudak noktalarıyla taşınan renk verileri ayrı düştü."%label)
    need(is_instance_valid(material) and material.vertex_color_use_as_albedo,
        "%s: pigment var ama oyun malzemesinde kullanılmıyor."%label)
    if material!=null and imported!=null:
        need(override==material and imported!=material,
            "%s: pigment yüzeye özel bir kopya yerine paylaşılan malzemeyi değiştirdi."%label)
        need(imported.albedo_color.is_equal_approx(material.albedo_color)
            and is_equal_approx(imported.roughness,material.roughness)
            and is_equal_approx(imported.metallic,material.metallic),
            "%s: pigment bağlanırken onaylı ten parlaklığı veya opaklığı değişti."%label)
    if attribute.is_empty():
        return 0
    var bins:Dictionary={}
    var tr_min:float=1.
    var tr_max:float=0.
    for value:Color in attribute:
        tr_min=minf(tr_min,value.r)
        tr_max=maxf(tr_max,value.r)
        need(absf(value.a-1.)<.003,"%s: pigment saydamlaşıp ağda delik oluşturuyor."%label)
        need(Vector3(value.r,value.g,value.b).is_finite()
            and minf(value.r,minf(value.g,value.b))>=0.
            and maxf(value.r,maxf(value.g,value.b))<=1.,
            "%s: doğrusal pigment güvenli renk aralığını aştı."%label)
        var code:=Vector3i(roundi(value.r*80.),roundi(value.g*80.),roundi(value.b*80.))
        bins[code]=true
    need(bins.size()>=6 and tr_max-tr_min>.015,
        "%s: çok bölgeli gerçek pigment, tek düz renge dönüştü."%label)
    return bins.size()

func inspect(viewer:Node,role:String,approved:bool)->Dictionary:
    need(select_role(viewer,role),"%s: özgün oyuncu seçilemiyor."%role)
    if not viewer.cast_nodes.has(role):
        return {}
    var actor:Node=viewer.cast_nodes[role]
    var transform_before:Transform3D=actor.global_transform
    viewer.portrait.trigger.pressed.emit()
    need(viewer.portrait.close_up,"%s: normal yakın inceleme açılmadı."%role)
    var parts:=surface_parts(actor)
    need(parts.size()==3,"%s: üç ayrı düzenlenebilir dudak ağı yok."%role)
    var observed:Dictionary={}
    for label:String in LABELS:
        if not parts.has(label):
            continue
        var mesh:MeshInstance3D=parts[label]
        var meta:Dictionary=mesh.get_meta("extras",{})
        need((meta.get("aura_lip_contour","")==SCULPT)==approved,"%s: yanlış onay kapsamı."%role)
        need(mesh.skin!=null and mesh.mesh.get_surface_count()==1 and mesh.get_aabb().has_volume(),
            "%s: dudak kabuğu iskeletsiz veya boş."%role)
        var oral:bool=label=="lip-seam" and meta.get("aura_oral_interior","")=="bicimli-agiz-ici-1"
        need(not oral or (approved and meta.get("aura_dialogue_part","")==label and mesh.get_blend_shape_count()==7),
            "%s: onaysız ağız içi taşıdı."%role)
        observed[label]=colors(mesh,approved and (label!="lip-seam" or oral),role+" "+label)
        var grin:=-1
        for i:int in mesh.get_blend_shape_count():
            if str(mesh.mesh.get_blend_shape_name(i))=="Gülümseme":
                grin=i
        need(grin>=0,"%s: karakterin düzenlenebilir gülümsemesi kayboldu."%role)
        if grin>=0:
            var offsets:Array=mesh.mesh.surface_get_blend_shape_arrays(0)
            var morph:PackedVector3Array=offsets[grin][Mesh.ARRAY_VERTEX]
            var base:PackedVector3Array=mesh.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
            var most:float=0.
            var array_mesh:=mesh.mesh as ArrayMesh
            need(array_mesh!=null and morph.size()==base.size(),"%s: düzenlenebilir dudak morfu bozuk."%role)
            if array_mesh!=null and morph.size()==base.size():
                var relative:bool=array_mesh.blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
                for j:int in morph.size():
                    var delta:Vector3=morph[j] if relative else morph[j]-base[j]
                    most=maxf(most,delta.length())
                need(most>.005 and most<.035,"%s: gülümsemenin gerçek yerel yer değiştirmesi sınır dışında."%role)
    viewer.portrait.trigger.pressed.emit()
    need(actor.global_transform.is_equal_approx(transform_before),"%s: portre komutu oyuncuyu oynattı."%role)
    return observed

func capture_material(viewer:Node,folder:String)->void:
    need(DisplayServer.get_name()!="headless","Gerçek Godot piksel denetimi için yerel görüntü gerekiyor.")
    if not issues.is_empty():return
    for overlay:Node in viewer.find_children("*","CanvasLayer",true,false):
        (overlay as CanvasLayer).hide()
    for role:String in ["kisi-3","kisi-20"]:
        need(select_role(viewer,role),"%s: kamera için portre seçilemedi."%role)
        if not issues.is_empty():return
        viewer.portrait.trigger.pressed.emit()
        var actor:Node3D=viewer.cast_nodes[role]
        # The approved fixture intentionally packs many actors into one room.
        # Isolate only the inspected character for the fixed lighting witness;
        # use its actual saved skin meshes, review scene, and material state.
        for foreground:Node in viewer.active_room.find_children("*","VisualInstance3D",true,false):
            if foreground is MeshInstance3D and not actor.is_ancestor_of(foreground):
                (foreground as MeshInstance3D).hide()
        for anim:Node in actor.find_children("*","AnimationPlayer",true,false):
            (anim as AnimationPlayer).pause()
        var parts:=surface_parts(actor)
        need(parts.has("lip-upper") and parts.has("lip-lower"),"Piksel için iki gerçek boyalı yüzey gerekli.")
        if not issues.is_empty():return
        var upper:MeshInstance3D=parts["lip-upper"]
        var lower:MeshInstance3D=parts["lip-lower"]
        var head_center:Vector3=((upper.global_transform*upper.get_aabb()).get_center()+
            (lower.global_transform*lower.get_aabb()).get_center())*.5
        var camera:Camera3D=viewer.camera
        var facing:Vector3=actor.global_basis.z.normalized()
        camera.projection=Camera3D.PROJECTION_ORTHOGONAL
        camera.size=.138
        camera.global_position=head_center+.85*facing
        camera.look_at(head_center)
        var painted:Dictionary={}
        for mesh:MeshInstance3D in [upper,lower]:
            var active:=mesh.get_active_material(0) as BaseMaterial3D
            need(active!=null and active.vertex_color_use_as_albedo,"Kamera onaylı boyayı açamadı.")
            painted[mesh]=active
        if not issues.is_empty():return
        await process_frame
        await RenderingServer.frame_post_draw
        await RenderingServer.frame_post_draw
        var picture:Image=root.get_texture().get_image()
        need(picture!=null and not picture.is_empty(),"Yerel Godot pikseli alınamadı.")
        if not issues.is_empty():return
        picture.convert(Image.FORMAT_RGB8)
        need(picture.save_png(folder.path_join(role+"-pigment.png"))==OK,"Yerel pigment karesi kaydedilemedi.")
        for mesh:MeshInstance3D in painted:
            var muted:BaseMaterial3D=painted[mesh].duplicate()
            muted.vertex_color_use_as_albedo=false
            mesh.set_surface_override_material(0,muted)
        await process_frame
        await RenderingServer.frame_post_draw
        await RenderingServer.frame_post_draw
        picture=root.get_texture().get_image()
        picture.convert(Image.FORMAT_RGB8)
        need(picture.save_png(folder.path_join(role+"-pigment-kapali.png"))==OK,"Yerel ton karşılaştırması kaydedilemedi.")
        for mesh:MeshInstance3D in painted:
            mesh.set_surface_override_material(0,painted[mesh])
        viewer.portrait.trigger.pressed.emit()
        camera.projection=Camera3D.PROJECTION_PERSPECTIVE
        await process_frame

func run()->void:
    need(not DirAccess.dir_exists_absolute("res://incoming"),"İnceleme, kaynak GLB'yi yeniden yüklememeli.")
    var project:=load("res://review.tscn") as PackedScene
    if not project:
        printerr("Gerçek portre inceleme sahnesi eksik.")
        quit(2)
        return
    var viewer:Node=project.instantiate()
    root.add_child(viewer)
    await process_frame
    var args:=OS.get_cmdline_user_args()
    var capture:=args.find("--cek")
    if capture>=0:
        need(capture+1<args.size(),"Piksel denetiminin yeni yerel çıktı dizini gerekli.")
        if issues.is_empty():
            await capture_material(viewer,args[capture+1])
        viewer.free()
        if issues.is_empty():
            print("AURA_LIP_CRAFT_GODOT_PIXELS_OK: iki gerçek sahnede pigment açık/kapalı.")
        quit(0 if issues.is_empty() else 5)
        return
    var full:bool="--tam" in args
    var ids:PackedStringArray=["kisi-1","kisi-2","kisi-3","kisi-11","kisi-18","kisi-20","kisi-25"]
    var carried:Dictionary={}
    for role:String in ids:
        carried[role]=inspect(viewer,role,full or role in APPROVED)
        await process_frame
    viewer.free()
    if issues.is_empty():
        print("AURA_LIP_CRAFT_GODOT_OK: ",JSON.stringify(carried))
    quit(0 if issues.is_empty() else 5)
