extends SceneTree
# Real packed meshes in live review, with existing dialogue and actor routes.
const ACTOR:="kisi-25"
const DEFAULT_STANCE:=["lip-upper","lip-lower","lip-seam"]
const CODES:={"a":1,"e":2,"i":3,"o":4,"u":5,"m":6}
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

func option(control:OptionButton,id:int)->void:
    var index:=control.get_item_index(id)
    need(index>=0,"İstenen gerçek görünüm/biçim düğmesi menüde yok: %d."%id)
    if index<0:return
    control.select(index)
    control.item_selected.emit(index)

func mouth(actor:Node3D)->Dictionary:
    var parts:Dictionary={}
    for candidate:Node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        var label:String=info.get("aura_dialogue_part","")
        if label not in DEFAULT_STANCE:continue
        need(not parts.has(label),"Gerçek ağız gövdesi aynı parçayı yineliyor.")
        parts[label]=mesh
    return parts

func values(parts:Dictionary)->Dictionary:
    var seen:Dictionary={}
    for label:String in DEFAULT_STANCE:
        if not parts.has(label):continue
        var item:MeshInstance3D=parts[label]
        var row:Array[float]=[]
        for i:int in item.get_blend_shape_count():
            row.append(item.get_blend_shape_value(i))
        seen[label]=row
    return seen

func pose(parts:Dictionary,expected:int)->void:
    for link:MeshInstance3D in parts.values():
        for i in range(1,7):
            var weight:=1. if i==expected else 0.
            need(is_equal_approx(link.get_blend_shape_value(i),weight),
                "Mevcut altı ağız biçiminin gerçek ağırlığı yanlış.")

func anatomy(parts:Dictionary)->Dictionary:
    var item:MeshInstance3D=parts["lip-seam"]
    var normal:PackedVector3Array=item.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
    var targets:Array=item.mesh.surface_get_blend_shape_arrays(0)
    var result:Dictionary={}
    for attribute in ["dinlen","a","e","i","o","u","m"]:
        var min_point:=Vector3(999.,999.,999.)
        var max_point:=-min_point
        var selected:PackedVector3Array=normal if attribute=="dinlen" else targets[CODES[attribute]][Mesh.ARRAY_VERTEX]
        need(selected.size()==normal.size() and selected.size()>=900,"Gerçek fiziksel ağız içi ayrıntısı taşınmadı.")
        var relative:bool=(item.mesh as ArrayMesh).blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
        for i:int in normal.size():
            var point:=normal[i]+selected[i] if relative and attribute!="dinlen" else selected[i]
            min_point=min_point.min(point)
            max_point=max_point.max(point)
        result[attribute]=max_point-min_point
    need(result["a"].y>result["dinlen"].y+.009 and result["m"].y<result["a"].y-.009,
        "Açık ve kapalı ağız içi gerçek anatomik farkını göstermiyor.")
    need(result["o"].x<result["a"].x*.85 and result["u"].x<result["o"].x*.83,
        "Yuvarlak büzülme gerçek ağız genişliğini değiştirmiyor.")
    return result

func projected(viewer:Node,bounds:AABB)->void:
    var area:Vector2=root.get_visible_rect().size
    for i in 8:
        var corner:=bounds.get_endpoint(i)
        var at:Vector2=viewer.camera.unproject_position(corner)
        need(not viewer.camera.is_position_behind(corner) and at.x>.06*area.x and at.x<.94*area.x
            and at.y>.06*area.y and at.y<.94*area.y,"Ağız içi gerçek yakın kadrajın dışına taştı.")

func camera_state(viewer:Node)->Array:
    var camera:Camera3D=viewer.camera
    return [camera.global_transform,camera.fov,camera.cull_mask,camera.environment,camera.near,camera.far]

func exercise(viewer:Node,actor:Node3D,parts:Dictionary,legacy:bool)->void:
    var studio:Node=viewer.portrait.studio
    var ordinary_camera:=camera_state(viewer)
    var original_position:=actor.global_transform
    viewer.portrait.trigger.pressed.emit()
    var in_menu:bool=studio.views.get_item_index(8)>=0
    need(in_menu!=legacy,"Ağız kontrolü yanlış karaktere sunuldu.")
    need(not studio.mouth_row.visible,"Arka plan yüz kadrajı istemeden ağız biçimini açtı.")
    if legacy:
        need(viewer.dialogue_button.visible,"Mevcut diyalog, ağız işçiliği onayından bağımsız oynatılabilmeli.")
        viewer.dialogue_button.pressed.emit()
        need(viewer.current_clip=="Diyalog" and viewer.active_players.size()==1,
            "Klasik oyuncunun eski klibi korunmadı.")
        viewer.portrait.trigger.pressed.emit()
        return
    if not in_menu:return
    var baseline:=values(parts)
    var extents:=anatomy(parts)
    option(studio.views,8)
    need(studio.mouth_row.visible and not studio.mouth_picker.disabled and studio.mouth_picker.item_count==8,
        "Gerçek ağız kadrajı nötr, altı biçim ve eski görünümü sunmalı.")
    projected(viewer,studio.mouth_bounds(actor))
    need(viewer.focus.distance_to(studio.mouth_bounds(actor).get_center())<.005,
        "Kamera seçilen oyuncunun ağzını değil başka bir yüzeyi hedefledi.")
    var old_pose:=values(parts)
    studio.request_mouth_shape(-1)
    studio.request_mouth_shape(99)
    need(values(parts)==old_pose,"Sınır dışı biçim, ağızda yazıma yol açtı.")
    for i in range(1,8):
        option(studio.mouth_picker,i)
        pose(parts,i-1)
    studio.mouth_clear.pressed.emit()
    need(values(parts)==baseline and studio.mouth_picker.selected==0,
        "Açık geri alma, normal biçimi bit düzeyinde döndürmedi.")
    # Keep a nonzero artist-supplied pose and all independent smile/gaze
    # channels. Interpolation begins from the real current pose, not zero.
    viewer.portrait.sliders["smile"].value=.47
    viewer.portrait.gaze_slider.value=.61
    for mesh:MeshInstance3D in parts.values():
        mesh.set_blend_shape_value(4,.21)
        mesh.set_blend_shape_value(6,.12)
    var authored:=values(parts)
    option(studio.mouth_picker,2)
    studio.mouth_strength.value=.50
    var blended:=values(parts)
    for label:String in DEFAULT_STANCE:
        need(is_equal_approx(blended[label][1],.5) and is_equal_approx(blended[label][4],.105)
            and is_equal_approx(blended[label][6],.06) and is_equal_approx(blended[label][0],authored[label][0]),
            "Geçici karışım asıl ifadeyi yanlış okudu veya gülümsemeyi yazdı.")
    for mesh:MeshInstance3D in viewer.portrait.gaze_bindings:
        need(absf(mesh.get_blend_shape_value(1)-.61)<.005,"Ağız görünümü bakış kanalına karıştı.")
    option(studio.views,5)
    need(values(parts)==authored and not studio.mouth_row.visible,
        "Göz kadrajına dönmek biçimi ve görünüm yetkisini geri almadı.")
    option(studio.views,8)
    option(studio.mouth_picker,2)
    viewer.dialogue_button.pressed.emit()
    need(viewer.current_clip=="Diyalog" and viewer.active_players.size()==1 and studio.mouth_picker.disabled,
        "Mevcut diyalog çalarken geçici ağız denetimi ayrı ayrı kilitlenmeli.")
    # Fixture O is the fifth authored frame; the regular timeline still owns it.
    viewer.scrub(4./7.)
    pose(parts,4)
    var playing:=values(parts)
    studio.request_mouth_shape(studio.mouth_picker.get_item_index(7))
    need(values(parts)==playing,"Kilitteyken yerel biçim, asıl oynatıcıyı bastırdı.")
    viewer.portrait.trigger.pressed.emit()
    need(values(parts)==playing and camera_state(viewer)==ordinary_camera and actor.global_transform==original_position,
        "Ağız yakın çekimini kapatmak oynatıcı, kamera veya iskeleti değiştirdi.")
    viewer.portrait.trigger.pressed.emit()
    option(studio.views,8)
    need(studio.mouth_picker.disabled,"Diyalog duraklatılmışken yeniden açma geçici biçimi etkinleştirdi.")
    viewer.select_cast(0)
    pose(parts,0)
    need(not studio.mouth_row.visible and not viewer.portrait.close_up,
        "Kadro görünümüne dönünce geçici ağız stüdyosu açık kaldı.")
    need(activate(viewer,ACTOR),"Temiz seçimden sonra oyuncu yeniden bulunamadı.")
    viewer.portrait.trigger.pressed.emit()
    option(studio.views,8)
    need(not studio.mouth_picker.disabled,"Sonlandırılan diyalog yeni geçici biçimi kilitledi.")
    projected(viewer,studio.mouth_bounds(viewer.cast_nodes[ACTOR]))
    print("AURA_MOUTH_STUDY_GEOMETRY: ",extents)

func screenshot(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var image:Image=root.get_texture().get_image()
    need(image!=null and not image.is_empty(),"Gerçek yerel ağız kadrajı oluşturulamadı.")
    if image==null or image.is_empty():return
    image.convert(Image.FORMAT_RGB8)
    need(image.save_png(path)==OK,"Yerel doğrulama görüntüsü yazılamadı.")

func raster(viewer:Node,folder:String)->void:
    need(DisplayServer.get_name()!="headless","Ağız biçimi pikseli için gerçek görüntü oluşturucu gerekli.")
    for lay:Node in viewer.find_children("*","CanvasLayer",true,false):
        (lay as CanvasLayer).hide()
    await screenshot(folder.path_join("oda-once.png"))
    viewer.portrait.trigger.pressed.emit()
    var studio:Node=viewer.portrait.studio
    option(studio.views,8)
    var bounds:AABB=studio.mouth_bounds(viewer.cast_nodes[ACTOR])
    projected(viewer,bounds)
    for shot in [[1,"notr"],[2,"a"],[3,"e"],[4,"i"],[5,"o"],[6,"u"],[7,"m"]]:
        option(studio.mouth_picker,shot[0])
        await screenshot(folder.path_join(shot[1]+".png"))
    viewer.dialogue_button.pressed.emit()
    viewer.scrub(1./7.)
    await screenshot(folder.path_join("a-klip.png"))
    viewer.portrait.trigger.pressed.emit()
    viewer.reset_transport()
    await screenshot(folder.path_join("oda-sonra.png"))

func run()->void:
    var args:=OS.get_cmdline_user_args()
    var legacy:bool="--klasik" in args
    var scene:=load("res://review.tscn") as PackedScene
    if not scene:
        quit(2)
        return
    var viewer:Node=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    need(not DirAccess.dir_exists_absolute("res://incoming"),"İnceleme, kaynak GLB'yi yeniden yüklememeli.")
    need(activate(viewer,ACTOR),"Onaylı kurgusal oyuncu bulunamadı.")
    if not issues.is_empty():
        quit(3)
        return
    var output:=args.find("--cek")
    if output>=0 and output+1<args.size():
        await raster(viewer,args[output+1])
    else:
        var actor:Node3D=viewer.cast_nodes[ACTOR]
        var parts:=mouth(actor)
        need(parts.size()==3,"Öyküde gerçek üç mevcut diyalog ağı gerekli.")
        if issues.is_empty():exercise(viewer,actor,parts,legacy)
        if not legacy:
            need(activate(viewer,"kisi-1"),"Ayrı onay kapsamı karşılaştırma oyuncusu eksik.")
            viewer.portrait.trigger.pressed.emit()
            need(viewer.portrait.studio.views.get_item_index(8)<0 and not viewer.portrait.studio.mouth_row.visible,
                "Yüz onayı olsa bile diyalogsuz oyuncuya ağız stüdyosu görünmemeli.")
    viewer.free()
    if issues.is_empty():
        print("AURA_MOUTH_STUDY_GODOT_OK: gerçek oyuncu, kamera, altı kanal, geçici geri alma ve klip kilidi; klasik=",legacy)
    quit(0 if issues.is_empty() else 5)
