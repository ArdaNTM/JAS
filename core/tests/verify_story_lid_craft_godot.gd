extends SceneTree
# Select the existing portal/slider controls and inspect actual packed meshes.
# Optional renderer witness stays on the fictional freshly generated actor.
const MARKER:="bicimli-goz-kapagi-1"
const SIDES:=["L-ust","L-alt","R-ust","R-alt"]
const ALLOWED:=["kisi-1","kisi-11","kisi-25"]
var issues:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(condition:bool,note:String)->void:
    if not condition:
        issues.append(note)
        printerr(note)

func activate(viewer:Node,role:String)->bool:
    for loc:int in viewer.data["locations"].size():
        if role not in viewer.data["locations"][loc]["cast"]:
            continue
        viewer.show_location(loc)
        for option:int in viewer.cast_picker.item_count:
            if viewer.cast_picker.get_item_metadata(option)!=role:
                continue
            viewer.cast_picker.select(option)
            viewer.cast_picker.item_selected.emit(option)
            return true
    return false

func nodes(actor:Node,want:String)->Array[MeshInstance3D]:
    var result:Array[MeshInstance3D]=[]
    for item:Node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=item as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_portrait_part","")==want:
            result.append(mesh)
        elif want=="lid":
            need(not info.has("aura_lid_contour"),"Göz kapağı tonu farklı ağa uygulandı.")
    return result

func pigment(mesh:MeshInstance3D,approved:bool,role:String)->int:
    var info:Dictionary=mesh.get_meta("extras",{})
    need((info.get("aura_lid_contour","")==MARKER)==approved,"%s: yanlış göz kapağı yetkisi."%role)
    need(is_instance_valid(mesh.skin) and mesh.mesh.get_surface_count()==1 and mesh.get_aabb().has_volume(),
        "%s: gerçek skinned göz kapağı eksik."%role)
    var arrays:Array=mesh.mesh.surface_get_arrays(0)
    var verts:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
    var material:=mesh.get_active_material(0) as BaseMaterial3D
    var raw=arrays[Mesh.ARRAY_COLOR]
    if not approved:
        need((raw==null or raw.size()==0) and verts.size()>=200 and verts.size()<=280 and not material.vertex_color_use_as_albedo,
            "%s: onaysız ya da eski göz yüzeyi değişti."%role)
        return 0
    var region:String=info.get("aura_lid_contour_region","")
    var roughness:float=.71 if region=="ust" else .74
    need(material!=null and material.vertex_color_use_as_albedo,
        "%s: taşınabilir göz kapağı tonu işleme motorunda etkin değil."%role)
    need(material!=null and absf(material.roughness-roughness)<.005,
        "%s: düzenlenebilir göz kapağı yüzeyi sertliği uyuşmadı."%role)
    if raw==null:
        need(false,"%s: gerçek göz kapağı renkleri eksik."%role)
        return 0
    var colors:PackedColorArray=raw
    need(500<=verts.size() and verts.size()<=900 and verts.size()==colors.size(),
        "%s: fiziksel göz kapağı noktaları tondan ayrıldı."%role)
    var bins:Dictionary={}
    for color:Color in colors:
        bins[color]=true
        need(absf(color.a-1.)<.003,"%s: göz kapağı örtüsü saydam bölge içeriyor."%role)
    need(bins.size()>=10,"%s: gerçek tonlar tek düz renge dönüştü."%role)
    return bins.size()

func living_controls(viewer:Node,role:String)->void:
    var portrait:Node=viewer.portrait
    var expressions=portrait.lid_bindings
    need((expressions.size()==2)==(role=="kisi-25"),"Göz açıklığı sadece asıl onaylı oyuncuda açılmalı.")
    if role!="kisi-25" or expressions.size()!=2:
        return
    var left:Array=expressions["L"]
    var right:Array=expressions["R"]
    need(left.size()==4 and right.size()==4,"İki gözde dörder eski ifade bağlantısı olmalı.")
    portrait.lid_sliders["L"].value=-.82
    portrait.lid_sliders["R"].value=.56
    portrait.sliders["left_eye"].value=.75
    portrait.gaze_slider.value=.61
    for binding:MeshInstance3D in left:
        need(absf(binding.get_blend_shape_value(1)-.205)<.005
            and binding.get_blend_shape_value(2)<.001,
            "Kırpma aynı gözün kısılmasını doğru bastırmadı.")
    for binding:MeshInstance3D in right:
        need(absf(binding.get_blend_shape_value(2)-.56)<.005 and binding.get_blend_shape_value(1)<.001,
            "Kırpma karşı gözün açıklığını değiştirdi.")
    for binding:MeshInstance3D in portrait.gaze_bindings:
        need(absf(binding.get_blend_shape_value(1)-.61)<.005,"Bakış mevcut göz kapağı ile çalışmadı.")
    for binding:MeshInstance3D in left+right:
        var targets:Array=binding.mesh.surface_get_blend_shape_arrays(0)
        var a:PackedVector3Array=targets[1][Mesh.ARRAY_VERTEX]
        var b:PackedVector3Array=targets[2][Mesh.ARRAY_VERTEX]
        var strongest:float=0.
        need(a.size()==b.size() and a.size()>=70,"Bağımsız göz kapağı hedefleri gerçek ağı kaybetti.")
        if a.size()!=b.size():continue
        for i:int in a.size():
            strongest=maxf(strongest,absf(a[i].y-b[i].y))
        need(.004<strongest and strongest<.021,"Açıklık hedefi gerçek gömülü ağı hareket ettirmedi veya aştı.")
    portrait.sliders["left_eye"].value=0.
    for binding:MeshInstance3D in left:
        need(absf(binding.get_blend_shape_value(1)-.82)<.005,"Kırpma bittiğinde önceki açıklığa dönülmedi.")
    viewer.select_cast(0)
    for binding:MeshInstance3D in left+right:
        for i:int in 3:
            need(binding.get_blend_shape_value(i)<.001,"Kadroyu değiştirince mimik eski oyuncuda kaldı.")

func inspect(viewer:Node,role:String,approved:bool)->Dictionary:
    need(activate(viewer,role),"%s: özgün oyuncu bulunamadı."%role)
    if not viewer.cast_nodes.has(role):
        return {}
    var actor:Node3D=viewer.cast_nodes[role]
    var saved:Transform3D=actor.global_transform
    viewer.portrait.trigger.pressed.emit()
    need(viewer.portrait.close_up,"%s: mevcut gerçek portre inceleme açılmadı."%role)
    var observed:Dictionary={}
    for mesh:MeshInstance3D in nodes(actor,"lid"):
        var info:Dictionary=mesh.get_meta("extras",{})
        var side:String=info.get("aura_face_side","")
        var region:="ust" if mesh.name.begins_with("Üst ") else "alt" if mesh.name.begins_with("Alt ") else ""
        var key:=side+"-"+region
        need(key in SIDES and not observed.has(key),"%s: dört farklı fiziksel kapak gerekli."%role)
        observed[key]=pigment(mesh,approved,role)
    need(observed.size()==4,"%s: Sağ/sol üst-alt kapakların gerçek modeli eksik."%role)
    living_controls(viewer,role)
    need(actor.global_transform.is_equal_approx(saved),"Geçici portre mimikleri oyuncuyu taşımamalı.")
    return observed

func capture(viewer:Node,folder:String,tag:String)->void:
    need(DisplayServer.get_name()!="headless","Yerel piksel denetimi için gerçek görüntü oluşturucu gerekli.")
    if not issues.is_empty():return
    for lay:Node in viewer.find_children("*","CanvasLayer",true,false):
        (lay as CanvasLayer).hide()
    for role:String in ["kisi-20","kisi-25"]:
        need(activate(viewer,role),"%s: sabit kamera için oyuncu seçilemedi."%role)
        if not issues.is_empty():return
        viewer.portrait.trigger.pressed.emit()
        var actor:Node3D=viewer.cast_nodes[role]
        for foreground:Node in viewer.active_room.find_children("*","MeshInstance3D",true,false):
            if not actor.is_ancestor_of(foreground):
                (foreground as MeshInstance3D).hide()
        var eye:MeshInstance3D
        for ocular:MeshInstance3D in nodes(actor,"eye"):
            if ocular.get_meta("extras",{}).get("aura_face_side","")=="R":
                eye=ocular
        need(eye!=null,"Sağ gerçek göz akı kamera için eksik.")
        if eye==null:return
        var center:Vector3=(eye.global_transform*eye.get_aabb()).get_center()+Vector3(0.,.004,0.)
        var camera:Camera3D=viewer.camera
        var facing:Vector3=actor.global_basis.z.normalized()
        camera.projection=Camera3D.PROJECTION_ORTHOGONAL
        camera.size=.117
        camera.global_position=center+facing*.74
        camera.look_at(center)
        for pose:String in (["notr","kisma"] if role=="kisi-25" else ["notr"]):
            if pose=="kisma":
                viewer.portrait.lid_sliders["R"].value=-1.
            await process_frame
            await RenderingServer.frame_post_draw
            await RenderingServer.frame_post_draw
            var image:Image=root.get_texture().get_image()
            need(image!=null and not image.is_empty(),"Sabit göz kapağı görüntüsü alınamadı.")
            if image==null or image.is_empty():return
            image.convert(Image.FORMAT_RGB8)
            need(image.save_png(folder.path_join(role+"-"+pose+"-"+tag+".png"))==OK,
                "Sabit Godot göz kapağı pikseli kaydedilemedi.")
        viewer.portrait.trigger.pressed.emit()
        camera.projection=Camera3D.PROJECTION_PERSPECTIVE
        await process_frame

func run()->void:
    var args:=OS.get_cmdline_user_args()
    var scene:=load("res://review.tscn") as PackedScene
    if not scene:
        quit(2)
        return
    var viewer:Node=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    need(not DirAccess.dir_exists_absolute("res://incoming"),"İnceleme, GLB kaynakları bırakılmadan yapılmalı.")
    var output:=args.find("--cek")
    if output>=0 and output+2<args.size():
        await capture(viewer,args[output+1],args[output+2])
        viewer.free()
        if issues.is_empty():
            print("AURA_LID_CRAFT_GODOT_PIXELS_OK")
        quit(0 if issues.is_empty() else 5)
        return
    var expected_all:bool="--tam" in args
    var expected_limited:bool="--sinirli" in args
    var seen:Dictionary={}
    for role:String in ["kisi-1","kisi-3","kisi-11","kisi-20","kisi-25"]:
        seen[role]=inspect(viewer,role,expected_all or (expected_limited and role in ALLOWED))
        await process_frame
    viewer.free()
    if issues.is_empty():
        print("AURA_LID_CRAFT_GODOT_OK: ",JSON.stringify(seen))
    quit(0 if issues.is_empty() else 5)
