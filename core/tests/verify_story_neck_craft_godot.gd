extends SceneTree
# Real packed characters and the same portrait controls used by local artists.
const ACTORS:=["kisi-1","kisi-11","kisi-25","kisi-20"]
const TAG:="boyun-gecisi-1"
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

func view_index(picker:OptionButton,id:int)->int:
    for i in picker.item_count:
        if picker.get_item_id(i)==id:return i
    return -1

func option(control:OptionButton,index:int)->void:
    control.select(index)
    control.item_selected.emit(index)

func choose(control:OptionButton,id:int)->void:
    var pos:=view_index(control,id)
    if pos<0:
        need(false,"Onaylı kamera seçeneği yok.")
        return
    option(control,pos)

func neck_mesh(actor:Node3D)->MeshInstance3D:
    for node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=node as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_portrait_part")=="neck":return mesh
    return null

func control_state(viewer:Node,actor:Node3D,mesh:MeshInstance3D)->Dictionary:
    var values:Dictionary={}
    for item in actor.find_children("*","MeshInstance3D",true,false):
        var element:=item as MeshInstance3D
        var weights:Array[float]=[]
        for i in element.get_blend_shape_count():
            weights.append(element.get_blend_shape_value(i))
        values[element.get_path()]=[weights,element.material_override,element.layers,element.visible]
    return {"skin":mesh.skin,"rig":mesh.skeleton,"transform":actor.global_transform,
        "parts":values,"camera":viewer.camera.get_camera_transform(),"mask":viewer.camera.cull_mask,
        "environment":viewer.camera.environment}

func projection(camera:Camera3D,parts:AABB)->void:
    var extent:=camera.get_viewport().get_visible_rect().size
    for i in range(8):
        var p:=parts.get_endpoint(i)
        var xy:=camera.unproject_position(p)
        need(not camera.is_position_behind(p) and xy.x>=extent.x*.075 and xy.x<=extent.x*.925
            and xy.y>=extent.y*.075 and xy.y<=extent.y*.925,
            "Boğazın gerçek yerel sınırı dar/geniş portre kadrajından çıktı.")

func inspect(viewer:Node,role:String,approved:bool)->Dictionary:
    need(activate(viewer,role),"%s: seçili gerçek oyuncu bulunamadı."%role)
    if not viewer.cast_nodes.has(role):return {}
    var actor:Node3D=viewer.cast_nodes[role]
    var mesh:=neck_mesh(actor)
    need(is_instance_valid(mesh),"Varsayılan veya işlenmiş tek boyun ağı eksik.")
    if mesh==null:return {}
    var before:=control_state(viewer,actor,mesh)
    var active:=mesh.get_active_material(0) as BaseMaterial3D
    var extra:Dictionary=mesh.get_meta("extras",{})
    need((extra.get("aura_neck_relief","")==TAG)==approved,"Kapsam ve gerçek boyun etiketi eşleşmedi.")
    var data:=mesh.mesh.surface_get_arrays(0)
    var points:PackedVector3Array=data[Mesh.ARRAY_VERTEX]
    need(mesh.skin!=null and mesh.get_blend_shape_count()==0 and mesh.mesh.get_surface_count()==1
        and points.size()>=322 and points.size()<=550,"Düzenlenebilir yerel deri ve tek boyun ağı korunmadı.")
    viewer.portrait.trigger.pressed.emit()
    var studio:Node=viewer.portrait.studio
    need(viewer.portrait.close_up and studio.visible,"Gerçek Portreye yaklaş denetimi açılmadı.")
    need((view_index(studio.views,9)>=0)==approved and (view_index(studio.views,10)>=0)==approved,
        "Boyun seçenekleri yalnız işçiliği onaylı oyuncuya açılmalı.")
    if approved:
        need(studio.neck==mesh and active!=null and active.vertex_color_use_as_albedo,
            "Gerçek gömülü ten boyası kullanılmadı.")
        var colors:PackedColorArray=data[Mesh.ARRAY_COLOR]
        need(colors.size()==points.size(),"Boyun opak yüzey renkleri taşınmadı.")
        var palette:Dictionary={}
        for color in colors:
            need(absf(color.a-1.)<.003,"Boyun opaklığından ödün verildi.")
            palette[color]=true
        need(palette.size()>=14,"Boyun tek düz boya gibi kaldı.")
        choose(studio.views,9)
        need(studio.surface_target==mesh and studio.surface_label.text=="Boyun yüzeyi"
            and viewer.portrait_detail_frame=="boyun" and not studio.mouth_row.visible
            and studio.framing_mesh("boyun")==mesh,"Önden gerçek boyun modunu açamadı.")
        var selected:AABB=studio.neck_bounds(actor)
        need(selected.has_volume(),"Kamera kontrollü boğaz dilimini seçemedi.")
        projection(viewer.camera,selected)
        var front:Transform3D=viewer.camera.global_transform
        choose(studio.views,10)
        need(not front.origin.is_equal_approx(viewer.camera.global_transform.origin)
            and viewer.portrait_detail_frame=="boyun","İkinci açı geometrik olarak ilk açının aynısı.")
        projection(viewer.camera,selected)
        studio.request_surface(1)
        need(mesh.material_override!=null and not (mesh.material_override as BaseMaterial3D).vertex_color_use_as_albedo,
            "Nötr form gerçek geçici yüzey karşılaştırması değil.")
        studio.request_surface(2)
        need(mesh.material_override!=null and (mesh.material_override as BaseMaterial3D).vertex_color_use_as_albedo,
            "Işıksız mod gerçek aynı yüzey boyasına bağlanmıyor.")
        choose(studio.views,0)
        need(mesh.material_override==null and mesh.get_active_material(0)==active,
            "Yüz görünümüne dönünce boyun geçici malzemesi sızdı.")
    viewer.portrait.trigger.pressed.emit()
    var after:=control_state(viewer,actor,mesh)
    before.erase("camera");after.erase("camera")
    need(after==before,"Portreden normal odaya dönünce rig/kaplama/kamera katmanı değişti.")
    return {"nokta":points.size(),"onay":approved,"kamera":2 if approved else 0}

func snap(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var image:=root.get_texture().get_image()
    need(image!=null and not image.is_empty(),"Gerçek yerel render alınmadı.")
    if image!=null and not image.is_empty():
        image.convert(Image.FORMAT_RGB8)
        need(image.save_png(path)==OK,"Native doğrulama görüntüsü yazılamadı.")

func raster(viewer:Node,folder:String)->void:
    need(DisplayServer.get_name()!="headless","Gerçek Godot oluşturucu gerekli.")
    for lay:Node in viewer.find_children("*","CanvasLayer",true,false):
        (lay as CanvasLayer).hide()
    for role:String in ["kisi-1","kisi-25"]:
        need(activate(viewer,role),"Sabit gerçek portre render karakteri bulunamadı.")
        if not issues.is_empty():return
        viewer.portrait.trigger.pressed.emit()
        var studio:Node=viewer.portrait.studio
        for id:int in [9,10]:
            choose(studio.views,id)
            studio.request_surface(0)
            await snap(folder.path_join("%s-%d-malzeme.png"%[role,id]))
            studio.request_surface(1)
            await snap(folder.path_join("%s-%d-normal.png"%[role,id]))
            studio.request_surface(2)
            await snap(folder.path_join("%s-%d-pigment.png"%[role,id]))
        viewer.portrait.trigger.pressed.emit()

func run()->void:
    var scene:=load("res://review.tscn") as PackedScene
    if not scene:
        quit(2)
        return
    var viewer:Node=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    need(not DirAccess.dir_exists_absolute("res://incoming"),"Geçici kaynak olmadan yeniden açılmalı.")
    var args:=OS.get_cmdline_user_args()
    var frames:=args.find("--cek")
    if frames>=0 and frames+1<args.size():
        await raster(viewer,args[frames+1])
        viewer.free()
        if issues.is_empty():print("AURA_NECK_CRAFT_GODOT_PIXELS_OK")
        quit(0 if issues.is_empty() else 5)
        return
    var report:Dictionary={}
    for size:Vector2i in [Vector2i(430,640),Vector2i(940,620)]:
        root.size=size
        root.content_scale_aspect=Window.CONTENT_SCALE_ASPECT_EXPAND
        root.content_scale_size=size
        await process_frame
        need(Vector2i(root.get_visible_rect().size)==size,"Geniş/dar mantıksal pencere boyutu uygulanmadı.")
        for role:String in ACTORS:
            report[role]=inspect(viewer,role,role!="kisi-20" or "--hepsi" in args)
            await process_frame
    viewer.free()
    if issues.is_empty():print("AURA_NECK_CRAFT_GODOT_OK: ",JSON.stringify(report))
    quit(0 if issues.is_empty() else 5)
