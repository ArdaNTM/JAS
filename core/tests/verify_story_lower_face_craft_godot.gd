extends SceneTree
# Test actual saved faces, the user's portrait controls and real render frames.
const RELIEF:="yanak-ve-cene-1"
const ACTORS:=["kisi-20","kisi-25"]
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

func mesh_by_role(actor:Node,want:String)->MeshInstance3D:
    for candidate:Node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_portrait_part","")==want:return mesh
    return null

func option(control:OptionButton,index:int)->void:
    control.select(index)
    control.item_selected.emit(index)

func inspect(viewer:Node,role:String,approved:bool)->Dictionary:
    need(activate(viewer,role),"%s: onaylı portre bulunamadı."%role)
    if not viewer.cast_nodes.has(role):return {}
    var actor:Node3D=viewer.cast_nodes[role]
    var before_transform:=actor.global_transform
    viewer.portrait.trigger.pressed.emit()
    var face:=mesh_by_role(actor,"face")
    need(is_instance_valid(face) and face==viewer.portrait.face and viewer.portrait.close_up,
        "Yeni yüz, gerçek seçili portre yakın planında değil.")
    if face==null:return {}
    var material:=face.get_active_material(0) as BaseMaterial3D
    var extra:Dictionary=face.get_meta("extras",{})
    need((extra.get("aura_lower_face_relief","")==RELIEF)==approved,"Yanak/çene onay kapsamı eşleşmedi.")
    need(face.skin!=null and face.mesh.get_surface_count()==1 and material!=null and material.vertex_color_use_as_albedo,
        "Gerçek deri, iskelet, seçili pigment ve hareketli yüz ayrıştı.")
    var arrays:Array=face.mesh.surface_get_arrays(0)
    var vertices:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
    var colors:PackedColorArray=arrays[Mesh.ARRAY_COLOR]
    need(vertices.size()>=960 and vertices.size()==colors.size(),"Taşınabilir yüz noktaları ve gerçek pigment ayrı düştü.")
    for color:Color in colors:
        need(absf(color.a-1.)<.003,"Yanak rengi saydamlaşarak gerçek yüzü sildi.")
    var scopes:Array=viewer.portrait.craft_sliders
    need(viewer.portrait.craft_mesh==face and scopes.size()==2 and face.get_blend_shape_count()==3,
        "Gülümseme, yanak kaldırma ve çene geriliminin önceki kanalları korunmalı.")
    if scopes.size()==2:
        viewer.portrait.sliders["smile"].value=.47
        scopes[0].value=.63
        scopes[1].value=.31
        need(is_equal_approx(face.get_blend_shape_value(0),.47) and is_equal_approx(face.get_blend_shape_value(1),.63)
            and is_equal_approx(face.get_blend_shape_value(2),.31),
            "Yeni yanak düzleminde mevcut üç ayrı yerel denetim hareket vermiyor.")
        var moved:Array=face.mesh.surface_get_blend_shape_arrays(0)
        for i in [1,2]:
            var target:PackedVector3Array=moved[i][Mesh.ARRAY_VERTEX]
            var delta:float=0.
            for j in target.size():
                var change:Vector3=target[j]
                if (face.mesh as ArrayMesh).blend_shape_mode!=Mesh.BLEND_SHAPE_MODE_RELATIVE:
                    change-=vertices[j]
                delta=maxf(delta,change.length())
            need(.001<delta and delta<.03,"Yüz ifadesi yalnız etiket veya fiziksel sınır dışında.")
    viewer.portrait.trigger.pressed.emit()
    need(actor.global_transform==before_transform,"Gerçek portre denetimi oyuncuyu taşımamalı.")
    for i in face.get_blend_shape_count():
        need(absf(face.get_blend_shape_value(i))<.001,"Portre kapanınca kaynak ifade geri yüklenmedi.")
    return {"nokta":vertices.size(),"hedef":face.get_blend_shape_count(),"uygulandi":approved}

func capture(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var image:Image=root.get_texture().get_image()
    need(image!=null and not image.is_empty(),"Yanak yüzeyi için gerçek yerel kare alınamadı.")
    if image==null or image.is_empty():return
    image.convert(Image.FORMAT_RGB8)
    need(image.save_png(path)==OK,"Yerel doğrulama görüntüsü yazılamadı.")

func raster(viewer:Node,folder:String,suffix:String)->void:
    need(DisplayServer.get_name()!="headless","Gerçek portre karesi için oluşturucu gerekli.")
    for lay:Node in viewer.find_children("*","CanvasLayer",true,false):
        (lay as CanvasLayer).hide()
    for role:String in ACTORS:
        need(activate(viewer,role),"Sabit gerçek oyuncu kameraya alınamadı.")
        if not issues.is_empty():return
        var actor:Node3D=viewer.cast_nodes[role]
        viewer.portrait.trigger.pressed.emit()
        var studio:Node=viewer.portrait.studio
        option(studio.views,8 if role=="kisi-25" else 0)
        option(studio.profiles,2)
        var upper:=mesh_by_role(actor,"lip-upper")
        var lower:=mesh_by_role(actor,"lip-lower")
        need(upper!=null and lower!=null,"Aynı yanak/çene kamerası iki korunmuş dudak çapasını bulamadı.")
        if upper==null or lower==null:return
        var center:Vector3=((upper.global_transform*upper.get_aabb()).get_center()+
            (lower.global_transform*lower.get_aabb()).get_center())*.5+Vector3(0.,-.001,0.)
        var camera:Camera3D=viewer.camera
        var forward:Vector3=actor.global_basis.z.normalized()
        var lateral:Vector3=actor.global_basis.x.normalized()
        camera.projection=Camera3D.PROJECTION_ORTHOGONAL
        camera.size=.196
        camera.global_position=center+forward*.73
        camera.look_at(center)
        await capture(folder.path_join(role+"-on-"+suffix+".png"))
        camera.global_position=center+forward*.67+lateral*.33+Vector3(0.,.031,0.)
        camera.look_at(center)
        await capture(folder.path_join(role+"-ceyrek-"+suffix+".png"))
        camera.projection=Camera3D.PROJECTION_PERSPECTIVE
        viewer.portrait.trigger.pressed.emit()

func run()->void:
    var scene:=load("res://review.tscn") as PackedScene
    if not scene:
        quit(2)
        return
    var viewer:Node=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    need(not DirAccess.dir_exists_absolute("res://incoming"),"İnceleme, GLB kaynakları bırakılmadan yapılmalı.")
    var args:=OS.get_cmdline_user_args()
    var output:=args.find("--cek")
    if output>=0 and output+2<args.size():
        await raster(viewer,args[output+1],args[output+2])
        viewer.free()
        if issues.is_empty():print("AURA_LOWER_FACE_GODOT_PIXELS_OK")
        quit(0 if issues.is_empty() else 5)
        return
    var report:Dictionary={}
    for role:String in ACTORS:
        report[role]=inspect(viewer,role,"--yeni" in args)
        await process_frame
    viewer.free()
    if issues.is_empty():
        print("AURA_LOWER_FACE_GODOT_OK: ",JSON.stringify(report))
    quit(0 if issues.is_empty() else 5)
