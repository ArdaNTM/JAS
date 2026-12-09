extends SceneTree

const TAG:="birlesen-kirpik-cizgisi-1"
const ROLES:=["upper","lower","lash","sclera"]
const WITNESSES:=["kisi-1","kisi-11","kisi-16","kisi-20","kisi-25"]
var issues:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(ok:bool,note:String)->void:
    if not ok:
        issues.append(note)
        printerr(note)

func activate(viewer:Node,role:String)->bool:
    for loc:int in viewer.data["locations"].size():
        if role not in viewer.data["locations"][loc]["cast"]:continue
        viewer.show_location(loc)
        for option:int in viewer.cast_picker.item_count:
            if viewer.cast_picker.get_item_metadata(option)!=role:continue
            viewer.cast_picker.select(option)
            viewer.cast_picker.item_selected.emit(option)
            return true
    return false

func part_pack(actor:Node3D,side:String)->Dictionary:
    var pieces:Dictionary={}
    for node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=node as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_face_side")!=side or info.get("aura_lid_role") not in ROLES:continue
        var role:String=info["aura_lid_role"]
        if pieces.has(role):return {}
        pieces[role]=mesh
    return pieces

func metrics(part:MeshInstance3D,role:String)->Dictionary:
    var original:PackedVector3Array=part.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
    var target:PackedVector3Array=part.mesh.surface_get_blend_shape_arrays(0)[0][Mesh.ARRAY_VERTEX]
    need(original.size()==target.size() and original.size()>60,"Native gerçek kırpma şekli taşınmadı.")
    var out:Dictionary={}
    var relative:bool=(part.mesh as ArrayMesh).blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
    for i in original.size():
        var p:=original[i]
        var revised:=p+target[i] if relative else target[i]
        var key:=roundi(p.x*1000000.)
        var direction:=1. if role=="lower" else -1.
        if not out.has(key) or direction*p.y>direction*out[key][0].y+.0000001 or (
             is_equal_approx(p.y,out[key][0].y) and p.z>out[key][0].z):
            out[key]=[p,revised]
    return out

func check_geometry(pieces:Dictionary)->int:
    var upper:=metrics(pieces["upper"],"upper")
    var lower:=metrics(pieces["lower"],"lower")
    var lash:=metrics(pieces["lash"],"lash")
    var covered:=0
    for key in lash:
        need(upper.has(key) and lower.has(key),"Taşınabilir kırpma kenarları aynı kolonda değil.")
        if not upper.has(key) or not lower.has(key):continue
        var u:Vector3=upper[key][1]
        var l:Vector3=lower[key][1]
        var b:Vector3=lash[key][1]
        need(u.y-l.y<.00003 and u.y-l.y>-.0010 and absf(u.z-l.z)<.00009
            and absf(b.y-u.y)<.00036 and b.z>u.z,"Gerçek native kırpma eşiği ve kirpik teması ayrıştı.")
        covered+=1
    need(covered==21,"Her gözün tam 21 iç kesiti kapanmalı.")
    return covered

func snapshot_meshes(actor:Node3D)->Dictionary:
    var result:Dictionary={}
    for node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=node as MeshInstance3D
        result[mesh.get_path()]=[mesh.visible,mesh.material_override,mesh.skin,mesh.layers]
    return result

func examine(viewer:Node,role:String,approved:bool,expressions:bool)->Dictionary:
    need(activate(viewer,role),"%s: oyuncu seçilemedi."%role)
    if not viewer.cast_nodes.has(role):return {}
    var actor:Node3D=viewer.cast_nodes[role]
    var actor_original:=actor.global_transform
    var raw:=snapshot_meshes(actor)
    var left:=part_pack(actor,"L")
    var right:=part_pack(actor,"R")
    var parts:=left.values()+right.values()
    need(parts.size()==(8 if expressions else 0),"Yalnız kesin seçili kaynakta ikinci kapak hareketleri olmalı.")
    var pocket:Dictionary={}
    for mesh in parts:
        var info:Dictionary=mesh.get_meta("extras",{})
        var stamp:bool=info.get("aura_blink_seal","")==TAG
        var requires_stamp:bool=approved and info.get("aura_lid_role")!="sclera"
        need(stamp==requires_stamp and mesh.skin!=null and mesh.get_blend_shape_count()==3,
            "Kırpma yetkisi, ham kemik veya üç gerçek hedef korunmadı.")
    if approved:
        pocket={"sol":check_geometry(left),"sag":check_geometry(right)}
    viewer.portrait.trigger.pressed.emit()
    var portrait:Node=viewer.portrait
    need(portrait.close_up,"Portre incelemesi açılamadı.")
    if expressions and parts.size()==8:
        portrait.lid_sliders["L"].value=-.82
        portrait.lid_sliders["R"].value=.56
        if role=="kisi-25":portrait.gaze_slider.value=.61
        portrait.sliders["left_eye"].value=.63
        for mesh:MeshInstance3D in left.values():
            need(is_equal_approx(mesh.get_blend_shape_value(0),.63)
                and is_equal_approx(mesh.get_blend_shape_value(1),.82*.37),
                "Yarım kırpma önceki daraltmayı kesintisiz karıştıramadı.")
        portrait.sliders["left_eye"].value=1.
        for mesh:MeshInstance3D in left.values():
            need(is_equal_approx(mesh.get_blend_shape_value(0),1.) and
                mesh.get_blend_shape_value(1)<.001 and mesh.get_blend_shape_value(2)<.001,
                "Tam kırpma diğer açıklık hedeflerini durdurmadı.")
        for mesh:MeshInstance3D in right.values():
            need(mesh.get_blend_shape_value(0)<.001 and is_equal_approx(mesh.get_blend_shape_value(2),.56),
                "Sol kırpma sağ gözü istemeden etkiledi.")
        if role=="kisi-25":
            need(portrait.gaze_bindings.size()==8,"Yatay bakışın gerçek sekiz ağı korunmadı.")
            for mesh:MeshInstance3D in portrait.gaze_bindings:
                need(is_equal_approx(mesh.get_blend_shape_value(1),.61),"Kırpma bakışa yazdı.")
        portrait.sliders["left_eye"].value=0.
        for mesh:MeshInstance3D in left.values():
            need(mesh.get_blend_shape_value(0)<.001 and is_equal_approx(mesh.get_blend_shape_value(1),.82),
                "Göz açılırken bağımsız kısma değeri unutuldu.")
    viewer.portrait.trigger.pressed.emit()
    need(actor.global_transform==actor_original and snapshot_meshes(actor)==raw,
        "Kırpma kaynak katmanını, görünürlüğü, ağı veya konumu değiştirdi.")
    for mesh:MeshInstance3D in parts:
        need(mesh.get_blend_shape_value(0)<.001 and mesh.get_blend_shape_value(1)<.001 and
            mesh.get_blend_shape_value(2)<.001,"Portreden çıkınca kapak hareketi sahneye sızdı.")
    return {"mimik":expressions,"onay":approved,"kesit":pocket}

func photo(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var image:=root.get_texture().get_image()
    need(image!=null and not image.is_empty(),"Gerçek aç/kapa fiziksel kare alınmadı.")
    if image!=null and not image.is_empty():
        image.convert(Image.FORMAT_RGB8)
        need(image.save_png(path)==OK,"Native kırpma doğrulaması görüntüsü yazılamadı.")

func raster(viewer:Node,folder:String,label:String)->void:
    for lay:Node in viewer.find_children("*","CanvasLayer",true,false):
        (lay as CanvasLayer).hide()
    for role:String in ["kisi-11","kisi-25"]:
        need(activate(viewer,role),"Aynı gerçek oynatıcı kırpma görüntüsünde seçilemedi.")
        if not issues.is_empty():return
        viewer.portrait.trigger.pressed.emit()
        var portrait:Node=viewer.portrait
        portrait.studio.views.select(5)
        portrait.studio.views.item_selected.emit(5)
        need(viewer.portrait_detail_frame=="goz","Aynı gerçek göz hizası açılmadı.")
        for sample in [["acik",0.],["ara",.63],["kapali",1.]]:
            portrait.sliders["left_eye"].value=sample[1]
            portrait.sliders["right_eye"].value=sample[1]
            await photo(folder.path_join("%s-%s-%s.png"%[role,sample[0],label]))
        portrait.trigger.pressed.emit()

func run()->void:
    var packed:=load("res://review.tscn") as PackedScene
    if not packed:
        quit(2)
        return
    var viewer:Node=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    need(not DirAccess.dir_exists_absolute("res://incoming"),"Yerel proje kaynak önbelleksiz açılmalı.")
    var args:=OS.get_cmdline_user_args()
    var out:=args.find("--cek")
    if out>=0 and out+2<args.size():
        need(DisplayServer.get_name()!="headless","Gerçek Godot oluşturucu gerekli.")
        if issues.is_empty():await raster(viewer,args[out+1],args[out+2])
        if issues.is_empty():print("AURA_BLINK_CRAFT_GODOT_PIXELS_OK")
        viewer.free()
        quit(0 if issues.is_empty() else 5)
        return
    var report:Dictionary={}
    var all:bool="--hepsi" in args
    var archived:bool="--once" in args
    for role:String in WITNESSES:
        report[role]=examine(viewer,role,not archived and (all or role in ["kisi-1","kisi-11","kisi-25"]),
            all or archived or role!="kisi-20")
        await process_frame
    if issues.is_empty():print("AURA_BLINK_CRAFT_GODOT_OK: ",JSON.stringify(report))
    viewer.free()
    quit(0 if issues.is_empty() else 5)
