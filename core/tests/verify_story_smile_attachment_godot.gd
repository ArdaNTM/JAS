extends SceneTree
# Loaded by Godot against an independent exported artist-review project.
const MARKER:="yuzle-birlikte-gulumseme-1"
const PARTS:=["lip-upper","lip-lower","lip-seam"]
const WITNESSES:=["kisi-1","kisi-11","kisi-20","kisi-25"]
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

func pick(button:OptionButton,id:int)->void:
    for pos in button.item_count:
        if button.get_item_id(pos)==id:
            button.select(pos)
            button.item_selected.emit(pos)
            return
    need(false,"Native ağız veya kamera düğmesinin gerçek seçenek kimliği eksik.")

func find_mouth(actor:Node3D)->Dictionary:
    var jaw:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        var part:String=info.get("aura_portrait_part","")
        if part=="face" or part in PARTS:jaw[part]=mesh
    return jaw

func surface(mesh:MeshInstance3D,pose:float)->PackedVector3Array:
    var base:PackedVector3Array=mesh.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
    var target:PackedVector3Array=mesh.mesh.surface_get_blend_shape_arrays(0)[0][Mesh.ARRAY_VERTEX]
    need(base.size()==target.size() and base.size()>60,"Native gerçek gülümseme noktaları eksik.")
    var relative:bool=(mesh.mesh as ArrayMesh).blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
    var points:=PackedVector3Array()
    points.resize(base.size())
    for i in base.size():
        points[i]=base[i]+target[i]*pose if relative else base[i].lerp(target[i],pose)
    return points

func project(field:PackedVector3Array,index:PackedInt32Array,point:Vector3)->float:
    var depth:float=-INF
    var origin:=Vector3(point.x,point.y,2.)
    for i in range(0,index.size(),3):
        var a:=field[index[i]]
        var b:=field[index[i+1]]
        var c:=field[index[i+2]]
        if maxf(a.y,maxf(b.y,c.y))+.00001<point.y or minf(a.y,minf(b.y,c.y))-.00001>point.y:
            continue
        if maxf(a.z,maxf(b.z,c.z))<.010:continue
        var hit=Geometry3D.ray_intersects_triangle(origin,Vector3(0.,0.,-1.),a,b,c)
        if hit is Vector3:
            depth=maxf(depth,hit.z)
    return depth

func distances(parts:Dictionary,approved:bool)->Dictionary:
    var face:MeshInstance3D=parts["face"]
    var triangles:PackedInt32Array=face.mesh.surface_get_arrays(0)[Mesh.ARRAY_INDEX]
    var rest:=surface(face,0.)
    var smiled:=surface(face,1.)
    var result:Dictionary={}
    for label:String in PARTS:
        var mesh:MeshInstance3D=parts[label]
        var base:=surface(mesh,0.)
        var posed:=surface(mesh,1.)
        var max_drift:=0.
        for i in range(0,base.size(),maxi(1,int(base.size()/44.))):
            var a:=project(rest,triangles,base[i])
            var b:=project(smiled,triangles,posed[i])
            if not need(is_finite(a) and is_finite(b),"Gerçek native gözlem ağız/cilt noktasına vurmadı."):
                continue
            max_drift=maxf(max_drift,absf((posed[i].z-b)-(base[i].z-a)))
        need((max_drift<.00028) if approved else max_drift>.00060,
            "Yüklenen gerçek gülümsemenin cilt temas sonucu kapsamla uyuşmuyor: %s"%max_drift)
        result[label]=snappedf(max_drift*1000.,.0001)
    return result

func examine(viewer:Node,role:String,approved:bool,archived:bool)->Dictionary:
    if not need(activate(viewer,role),"%s: onaylı kaynak oyuncu seçilemedi."%role):return {}
    var actor:Node3D=viewer.cast_nodes[role]
    var original:=actor.global_transform
    var parts:=find_mouth(actor)
    if not need(parts.size()==4,"Gerçek baş ve üç ayrı hareketli ağız ağı eksik."):return {}
    var raw:Dictionary={}
    for label:String in PARTS:
        var mesh:MeshInstance3D=parts[label]
        var extras:Dictionary=mesh.get_meta("extras",{})
        raw[label]=[mesh.skin,mesh.material_override,mesh.layers,mesh.visible]
        need((extras.get("aura_smile_attachment","")==MARKER)==approved and mesh.skin!=null and
            mesh.get_blend_shape_count()==(7 if role=="kisi-25" else 1) and
            mesh.mesh.get_blend_shape_name(0)=="Gülümseme",
            "Ağız kaynak onayı veya eski yedi gerçek hareket korunmadı.")
    viewer.portrait.trigger.pressed.emit()
    var portrait:Node=viewer.portrait
    need(portrait.close_up,"Gerçek portre denetimi açılamadı.")
    portrait.sliders["smile"].value=.57
    for part in parts.values():
        need(is_equal_approx(part.get_blend_shape_value(0),.57),
            "Gülümseme tek gerçek düğmeden baş/üç ağız yüzeyine gitmedi.")
    var metric:=distances(parts,approved) if approved or archived else {}
    if role=="kisi-25":
        portrait.gaze_slider.value=.61
        portrait.sliders["left_eye"].value=.39
        portrait.craft_sliders[0].value=.26
        var studio:Node=portrait.studio
        pick(studio.views,8)
        need(studio.mouth_row.visible,"Gerçek ağız yakından görünümü açılmadı.")
        pick(studio.mouth_picker,2)
        studio.mouth_strength.value=.68
        for label:String in PARTS:
            var mesh:MeshInstance3D=parts[label]
            need(is_equal_approx(mesh.get_blend_shape_value(0),.57) and
                is_equal_approx(mesh.get_blend_shape_value(1),.68),
                "Ağız A biçimi ve ayrı gülümseme gerçek ağda birlikte uygulanmadı.")
            for j in range(2,7):
                need(mesh.get_blend_shape_value(j)<.001,"Farklı bir ses biçimi kendiliğinden açıldı.")
        pick(studio.mouth_picker,3)
        for label:String in PARTS:
            var mesh:MeshInstance3D=parts[label]
            need(is_equal_approx(mesh.get_blend_shape_value(0),.57) and
                is_equal_approx(mesh.get_blend_shape_value(2),.68) and mesh.get_blend_shape_value(1)<.001,
                "A'dan E'ye geçtiğinde ayrı fiziksel şekiller veya gülümseme korunmadı.")
        for eye:MeshInstance3D in portrait.gaze_bindings:
            need(is_equal_approx(eye.get_blend_shape_value(1),.61),"Ağız biçimi gözün bakışına yazdı.")
        need(is_equal_approx(portrait.sliders["left_eye"].value,.39) and
            is_equal_approx(portrait.craft_mesh.get_blend_shape_value(1),.26),
            "Bağımsız sol göz kırpma ve yanak hareketi korunmadı.")
        studio.mouth_clear.pressed.emit()
        for label:String in PARTS:
            var mesh:MeshInstance3D=parts[label]
            need(is_equal_approx(mesh.get_blend_shape_value(0),.57),"Ağız geri al gülümsemeyi de silmemeli.")
            for j in range(1,7):
                need(mesh.get_blend_shape_value(j)<.001,"Ağız geri al gerçek önceki ağırlığı tutmadı.")
    portrait.trigger.pressed.emit()
    need(actor.global_transform==original and not portrait.close_up,"Portre kapanınca odanın karakteri değişti.")
    for label:String in PARTS:
        var mesh:MeshInstance3D=parts[label]
        need([mesh.skin,mesh.material_override,mesh.layers,mesh.visible]==raw[label],
            "Gülümseme geçici normal odaya malzeme, cilt veya katman taşıdı.")
        for j in mesh.get_blend_shape_count():
            need(mesh.get_blend_shape_value(j)<.001,"Kapandıktan sonra ağız hareketi odaya sızdı.")
    return {"temas_mm":metric,"onay":approved,"birlesik_diyalog":role=="kisi-25"}

func photo(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var image:=root.get_texture().get_image()
    if need(image!=null and not image.is_empty(),"Gerçek ağız önizleme görüntüsü alınmadı."):
        image.convert(Image.FORMAT_RGB8)
        need(image.save_png(path)==OK,"Native gülümseme doğrulaması görüntüsü yazılamadı.")

func raster(viewer:Node,folder:String,label:String)->void:
    for layer:Node in viewer.find_children("*","CanvasLayer",true,false):
        (layer as CanvasLayer).hide()
    for role:String in ["kisi-11","kisi-25"]:
        if not need(activate(viewer,role),"Aynı gerçek oynatıcı raster için seçilemedi."):return
        viewer.portrait.trigger.pressed.emit()
        var portrait:Node=viewer.portrait
        var studio:Node=portrait.studio
        pick(studio.views,8 if role=="kisi-25" else 0)
        await photo(folder.path_join("%s-notr-%s.png"%[role,label]))
        portrait.sliders["smile"].value=1.
        await photo(folder.path_join("%s-gulumse-%s.png"%[role,label]))
        if role=="kisi-25":
            if studio.has_method("request_smile_speech") and studio.smile_speech_row.visible:
                pick(studio.smile_speech_picker,1)
            else:
                portrait.sliders["smile"].value=.57
                pick(studio.mouth_picker,2)
                studio.mouth_strength.value=.68
            await photo(folder.path_join("%s-karisik-%s.png"%[role,label]))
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
        if issues.is_empty():print("AURA_SMILE_ATTACHMENT_GODOT_PIXELS_OK")
        viewer.free()
        quit(0 if issues.is_empty() else 5)
        return
    var report:Dictionary={}
    var all:bool="--hepsi" in args
    var archived:bool="--once" in args
    for role:String in WITNESSES:
        report[role]=examine(viewer,role,not archived and (all or role in ["kisi-1","kisi-11","kisi-25"]),archived)
        await process_frame
    if issues.is_empty():print("AURA_SMILE_ATTACHMENT_GODOT_OK: ",JSON.stringify(report))
    viewer.free()
    quit(0 if issues.is_empty() else 5)
