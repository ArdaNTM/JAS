extends SceneTree
# Diagnostic emissive IDs are temporarily applied only after the actual
# viewport PBR image is captured, then restored exactly.
const TAG := "aura_pupil_attachment"
const STAMP := "irise-oturan-gozbebegi-1"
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

func take(viewer:Node,role:String,folder:String,should_tag:bool)->void:
    if not need(activate(viewer,role),"Özgün oyuncu seçilemedi."):return
    var portrait:Node=viewer.portrait
    var studio:Node=portrait.studio
    var actor:Node3D=viewer.cast_nodes[role]
    var parts:=optics(actor,should_tag)
    if parts.size()!=6:return
    var peer_state:Dictionary={}
    for key in parts:
        peer_state[key]=parts[key].material_override
    portrait.trigger.pressed.emit()
    if not need(portrait.close_up,"Onaylı portreye yaklaşılamadı."):return
    var layers:=viewer.find_children("*","CanvasLayer",true,false)
    for layer:CanvasLayer in layers:layer.hide()
    for view in [[5,"eyes"],[13,"left"],[14,"right"]]:
        if not need(view_select(studio,view[0]),"Gerçek yakın önizleme bulunamadı."):continue
        for shot in [[0.,0.,"open"],[0.,.70,"gaze"],[1.,-.66,"closed"]]:
            portrait.sliders["left_eye"].value=shot[0]
            portrait.sliders["right_eye"].value=shot[0]
            portrait.gaze_slider.value=shot[1]
            var name:=folder.path_join("%s-%s-%s"%[role,view[1],shot[2]])
            await photo(name+".png")
            for key in parts:
                recolored(parts[key],Color.GREEN if key.ends_with("pupil") else (Color.BLUE if key.ends_with("iris-edge") else Color.RED))
            await photo(name+"-ownership.png")
            for key in parts:parts[key].material_override=peer_state[key]
            if shot[2]=="open":
                for id in ["L-pupil","R-pupil"]:parts[id].hide()
                await photo(name+"-without-pupil.png")
                for id in ["L-iris","R-iris"]:parts[id].hide()
                await photo(name+"-without-edits.png")
                for id in ["L-pupil","R-pupil","L-iris","R-iris"]:parts[id].show()
    for layer:CanvasLayer in layers:layer.show()
    portrait.trigger.pressed.emit()
    need(not portrait.close_up,"Oyuncu önceki kadraja dönmedi.")
    for key in parts:
        need(parts[key].material_override==peer_state[key],"Geçici tanı malzemesi gerçek göze sızdı.")

func run()->void:
    var scene:=load("res://review.tscn") as PackedScene
    if not need(scene!=null,"Dışa aktarılan asıl oyuncu bulunamadı."):quit(3);return
    var args:=OS.get_cmdline_user_args()
    if not need(DisplayServer.get_name()!="headless" and args.size()==2,"Gerçek yerel render ve kanıt yolu gerekli."):quit(4);return
    var viewer:Node=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    var candidate:=args[1]!="before"
    if candidate and need(activate(viewer,"kisi-16"),"Çifte onay almayan karşı örnek açılmadı."):
        optics(viewer.cast_nodes["kisi-16"],false)
    for role in ["kisi-11","kisi-25"]:
        await take(viewer,role,args[0],candidate)
    if trouble.is_empty():print("AURA_PUPIL_GODOT_VIEWER_OK")
    quit(0 if trouble.is_empty() else 5)
