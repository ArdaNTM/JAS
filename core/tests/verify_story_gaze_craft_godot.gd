extends SceneTree
# Loaded by Godot against an independent exported artist-review project.
const MARKER:="goz-akina-oturan-bakis-1"
const PARTS:=["iris-edge","iris","pupil","eye-glint"]
const WITNESSES:=["kisi-1","kisi-11","kisi-16","kisi-20","kisi-25"]
var issues:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(ok:bool,note:String)->bool:
    if not ok:
        issues.append(note)
        printerr(note)
    return ok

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

func view_at(button:OptionButton,id:int)->int:
    for position in button.item_count:
        if button.get_item_id(position)==id:return position
    return -1

func view_pose(viewer:Node,actor:Node3D,id:int)->bool:
    var studio:Node=viewer.portrait.studio
    var index:=view_at(studio.views,id)
    if index<0:return false
    studio.views.select(index)
    studio.views.item_selected.emit(index)
    var camera:Camera3D=viewer.camera
    var bounds:AABB=viewer.portrait_eye_bounds(actor)
    var rect:=camera.get_viewport().get_visible_rect().grow(-5.)
    if viewer.portrait_detail_frame!="goz" or not bounds.has_volume():return false
    for end in range(8):
        var at:=bounds.get_endpoint(end)
        if camera.is_position_behind(at) or not rect.has_point(camera.unproject_position(at)):return false
    return true

func camera_covers(viewer:Node,actor:Node3D)->bool:
    var area:AABB=viewer.portrait_eye_bounds(actor)
    var camera:Camera3D=viewer.camera
    var safe:=camera.get_viewport().get_visible_rect().grow(-4.)
    if not area.has_volume():return false
    for i in range(8):
        var point:=area.get_endpoint(i)
        if camera.is_position_behind(point) or not safe.has_point(camera.unproject_position(point)):
            return false
    return true

func resize_preview(size:Vector2i)->bool:
    root.size=size
    root.content_scale_aspect=Window.CONTENT_SCALE_ASPECT_EXPAND
    root.content_scale_size=size
    await process_frame
    await process_frame
    return Vector2i(root.get_visible_rect().size)==size

func reflow_and_rebind(viewer:Node,negative:bool)->Dictionary:
    var choices:Array=[]
    if not need(activate(viewer,"kisi-25"),"Kadrodan gerçek çift onaylı portre seçilemedi."):
        return {}
    var actor:Node3D=viewer.cast_nodes["kisi-25"]
    var transform:=actor.global_transform
    var gaze_nodes:=optical(actor)
    var portrait:Node=viewer.portrait
    var studio:Node=portrait.studio
    portrait.trigger.pressed.emit()
    portrait.gaze_slider.value=-.73
    portrait.sliders["left_eye"].value=.41
    portrait.lid_sliders["R"].value=.33
    portrait.brow_sliders["R"].value=.35
    var authored:=values(gaze_nodes)
    var adjacent:=outside_gaze(actor)
    for scan in [[Vector2i(430,640),11],[Vector2i(950,620),12]]:
        if not need(view_pose(viewer,actor,scan[1]),"Ekranı yeniden boyutlandırmadan önce doğru yakın plan yok."):
            return {}
        portrait.gaze_compare.toggled.emit(true)
        var resize:bool=await resize_preview(scan[0])
        need(resize and viewer.portrait_detail_frame=="goz" and camera_covers(viewer,actor),
            "Etkin üç çeyrek göz kadrajı dar/geniş pencereye otomatik sığmadı.")
        need(studio.views.get_selected_id()==scan[1] and portrait.gaze_compare.button_pressed
            and not portrait.gaze_slider.editable and outside_gaze(actor)==adjacent,
            "Yeniden boyutlandırma önceki kamera, merkez bakışı veya yan mimikleri değiştirdi.")
        portrait.gaze_compare.toggled.emit(false)
        need(values(gaze_nodes)==authored and outside_gaze(actor)==adjacent and portrait.gaze_slider.editable,
            "Dar/geniş kadrajda merkezden çıkarken gerçek önceki elle bakış korunmadı.")
        choices.append({"boyut":scan[0],"acilim":scan[1]})
    portrait.gaze_compare.toggled.emit(true)
    if negative:
        if not need(activate(viewer,"kisi-16"),"Sadece yatay bakış onaylı karşı örnek seçilemedi."):
            return {}
        var other:Node3D=viewer.cast_nodes["kisi-16"]
        portrait.trigger.pressed.emit()
        var other_optics:=optical(other)
        need(portrait.gaze_row.visible and portrait.gaze_slider.editable
            and not portrait.gaze_compare.is_visible_in_tree() and view_at(studio.views,11)<0 and view_at(studio.views,12)<0,
            "İlk oyuncunun kavisli karşılaştırması veya yan lensi diğer oyuncuya taşındı.")
        portrait.gaze_slider.value=.32
        var control:=values(other_optics)
        portrait.gaze_compare.toggled.emit(true)
        need(values(other_optics)==control and portrait.gaze_slider.editable,
            "Onaysız portrede gizli karşılaştırma tetiklenerek gerçek optik şekli değiştirdi.")
        for direction:Vector2 in control.values():
            need(is_equal_approx(direction.x,.32) and direction.y==0.,
                "Arşiv yatay bakış denetimi yeni kavis gerektiriyormuş gibi bozuldu.")
        portrait.trigger.pressed.emit()
        if is_instance_valid(actor):
            need(actor.global_transform==transform,"Seçim eski portreyi taşıdı.")
            for pair:Vector2 in values(gaze_nodes).values():
                need(pair==Vector2.ZERO,"Eski aktörün göz hareketi oda geçişinde kaldı.")
    else:
        portrait.trigger.pressed.emit()
    if not need(activate(viewer,"kisi-25"),"Önceki onaylı aktör yeniden seçilemedi."):
        return {}
    portrait.trigger.pressed.emit()
    need(not portrait.gaze_compare.button_pressed and portrait.gaze_slider.editable
        and portrait.gaze_compare.disabled and studio.views.get_selected_id()==0,
        "Açılan portre eski yan yakın planı veya karşılaştırma oturumunu devraldı.")
    portrait.trigger.pressed.emit()
    return {"kadrajlar":choices,"sadece_bakis_ayri":negative}

func optical(actor:Node3D)->Dictionary:
    var parts:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        var label:String=info.get("aura_portrait_part","")
        var side:String=info.get("aura_face_side","")
        if label in PARTS and side in ["L","R"]:parts[side+"/"+label]=mesh
    return parts

func measure(piece:MeshInstance3D,selected:bool)->float:
    var target:Array=piece.mesh.surface_get_blend_shape_arrays(0)
    var base:PackedVector3Array=piece.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
    var curve:=0.
    var relative:bool=(piece.mesh as ArrayMesh).blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
    for side:int in [1,2]:
        var moved:PackedVector3Array=target[side][Mesh.ARRAY_VERTEX]
        need(moved.size()==base.size() and moved.size()>=100,"Gerçek sağ/sol bakış dizisi korunmadı.")
        for i in range(0,moved.size(),maxi(1,int(moved.size()/41.))):
            var p:=moved[i] if relative else moved[i]-base[i]
            var d:=1. if side==1 else -1.
            need(p.x*d>.003 and p.x*d<.009 and absf(p.y)<.000003,
                "Gözün gerçek yatay hareket yönü veya düşey konumu değişti.")
            curve=maxf(curve,absf(p.z))
    need(curve>.00008 if selected else curve<.000003,
        "Yüklenen gerçek bakışın kavisli derinliği seçili kaynakla eşleşmiyor.")
    return curve

func outside_gaze(actor:Node3D)->Dictionary:
    var saved:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        if not mesh.get_blend_shape_count():continue
        var info:Dictionary=mesh.get_meta("extras",{})
        var values:=PackedFloat32Array()
        for i in mesh.get_blend_shape_count():
            if i>=1 and info.get("aura_portrait_part","") in PARTS:continue
            values.append(mesh.get_blend_shape_value(i))
        saved[mesh.get_path()]=values
    return saved

func values(parts:Dictionary)->Dictionary:
    var saved:Dictionary={}
    for key:String in parts:
        var mesh:MeshInstance3D=parts[key]
        saved[key]=Vector2(mesh.get_blend_shape_value(1),mesh.get_blend_shape_value(2))
    return saved

func examine(viewer:Node,role:String,approved:bool,expressions:bool)->Dictionary:
    if not need(activate(viewer,role),"%s: onaylı kaynak oyuncu seçilemedi."%role):return {}
    var actor:Node3D=viewer.cast_nodes[role]
    var original:=actor.global_transform
    var optics:=optical(actor)
    if not need(optics.size()==8,"İki gözde dörder düzenlenebilir optik yüzey eksik."):return {}
    var depth:=0.
    for key:String in optics:
        var piece:MeshInstance3D=optics[key]
        var info:Dictionary=piece.get_meta("extras",{})
        need((info.get("aura_gaze_curvature","")==MARKER)==approved and piece.skin!=null and
            piece.get_blend_shape_count()==(3 if expressions else 1),
            "Kavisli yüzey kapsamı, yerel cilt veya eski kontrol adları değişti.")
        if expressions:depth=maxf(depth,measure(piece,approved))
    viewer.portrait.trigger.pressed.emit()
    var portrait:Node=viewer.portrait
    need(portrait.close_up and portrait.gaze_row.visible==expressions and
        portrait.gaze_compare.is_visible_in_tree()==approved,
        "Göz hizası denetimi veya çifte onaylı merkez karşılaştırması görünümü karıştı.")
    if expressions:
        portrait.gaze_slider.value=-.67
        for direction:Vector2 in values(optics).values():
            need(is_equal_approx(direction.y,.67) and direction.x==0.,
                "Gerçek iki göz sağa birlikte dönmedi.")
        portrait.gaze_slider.value=.61
        for direction:Vector2 in values(optics).values():
            need(is_equal_approx(direction.x,.61) and direction.y==0.,
                "Gerçek iki göz sola birlikte dönmedi.")
    need((view_at(portrait.studio.views,11)>=0)==approved and (view_at(portrait.studio.views,12)>=0)==approved,
        "Üç çeyrek yakın planlar yalnız çifte onaylı kavisli bakışa ait olmalı.")
    if approved:
        need(view_pose(viewer,actor,11),"Sol üç çeyrek yakın plan gerçek iki gözü kadrajda tutmadı.")
        var left:Vector3=viewer.camera.global_position
        need(view_pose(viewer,actor,12) and left.distance_to(viewer.camera.global_position)>.16,
            "Sağ üç çeyrek yakın plan aynı açıya döndü veya gözler kadrajdan çıktı.")
        need(view_pose(viewer,actor,5),"Standart göz hizası geri yüklenmedi.")
        portrait.sliders["left_eye"].value=.47
        portrait.sliders["smile"].value=.29
        portrait.craft_sliders[0].value=.33
        if role=="kisi-25":
            portrait.brow_sliders["L"].value=-.42
            portrait.lid_sliders["R"].value=.41
        var prior:=values(optics)
        var rest:=outside_gaze(actor)
        need(not portrait.gaze_compare.disabled,"Geçerli yön varken merkez karşılaştırması kilitli.")
        portrait.gaze_compare.toggled.emit(true)
        for pair:Vector2 in values(optics).values():
            need(pair==Vector2.ZERO,"Gerçek optik ağlar karşılaştırmada merkeze dönmedi.")
        need(outside_gaze(actor)==rest and not portrait.gaze_slider.editable and
            portrait.gaze_compare.text=="Önceki bakışa dön",
            "Merkez karşılaştırması göz kırpmasını/kaşı etkiledi veya denetimi kilitlemedi.")
        portrait.apply_gaze(-.90)
        for pair:Vector2 in values(optics).values():
            need(pair==Vector2.ZERO,"Geçici merkezde başka yön yazılabildi.")
        portrait.gaze_compare.toggled.emit(false)
        need(values(optics)==prior and outside_gaze(actor)==rest and portrait.gaze_slider.editable
            and is_equal_approx(portrait.gaze_slider.value,.61),
            "Merkez kıyasında önceden seçilen gerçek derinlik hareketi aynen dönmedi.")
        portrait.gaze_compare.toggled.emit(true)
    portrait.trigger.pressed.emit()
    need(actor.global_transform==original and not portrait.close_up and portrait.gaze_slider.editable
        and not portrait.gaze_compare.is_visible_in_tree(),
        "Portre kapanınca geçici bakış odada veya denetimde kaldı.")
    if expressions:
        for pair:Vector2 in values(optics).values():
            need(pair==Vector2.ZERO,"Kapanan portrede gerçek bakış şekli askıda kaldı.")
    return {"derinlik_mm":snappedf(depth*1000.,.0001),"onay":approved,"bakis":expressions}

func photo(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var pic:=root.get_texture().get_image()
    if need(pic!=null and not pic.is_empty(),"Gerçek bakış önizleme görüntüsü alınmadı."):
        pic.convert(Image.FORMAT_RGB8)
        need(pic.save_png(path)==OK,"Native bakış görüntüsü yazılamadı.")

func raster(viewer:Node,folder:String,label:String)->void:
    for layer:Node in viewer.find_children("*","CanvasLayer",true,false):
        (layer as CanvasLayer).hide()
    for role:String in ["kisi-11","kisi-25"]:
        if not need(activate(viewer,role),"Aynı gerçek oynatıcı raster için seçilemedi."):return
        viewer.portrait.trigger.pressed.emit()
        var portrait:Node=viewer.portrait
        var studio:Node=portrait.studio
        studio.views.select(5)
        studio.views.item_selected.emit(5)
        for shot in [[0.,"notr"],[-1.,"sag"],[1.,"sol"]]:
            portrait.gaze_slider.value=shot[0]
            await photo(folder.path_join("%s-%s-%s.png"%[role,shot[1],label]))
        if "gaze_compare" in portrait and portrait.gaze_compare.visible:
            portrait.gaze_compare.toggled.emit(true)
            await photo(folder.path_join("%s-merkez-%s.png"%[role,label]))
            portrait.gaze_compare.toggled.emit(false)
            for view in [[11,"ceyrek-sol"],[12,"ceyrek-sag"]]:
                need(view_pose(viewer,viewer.cast_nodes[role],view[0]),"Gerçek açılı göz görünümü açılamadı.")
                await photo(folder.path_join("%s-%s-%s.png"%[role,view[1],label]))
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
        if issues.is_empty():print("AURA_BENT_GAZE_GODOT_PIXELS_OK")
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
    if not archived and "--pencere" in args:
        report["pencere_ve_aktor"]=await reflow_and_rebind(viewer,not all)
    if issues.is_empty():print("AURA_BENT_GAZE_GODOT_OK: ",JSON.stringify(report))
    viewer.free()
    quit(0 if issues.is_empty() else 5)
