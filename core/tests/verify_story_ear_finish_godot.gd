extends SceneTree
# Diagnostic emissive IDs are temporarily applied only after the actual
# viewport PBR image is captured, then restored exactly.
const TAG := "aura_ear_sculpt"
const STAMP := "kulak-kikirdak-1"
const IRIS_TAG := "aura_iris_ring_attachment"
const IRIS_STAMP := "cevreye-oturan-iris-1"
var trouble: Array[String] = []

func _initialize()->void:
    run.call_deferred()

func need(value:bool,message:String)->bool:
    if not value:
        trouble.append(message)
        printerr(message)
    return value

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

func view_select(studio:Node,id:int)->bool:
    for position in studio.views.item_count:
        if studio.views.get_item_id(position)!=id:continue
        studio.views.select(position)
        studio.views.item_selected.emit(position)
        return true
    return false

func photo(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var image:=root.get_texture().get_image()
    if need(image!=null and not image.is_empty(),"Gerçek hareketli kapak görüntüsü alınamadı."):
        image.convert(Image.FORMAT_RGB8)
        need(image.save_png(path)==OK,"Native kapak kanıtı yazılamadı.")

func recolored(mesh:MeshInstance3D,color:Color)->void:
    var key:=StandardMaterial3D.new()
    key.albedo_color=color
    key.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED
    mesh.material_override=key

func optics(actor:Node3D,expected:bool)->Dictionary:
    var parts:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        var part:=String(info.get("aura_portrait_part",""))
        if part not in ["iris","iris-edge","pupil"]:continue
        var side:=String(info.get("aura_face_side",""))
        need(side in ["L","R"],"Gerçek göz farklı tarafa taşındı.")
        need((info.get(TAG,"")==STAMP)==(part=="pupil" and expected)
            and (info.get(IRIS_TAG,"")==IRIS_STAMP)==(part=="iris" and expected),"Onay dışı optik kaynak verisi değişti.")
        need(mesh.skin!=null and mesh.get_blend_shape_count() in [1,3],"Göz optiği gerçek iskelet veya kırpmayı kaybetti.")
        need(mesh.mesh.get_surface_count()==1,"Göz yüzeyi düzenlenebilir yerel ağ değil.")
        var material:=mesh.mesh.surface_get_material(0) as BaseMaterial3D
        if need(material!=null,"Gerçek PBR göz malzemesi kayboldu."):
            need(absf(material.roughness-(.36 if part=="iris" else (.24 if part=="pupil" else .47)))<.002,
                "Fiziksel göz bebeği veya iris PBR malzemesi değişti.")
        parts[side+"-"+part]=mesh
    need(parts.size()==6,"İki farklı iris ve iki farklı göz bebeği gerekli.")
    return parts

func pair(actor:Node3D)->Dictionary:
    var parts:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get(TAG)==STAMP:
            parts[String(info.get("aura_face_side",""))]=mesh
    return parts

func pbr(material:Material)->Array:
    var item:=material as StandardMaterial3D
    if not item:return []
    return [item.albedo_color,item.roughness,item.metallic,item.transparency,item.shading_mode,item.vertex_color_use_as_albedo]

func raw_snapshot(actor:Node3D)->Dictionary:
    var result:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var piece:=candidate as MeshInstance3D
        if not piece.mesh:continue
        var info:Dictionary=piece.get_meta("extras",{})
        var blocks:Array=[]
        for i in piece.mesh.get_surface_count():
            var source:=piece.mesh.surface_get_arrays(i)
            var morphs:=piece.mesh.surface_get_blend_shape_arrays(i)
            var packed:=var_to_bytes([source,morphs])
            var context:=HashingContext.new()
            context.start(HashingContext.HASH_SHA256)
            context.update(packed)
            var clean:=piece.mesh.surface_get_material(i)
            blocks.append([context.finish().hex_encode(),pbr(clean),
                           pbr(piece.get_surface_override_material(i)) if info.get(TAG)!=STAMP else []])
        result[String(actor.get_path_to(piece))]=[blocks,String(piece.skeleton),piece.transform]
    return result

func prove_material(ears:Dictionary,expected:bool)->bool:
    if not need(ears.has("L") and ears.has("R") and ears.size()==2,"İki başa bağlı özgün kulak gerekli."):return false
    for side in ["L","R"]:
        var part:MeshInstance3D=ears[side]
        var clean:=part.mesh.surface_get_material(0) as StandardMaterial3D
        var active:=part.get_surface_override_material(0) as StandardMaterial3D
        var effective:=active if active else clean
        if not need(clean!=null and effective!=null,"Düzenlenebilir yerel kulak malzemesi yok."):return false
        var arrays:=part.mesh.surface_get_arrays(0)
        need(arrays[Mesh.ARRAY_COLOR].size()>=578 and arrays[Mesh.ARRAY_INDEX].size()==3456,
            "İçe aktarılan gerçek kıkırdak renk dizisi veya üçgen ağı değişti.")
        need(effective.vertex_color_use_as_albedo==expected,"Normal PBR modunda boya aktarımı yanlış.")
        need(not clean.vertex_color_use_as_albedo,"Paylaşılan içe aktarma kaynak malzemesi değiştirildi.")
        if expected:
            need(active!=null and active!=clean and active.albedo_color==Color.WHITE
                and active.shading_mode==BaseMaterial3D.SHADING_MODE_PER_PIXEL
                and active.roughness==clean.roughness and active.metallic==clean.metallic,
                "Sadece yerel boyalı PBR kopyası kullanılmalı.")
    return trouble.is_empty()

func persistent_modes(viewer:Node,actor:Node3D,ears:Dictionary,expected:bool)->void:
    var portrait:Node=viewer.portrait
    var studio:Node=portrait.studio
    var snapshot:Dictionary={}
    for side in ears:
        snapshot[side]=ears[side].get_surface_override_material(0)
    var original:=actor.global_transform
    portrait.sliders["smile"].value=.46
    var stable:float=portrait.face.get_blend_shape_value(0)
    for check in [[6,"L","R"],[7,"R","L"],[6,"L","R"]]:
        if not need(view_select(studio,check[0]),"Gerçek yakın kulak merceği yok."):continue
        studio.request_surface(2)
        var material:=ears[check[1]].material_override as StandardMaterial3D
        need(material!=null and material.vertex_color_use_as_albedo and
            material.shading_mode==BaseMaterial3D.SHADING_MODE_UNSHADED and ears[check[2]].material_override==null,
            "Geçici pigment incelemesi yalnız gerçek seçili kulakta olmalı.")
        studio.request_surface(0)
        need(ears[check[1]].material_override==null and ears[check[2]].material_override==null,
            "Normal görünüme dönünce geçici katman taşındı.")
        need(ears[check[1]].get_surface_override_material(0)==snapshot[check[1]],
            "Kaydedilmiş gerçek PBR rengi geçici moddan sonra kayboldu.")
        need(prove_material(ears,expected),"Görünüm değişikliği kalıcı yüzey malzemesini kaybetti.")
    need(actor.global_transform==original and is_equal_approx(stable,portrait.face.get_blend_shape_value(0)),
        "Kulak çalışması oyuncuyu veya bağımsız mimiğini oynattı.")

func produce(viewer:Node,role:String,folder:String,expected:bool,raster:bool)->Dictionary:
    if not need(activate(viewer,role),"Özgün oyuncu seçilemedi."):return {}
    var actor:Node3D=viewer.cast_nodes[role]
    var ears:=pair(actor)
    var held:=role=="kisi-16"
    var initial:=raw_snapshot(actor)
    if held:
        need(ears.is_empty(),"Çifte onaylanmayan oyuncuya kıkırdak aktarımı sızdı.")
        return initial
    if not prove_material(ears,expected):return initial
    if raster:
        var portrait:Node=viewer.portrait
        var studio:Node=portrait.studio
        portrait.trigger.pressed.emit()
        var layers:=viewer.find_children("*","CanvasLayer",true,false)
        for layer:CanvasLayer in layers:layer.hide()
        for view in [[0,"front"],[6,"left"],[7,"right"]]:
            if not need(view_select(studio,view[0]),"Asıl kulak kontrol kadrajı yok."):continue
            var prefix:=folder.path_join("%s-%s"%[role,view[1]])
            await photo(prefix+".png")
            recolored(ears["L"],Color.GREEN)
            recolored(ears["R"],Color.BLUE)
            await photo(prefix+"-ownership.png")
            for side in ["L","R"]:
                ears[side].material_override=null
                ears[side].hide()
            await photo(prefix+"-without-ears.png")
            for side in ["L","R"]:ears[side].show()
        for layer:CanvasLayer in layers:layer.show()
        await persistent_modes(viewer,actor,ears,expected)
        portrait.trigger.pressed.emit()
        need(not portrait.close_up,"Portre kapanınca geçici mod sonlanmadı.")
        need(raw_snapshot(actor)==initial,"Kalıcı portre ağı, diğer malzeme veya iskelet değişti.")
    return initial

func save_manifest(folder:String,data:Dictionary)->void:
    var out:=FileAccess.open(folder.path_join("mesh-state.json"),FileAccess.WRITE)
    if need(out!=null,"Bağımsız siluet/örgü karşılaştırması yazılamadı."):
        out.store_string(JSON.stringify(data))

func capture_saved(path:String)->Dictionary:
    var snapshot:Dictionary={}
    var packed:=ResourceLoader.load(path,"PackedScene",ResourceLoader.CACHE_MODE_IGNORE) as PackedScene
    if not need(packed!=null,"Düzenlenebilir gerçek kayıt yüklenemedi: "+path):return snapshot
    var native:=packed.instantiate() as Node3D
    root.add_child(native)
    snapshot=raw_snapshot(native)
    native.free()
    return snapshot

func capture_cast(viewer:Node,folder:String,candidate:bool)->void:
    var result:Dictionary={"characters":{},"locations":{}}
    var fitted:=0
    var held:=0
    for row in viewer.data["characters"]:
        var path:="res://karakterler/"+String(row["id"])+".tscn"
        var packed:=ResourceLoader.load(path,"PackedScene",ResourceLoader.CACHE_MODE_IGNORE) as PackedScene
        if not need(packed!=null,"Seçili karakter paketi yeniden okunamadı."):continue
        var native:=packed.instantiate() as Node3D
        root.add_child(native)
        var ears:=pair(native)
        if row.get("face_craft","")=="ten-mimik-1":
            if prove_material(ears,candidate):fitted+=1
        else:
            need(ears.is_empty(),"Yüz kapsamı dışındaki karaktere kulak boyası aktarıldı.")
            held+=1
        result["characters"][row["id"]]=raw_snapshot(native)
        native.free()
    for row in viewer.data["locations"]:
        var id:=String(row["id"])
        result["locations"][id]=capture_saved("res://mekanlar/"+id+".tscn")
    need(fitted==3 and held==22 and result["characters"].size()==25 and not result["locations"].is_empty(),
        "25 düzenlenebilir karakterin seçili ve eski kaynak ayrımı değişti.")
    save_manifest(folder,result)
    if trouble.is_empty():print("AURA_EAR_ALL_SAVED_RESOURCES_OK")
    quit(0 if trouble.is_empty() else 5)

func run()->void:
    var packed:=load("res://review.tscn") as PackedScene
    if not need(packed!=null,"Asıl Godot oynatıcı bulunamadı."):quit(3);return
    var args:=OS.get_cmdline_user_args()
    if not need(args.size() in [2,3],"Gerçek yerel kanıt yolu ve sürüm gerekli."):quit(4);return
    var viewer:Node=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var candidate:=args[1]!="before"
    if args.size()==3 and args[2]=="--cast":
        capture_cast(viewer,args[0],candidate)
        return
    var raster:=DisplayServer.get_name()!="headless"
    var summary:Dictionary={}
    for role in ["kisi-11","kisi-25","kisi-16"]:
        summary[role]=await produce(viewer,role,args[0],candidate,raster)
    save_manifest(args[0],summary)
    if trouble.is_empty():print("AURA_EAR_FINISH_USER_PROJECT_OK")
    quit(0 if trouble.is_empty() else 5)
