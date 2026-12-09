extends SceneTree

const TAG:="yerlesik-kas-lifi-1"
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

func two(actor:Node3D)->Dictionary:
    var brows:Dictionary={}
    for finding:Node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=finding as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_portrait_part")!="brow":continue
        var side:=str(info.get("aura_face_side",""))
        if side in brows or side not in ["L","R"]:return {}
        brows[side]=mesh
    return brows

func weights(part:MeshInstance3D)->Vector3:
    return Vector3(part.get_blend_shape_value(0),part.get_blend_shape_value(1),part.get_blend_shape_value(2))

func outline(viewer:Node,pieces:Dictionary)->void:
    # Top-centre forehead must be visible in the real "Göz hizası" user view.
    var studio:Node=viewer.portrait.studio
    studio.views.select(5)
    studio.views.item_selected.emit(5)
    need(viewer.portrait_detail_frame=="goz","Kullanılan gerçek göz hizası açılmadı.")
    for side:String in ["L","R"]:
        var part:MeshInstance3D=pieces[side]
        var area:=part.global_transform*part.get_aabb()
        var p:=area.get_center()
        var camera:Camera3D=viewer.camera
        var point:=camera.unproject_position(p)
        var rect:=camera.get_viewport().get_visible_rect()
        need(not camera.is_position_behind(p) and rect.has_point(point),
            "Yerel kaş noktası gerçek göz hizası kadrajından çıktı.")

func inspect(viewer:Node,role:String,approved:bool,expressions:bool)->Dictionary:
    need(activate(viewer,role),"%s: gerçek karakter seçilemedi."%role)
    if not viewer.cast_nodes.has(role):return {}
    var actor:Node3D=viewer.cast_nodes[role]
    var before_transform:=actor.global_transform
    var pieces:=two(actor)
    need(pieces.size()==2,"İki ayrı gerçek kaş yok.")
    if pieces.size()!=2:return {}
    viewer.portrait.trigger.pressed.emit()
    var portrait:Node=viewer.portrait
    need(portrait.close_up and portrait.brow_row.visible==expressions,
        "Mevcut üç kaş işlemi veya tek kaldırma onay kapsamı değişti.")
    var count:=0
    var materials:Dictionary={}
    for side:String in ["L","R"]:
        var part:MeshInstance3D=pieces[side]
        var extra:Dictionary=part.get_meta("extras",{})
        var mat:=part.get_active_material(0) as BaseMaterial3D
        var arrays:=part.mesh.surface_get_arrays(0)
        var vertices:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
        var painted:bool=mat!=null and mat.vertex_color_use_as_albedo
        var colors=arrays[Mesh.ARRAY_COLOR]
        count+=vertices.size()
        materials[side]=mat
        need(part.skin!=null and part.mesh.get_surface_count()==1
            and part.get_blend_shape_count()==(3 if expressions else 1),
            "Özgün baş ağırlıkları veya kaş biçim kanalları kayboldu.")
        need((extra.get("aura_brow_contour","")==TAG)==approved
            and painted==approved,"Çifte onay dışında kaynak kaş malzemesi değişti.")
        if approved:
            need(vertices.size()>=518 and vertices.size()==colors.size(),
                "Gömülü boya gerçek yerel kaşın noktalarıyla taşınmadı.")
            var distinct:Dictionary={}
            for value:Color in colors:
                need(absf(value.a-1.)<.003,"Kaşın arkasında alfa maskesi kullanılıyor.")
                distinct[value]=true
            need(distinct.size()>=16,"Native içe aktarma gerçek lif dokusunu düz renge çevirdi.")
            var shapes:=part.mesh.surface_get_blend_shape_arrays(0)
            var lifted:PackedVector3Array=shapes[0][Mesh.ARRAY_VERTEX]
            var dz_min:=INF
            var dz_max:=-INF
            for i in vertices.size():
                var change:=lifted[i]
                if (part.mesh as ArrayMesh).blend_shape_mode!=Mesh.BLEND_SHAPE_MODE_RELATIVE:
                    change-=vertices[i]
                dz_min=minf(dz_min,change.z)
                dz_max=maxf(dz_max,change.z)
            need(dz_max-dz_min>.0005,"Native kaldırma işlemi hâlâ düz kaş bandını kaydırıyor.")
    if expressions:
        outline(viewer,pieces)
        portrait.sliders["brows"].value=.50
        portrait.brow_sliders["L"].value=-.80
        portrait.brow_sliders["R"].value=.57
        var left:MeshInstance3D=pieces["L"]
        var right:MeshInstance3D=pieces["R"]
        var altered:=[weights(left),weights(right)]
        need(altered[0].is_equal_approx(Vector3(.10,.80,0.)) and altered[1].is_equal_approx(Vector3(.215,0.,.57)),
            "Sol ve sağ gerçek kaş açısı birbirine karışıyor.")
        if role=="kisi-25":
            portrait.gaze_slider.value=.61
            portrait.sliders["left_eye"].value=.73
        portrait.brow_compare.toggled.emit(true)
        need(weights(left)==Vector3.ZERO and weights(right)==Vector3.ZERO,"Nötr A/B gerçek şekilleri temizlemedi.")
        if role=="kisi-25":
            need(is_equal_approx(portrait.gaze_slider.value,.61) and is_equal_approx(portrait.sliders["left_eye"].value,.73),
                "Kaş A/B bakış veya göz kapamayı sildi.")
        portrait.brow_compare.toggled.emit(false)
        need([weights(left),weights(right)]==altered,"Mimiğe geri dönme tam ağırlıkları unuttu.")
    viewer.portrait.trigger.pressed.emit()
    need(actor.global_transform==before_transform and not portrait.close_up,"Kaynak oyuncu ve oda geri yüklenmedi.")
    for side:String in ["L","R"]:
        var part:MeshInstance3D=pieces[side]
        need(part.get_active_material(0)==materials[side] and absf(part.get_blend_shape_value(0))<.001,
            "Yüz görünümünden çıkınca yeni kaş malzemesi veya işlem taşındı.")
        if expressions:need(weights(part)==Vector3.ZERO,"Eski yüz hareketi odaya sızdı.")
    return {"noktalar":count,"onay":approved,"mimik":expressions}

func capture(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var image:=root.get_texture().get_image()
    need(image!=null and not image.is_empty(),"Gerçek yerel kaş görüntüsü alınmadı.")
    if image!=null and not image.is_empty():
        image.convert(Image.FORMAT_RGB8)
        need(image.save_png(path)==OK,"Native kaş doğrulama görüntüsü yazılamadı.")

func raster(viewer:Node,directory:String,label:String)->void:
    for lay:Node in viewer.find_children("*","CanvasLayer",true,false):
        (lay as CanvasLayer).hide()
    for role:String in ["kisi-11","kisi-25"]:
        need(activate(viewer,role),"Aynı gerçek oynatıcı kaş görüntüsünde seçilemedi.")
        if not issues.is_empty():return
        viewer.portrait.trigger.pressed.emit()
        var portrait:Node=viewer.portrait
        outline(viewer,two(viewer.cast_nodes[role]))
        await capture(directory.path_join(role+"-notr-"+label+".png"))
        portrait.brow_sliders["L"].value=-.86
        portrait.brow_sliders["R"].value=.91
        await capture(directory.path_join(role+"-mimik-"+label+".png"))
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
        if issues.is_empty():print("AURA_BROW_CRAFT_GODOT_PIXELS_OK")
        viewer.free()
        quit(0 if issues.is_empty() else 5)
        return
    var report:Dictionary={}
    var all:bool="--hepsi" in args
    var archived:bool="--once" in args
    for role:String in WITNESSES:
        report[role]=inspect(viewer,role,not archived and (all or role in ["kisi-1","kisi-11","kisi-25"]),
            all or archived or role!="kisi-20")
        await process_frame
    if issues.is_empty():print("AURA_BROW_CRAFT_GODOT_OK: ",JSON.stringify(report))
    viewer.free()
    quit(0 if issues.is_empty() else 5)
