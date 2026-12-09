extends SceneTree
# Actual exported project, not a reconstruction of the studio controls.
const STAMP:="tene-oturan-kapak-1"
const ROLES:=["kisi-1","kisi-11","kisi-16","kisi-20","kisi-25"]
var issues:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(value:bool,message:String)->bool:
    if not value:
        issues.append(message)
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

func view_at(button:OptionButton,id:int)->int:
    for position in button.item_count:
        if button.get_item_id(position)==id:return position
    return -1

func view_select(studio:Node,id:int)->void:
    var position:=view_at(studio.views,id)
    if not need(position>=0,"Native kamera seçeneği yok."):return
    studio.views.select(position)
    studio.views.item_selected.emit(position)

func lids(actor:Node3D)->Dictionary:
    var parts:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_portrait_part")!="lid":continue
        var side:=str(info.get("aura_face_side",""))
        var end:="upper" if mesh.name.begins_with("Üst ") else "lower"
        var key:=side+"-"+end
        if key in parts or side not in ["L","R"]:return {}
        parts[key]=mesh
    return parts

func eye_snapshot(actor:Node3D)->Dictionary:
    var snapshot:Dictionary={}
    for part in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=part as MeshInstance3D
        if mesh.get_blend_shape_count()==0:continue
        var values:=PackedFloat32Array()
        for i in mesh.get_blend_shape_count():
            values.append(mesh.get_blend_shape_value(i))
        snapshot[mesh.get_path()]=[values,mesh.material_override,mesh.skin,mesh.layers,mesh.visible]
    return snapshot

func eyes_inside(viewer:Node,actor:Node3D,which:String)->bool:
    var camera:Camera3D=viewer.camera
    var bounds:AABB=viewer.portrait.studio.lid_bounds(actor,which)
    var rect:=camera.get_viewport().get_visible_rect().grow(-5.)
    if viewer.portrait_detail_frame!=which or not bounds.has_volume():
        return false
    for end in range(8):
        var point:=bounds.get_endpoint(end)
        if camera.is_position_behind(point) or not rect.has_point(camera.unproject_position(point)):
            return false
    return true

func eye_positions(mesh:MeshInstance3D)->int:
    var surface:=mesh.mesh.surface_get_arrays(0)
    var vertices:PackedVector3Array=surface[Mesh.ARRAY_VERTEX]
    var color=surface[Mesh.ARRAY_COLOR]
    need(vertices.size()>=500 and vertices.size()==color.size(),"Rim gerçek düzenlenebilir ten ağını kaybetti.")
    var bins:Dictionary={}
    for p:Vector3 in vertices:
        if not p.is_finite():return 0
        bins[roundi(p.x*1000000.)]=true
    return bins.size()

func surface_mode(studio:Node,index:int)->void:
    studio.lid_surface_picker.select(index)
    studio.lid_surface_picker.item_selected.emit(index)

func inspect_surface_swap(viewer:Node,actor:Node3D,parts:Dictionary)->bool:
    var studio:Node=viewer.portrait.studio
    var original_view:Transform3D=viewer.camera.global_transform
    var original_pose:=eye_snapshot(actor)
    need(studio.lid_surface_picker.is_visible_in_tree() and studio.lid_surface_picker.item_count==2,
        "Gerçek iki kapak yüzeyi yakından ayrı seçilemiyor.")
    studio.request_surface(1)
    need(parts["R-upper"].material_override!=null and parts["R-lower"].material_override==null,
        "Nötr form seçilen gerçek üst ağdan farklı bir yüzeyi değiştirdi.")
    surface_mode(studio,1)
    need(studio.surface_target==parts["R-lower"] and parts["R-upper"].material_override==null
        and parts["R-lower"].material_override!=null and studio.surface_label.text=="Sağ alt göz kapağı",
        "Alt kapağa geçerken üst kapaktaki geçici inceleme malzemesi sızdı.")
    studio.request_surface(2)
    var pigment:=parts["R-lower"].material_override as BaseMaterial3D
    need(pigment!=null and pigment.vertex_color_use_as_albedo, "Alt kapak gerçek opak ten verisini göstermedi.")
    need(viewer.camera.global_transform==original_view, "Alt/üst malzeme seçimi gerçek kamera konumuna yazdı.")
    var switched:=eye_snapshot(actor)
    for key in original_pose:
        var after:Array=switched[key]
        need(after[0]==original_pose[key][0], "Alt/üst ten incelemesi fiziksel mimik ağırlıklarını değiştirdi.")
    studio.request_surface(0)
    need(eye_snapshot(actor)==original_pose, "Onaylı malzemeye dönüş önceki kaynak malzemeyi aynen geri yüklemedi.")
    studio.request_surface(1)
    view_select(studio,13)
    need(studio.lid_surface_picker.selected==1 and studio.surface_target==parts["L-lower"]
        and parts["R-lower"].material_override==null and parts["L-lower"].material_override!=null,
        "Sol/sağ kadraj geçişinde doğru alt kapak ve gerçek override korunmadı.")
    view_select(studio,5)
    need(not studio.lid_surface_picker.is_visible_in_tree() and parts["L-lower"].material_override==null
        and parts["R-lower"].material_override==null,
        "Normal göz kadrajına dönünce geçici kapak denetimi veya yüzey kaldı.")
    return true

func inspect(viewer:Node,role:String,approved:bool,expressions:bool)->Dictionary:
    if not need(activate(viewer,role),"%s: onaylı oyuncu seçilemedi."%role):return {}
    var actor:Node3D=viewer.cast_nodes[role]
    var original:=actor.global_transform
    var parts:=lids(actor)
    if not need(parts.size()==4,"Dört gerçek skinned göz kapağı gerekli."):return {}
    var prior:=eye_snapshot(actor)
    var fitted:=0
    for label:String in parts:
        var mesh:MeshInstance3D=parts[label]
        var info:Dictionary=mesh.get_meta("extras",{})
        var new:bool=info.get("aura_lid_attachment")==STAMP
        need(new==approved and mesh.skin!=null and mesh.get_blend_shape_count()==(3 if expressions else 1),
            "Tek seçim arşiv kapsamı veya gerçek kapak ifadesi değişti.")
        if approved:
            need(eye_positions(mesh)==25,"Native gövde içe aktarması 25 gerçek kapak sütununu kaybetti.")
            fitted+=1
    viewer.portrait.trigger.pressed.emit()
    var portrait:Node=viewer.portrait
    var studio:Node=portrait.studio
    need(portrait.close_up and (view_at(studio.views,13)>=0)==approved and (view_at(studio.views,14)>=0)==approved,
        "Tek göz yakın planı yalnız çift onaylı tam kapak çifti için görünmeli.")
    if approved:
        portrait.sliders["left_eye"].value=.47
        portrait.lid_sliders["L"].value=-.82
        portrait.lid_sliders["R"].value=.56
        if role=="kisi-25":
            portrait.gaze_slider.value=.61
            portrait.brow_sliders["R"].value=.42
        var current:=eye_snapshot(actor)
        view_select(studio,13)
        var left:Vector3=viewer.camera.global_position
        need(eyes_inside(viewer,actor,"kapak-sol") and studio.surface_target==parts["L-upper"]
            and studio.surface_label.text=="Sol üst göz kapağı",
            "Sol yakın plan gerçek seçili üst/alt kapağı aynı kadrajda göstermedi.")
        view_select(studio,14)
        need(eyes_inside(viewer,actor,"kapak-sag") and studio.surface_target==parts["R-upper"]
            and left.distance_to(viewer.camera.global_position)>.08,
            "Sağ yakın plan gerçek farklı seçili kapağı göstermedi.")
        need(eye_snapshot(actor)==current,"Kamera değişimi mevcut kapak, bakış veya kaşa yazdı.")
        portrait.sliders["left_eye"].value=1.
        for mesh:MeshInstance3D in portrait.lid_bindings["L"]:
            need(is_equal_approx(mesh.get_blend_shape_value(0),1.) and mesh.get_blend_shape_value(1)<.001,
                "Kontrol gerçek kapak kapanışını tamamlayamadı.")
        for mesh:MeshInstance3D in portrait.lid_bindings["R"]:
            need(mesh.get_blend_shape_value(0)<.001 and is_equal_approx(mesh.get_blend_shape_value(2),.56),
                "Sol kırpma diğer gözün açıklığını bozdu.")
        portrait.sliders["left_eye"].value=.47
        need(eye_snapshot(actor)==current,"Kırpmadan sonra önceki gerçek göz ifadesi geri gelmedi.")
        inspect_surface_swap(viewer,actor,parts)
    portrait.trigger.pressed.emit()
    need(actor.global_transform==original and not portrait.close_up and eye_snapshot(actor)==prior,
        "Portre kapanınca kaynak sahne, malzeme veya diğer ifade değişti.")
    return {"kapak":fitted,"onay":approved,"kamera":2 if approved else 0}

func resize_preview(size:Vector2i)->bool:
    root.size=size
    root.content_scale_aspect=Window.CONTENT_SCALE_ASPECT_EXPAND
    root.content_scale_size=size
    await process_frame
    await process_frame
    return Vector2i(root.get_visible_rect().size)==size

func actual_pose_is_framed(viewer:Node,actor:Node3D,side:String)->int:
    # Read the actual arrays and active live shape values; do not reuse the
    # cached production envelope as its own test.
    var camera:Camera3D=viewer.camera
    var viewport:=camera.get_viewport().get_visible_rect().grow(-5.)
    var total:=0
    var parts:=lids(actor)
    for edge:String in ["upper","lower"]:
        var mesh:MeshInstance3D=parts[side+"-"+edge]
        var base:PackedVector3Array=mesh.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
        var targets:=mesh.mesh.surface_get_blend_shape_arrays(0)
        var relative:bool=(mesh.mesh as ArrayMesh).blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
        for index:int in base.size():
            var start:=base[index]
            var point:=start
            for key in targets.size():
                var zone:PackedVector3Array=targets[key][Mesh.ARRAY_VERTEX]
                var delta:=zone[index] if relative else zone[index]-start
                point+=delta*mesh.get_blend_shape_value(key)
            var absolute:=mesh.global_transform*point
            if camera.is_position_behind(absolute) or not viewport.has_point(camera.unproject_position(absolute)):
                return 0
            total+=1
    return total

func moving_preview(viewer:Node,actor:Node3D,side:String)->int:
    var portrait:Node=viewer.portrait
    var id:="left_eye" if side=="L" else "right_eye"
    var saved:=float(portrait.sliders[id].value)
    var aperture:=float(portrait.lid_sliders[side].value)
    var start:Transform3D=viewer.camera.global_transform
    var points:=0
    for test in [[0.,1.],[.63,-.82],[1.,0.]]:
        portrait.lid_sliders[side].value=test[1]
        portrait.sliders[id].value=test[0]
        var seen:=actual_pose_is_framed(viewer,actor,side)
        need(seen>=1000 and viewer.camera.global_transform==start,
            "Gerçek açma/kısma/kırpma noktaları aynı tek göz merceğinde sığmadı.")
        points+=seen
    portrait.sliders[id].value=saved
    portrait.lid_sliders[side].value=aperture
    return points

func reflow(viewer:Node,limited:bool)->Array:
    var result:Array=[]
    if not need(activate(viewer,"kisi-25"),"Çift onaylı tekrar kadraja alınamadı."):return result
    var actor:Node3D=viewer.cast_nodes["kisi-25"]
    var portrait:Node=viewer.portrait
    var studio:Node=portrait.studio
    portrait.trigger.pressed.emit()
    portrait.sliders["right_eye"].value=.39
    portrait.gaze_slider.value=-.58
    var prior:=eye_snapshot(actor)
    for scan in [[Vector2i(430,640),13,"kapak-sol"],[Vector2i(950,620),14,"kapak-sag"]]:
        view_select(studio,scan[1])
        var sized:bool=await resize_preview(scan[0])
        need(sized and eyes_inside(viewer,actor,scan[2]) and eye_snapshot(actor)==prior,
            "Aktif gerçek kapak kadrajı dar/geniş pencereye yerleşirken poz değişti.")
        var n:=moving_preview(viewer,actor,"L" if scan[1]==13 else "R")
        need(eye_snapshot(actor)==prior and n>=3000,"Üç gerçek kapak pozu sonraki önizlemeye taşındı.")
        result.append({"boyut":scan[0],"acilim":scan[1],"nokta_ornekleri":n})
    if limited:
        if not need(activate(viewer,"kisi-16"),"Sadece göz ifadesi onaylı karşı örnek açılmadı."):return result
        portrait.trigger.pressed.emit()
        need(view_at(studio.views,13)<0 and view_at(studio.views,14)<0
            and studio.lid_sections.is_empty() and viewer.portrait_detail_frame.is_empty(),
            "Kapatmadan oyuncu değişiminde önceki tek göz merceği taşındı.")
        portrait.sliders["left_eye"].value=.56
        for mesh:MeshInstance3D in portrait.lid_bindings["L"]:
            need(is_equal_approx(mesh.get_blend_shape_value(0),.56),"Arşiv göz kontrolü yanlışlıkla kilitlendi.")
        portrait.trigger.pressed.emit()
    else:
        portrait.trigger.pressed.emit()
    return result

func photo(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var pic:=root.get_texture().get_image()
    if need(pic!=null and not pic.is_empty(),"Gerçek kapak önizleme görüntüsü alınmadı."):
        pic.convert(Image.FORMAT_RGB8)
        need(pic.save_png(path)==OK,"Native kapak görüntüsü yazılamadı.")

func raster(viewer:Node,folder:String,label:String)->void:
    var layers:=viewer.find_children("*","CanvasLayer",true,false)
    for layer:Node in layers:
        (layer as CanvasLayer).hide()
    for role:String in ["kisi-11","kisi-25"]:
        if not need(activate(viewer,role),"Aynı gerçek oynatıcı raster için seçilemedi."):return
        viewer.portrait.trigger.pressed.emit()
        var portrait:Node=viewer.portrait
        var studio:Node=portrait.studio
        view_select(studio,5)
        for shot in [[0.,"acik"],[.63,"ara"],[1.,"kapali"]]:
            portrait.sliders["left_eye"].value=shot[0]
            portrait.sliders["right_eye"].value=shot[0]
            await photo(folder.path_join("%s-%s-%s.png"%[role,shot[1],label]))
        if view_at(studio.views,13)>=0 and view_at(studio.views,14)>=0:
            portrait.sliders["left_eye"].value=.43
            portrait.sliders["right_eye"].value=.43
            for view in [[13,"sol"],[14,"sag"]]:
                view_select(studio,view[0])
                await photo(folder.path_join("%s-%s-%s.png"%[role,view[1],label]))
            studio.request_surface(1)
            for pick in [[0,"ust"],[1,"alt"]]:
                # The actual pick is only accepted when the panel is visible;
                # hide chrome after the interaction for a clean evidence crop.
                for layer:Node in layers:(layer as CanvasLayer).show()
                surface_mode(studio,pick[0])
                for layer:Node in layers:(layer as CanvasLayer).hide()
                await photo(folder.path_join("%s-%s-nötr-%s.png"%[role,pick[1],label]))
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
        if issues.is_empty():print("AURA_LID_ATTACHMENT_GODOT_PIXELS_OK")
        viewer.free()
        quit(0 if issues.is_empty() else 5)
        return
    var report:Dictionary={}
    var all:bool="--hepsi" in args
    var archived:bool="--once" in args
    for role:String in ROLES:
        report[role]=inspect(viewer,role,not archived and (all or role in ["kisi-1","kisi-11","kisi-25"]),
            all or archived or role=="kisi-1" or role=="kisi-11" or role=="kisi-16" or role=="kisi-25")
        await process_frame
    if not archived and "--pencere" in args:report["yeniden_kadraj"]=await reflow(viewer,not all)
    if issues.is_empty():print("AURA_LID_ATTACHMENT_GODOT_OK: ",JSON.stringify(report))
    viewer.free()
    quit(0 if issues.is_empty() else 5)
