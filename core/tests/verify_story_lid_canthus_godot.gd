extends SceneTree
# Diagnostic emissive IDs are temporarily applied only after the actual
# viewport PBR image is captured, then restored exactly.
const TAG := "aura_lid_canthus"
const STAMP := "alt-kapak-ic-birlesim-1"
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

func take(viewer:Node,role:String,folder:String,should_tag:bool)->void:
    if not need(activate(viewer,role),"Özgün oyuncu seçilemedi."):return
    var portrait:Node=viewer.portrait
    var studio:Node=portrait.studio
    var actor:Node3D=viewer.cast_nodes[role]
    var parts:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_portrait_part")!="lid":continue
        var lower:=mesh.name.begins_with("Alt ")
        var part:=String(info.get("aura_face_side",""))+("-lower" if lower else "-upper")
        need((info.get(TAG,"")==STAMP)==(lower and should_tag),"İç birleşim seçilmeyen kapakta göründü veya kayboldu.")
        need(mesh.skin!=null and mesh.get_blend_shape_count()==3,"Kapak gerçek iskelet/mimik bağlantısını kaybetti.")
        parts[part]=mesh
    if not need(parts.size()==4,"Dört gerçek kapak gerekli."):return
    portrait.trigger.pressed.emit()
    if not need(portrait.close_up,"Onaylı portreye yaklaşılamadı."):return
    var layers:=viewer.find_children("*","CanvasLayer",true,false)
    for layer:CanvasLayer in layers:layer.hide()
    for view in [[5,"eyes"],[13,"left"],[14,"right"]]:
        if not need(view_select(studio,view[0]),"Gerçek yakın önizleme bulunamadı."):continue
        for shot in [[0.,"open"],[.43,"early"],[.63,"partial"],[1.,"closed"]]:
            portrait.sliders["left_eye"].value=shot[0]
            portrait.sliders["right_eye"].value=shot[0]
            var name:=folder.path_join("%s-%s-%s"%[role,view[1],shot[1]])
            await photo(name+".png")
            var originals:Dictionary={}
            for part in parts:
                var mesh:MeshInstance3D=parts[part]
                originals[part]=mesh.material_override
                recolored(mesh,Color.GREEN if part.ends_with("lower") else Color.RED)
            await photo(name+"-ownership.png")
            for part in parts:parts[part].material_override=originals[part]
            if shot[1]=="partial":
                for id in ["L-lower","R-lower"]:parts[id].hide()
                await photo(name+"-without-lower.png")
                for id in ["L-lower","R-lower"]:parts[id].show()
    for layer:CanvasLayer in layers:layer.show()
    portrait.trigger.pressed.emit()
    need(not portrait.close_up,"Oyuncu önceki kadraja dönmedi.")

func run()->void:
    var scene:=load("res://review.tscn") as PackedScene
    if not need(scene!=null,"Dışa aktarılan asıl oyuncu bulunamadı."):quit(3);return
    var args:=OS.get_cmdline_user_args()
    if not need(DisplayServer.get_name()!="headless" and args.size()==2,"Gerçek yerel render ve kanıt yolu gerekli."):quit(4);return
    var viewer:Node=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    for role in ["kisi-11","kisi-25"]:
        await take(viewer,role,args[0],args[1]!="before")
    if trouble.is_empty():print("AURA_CANTHUS_GODOT_VIEWER_OK")
    quit(0 if trouble.is_empty() else 5)
