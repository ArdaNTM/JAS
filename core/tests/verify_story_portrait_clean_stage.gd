extends SceneTree
# Actual exported viewer, production controls, portable actors; no stubs.
const MASK:=1 << 19
const ROLE:="kisi-25"
var issues:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func check(ok:bool,reason:String)->void:
    if not ok:
        issues.append(reason)
        printerr(reason)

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

func option(control:OptionButton,index:int)->void:
    control.select(index)
    control.item_selected.emit(index)

func main_key(viewer:Node)->DirectionalLight3D:
    for node:Node in viewer.get_children():
        if node is DirectionalLight3D:return node as DirectionalLight3D
    return null

func scope(viewer:Node)->Dictionary:
    var key:=main_key(viewer)
    return {"layer":viewer.camera.cull_mask,"environment":viewer.camera.environment,
        "color":key.light_color,"energy":key.light_energy,"shadows":key.shadow_enabled,"light_layer":key.layers,
        "keep":viewer.camera.keep_aspect,"near":viewer.camera.near,"far":viewer.camera.far}

func room_inputs(room:Node3D)->Dictionary:
    var children:Dictionary={}
    for candidate:Node in room.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        children[mesh]=[mesh.layers,mesh.visible,mesh.material_override,mesh.mesh,mesh.skin,mesh.transform]
    return children

func light_inputs(room:Node3D)->Dictionary:
    var lamps:Dictionary={}
    for candidate:Node in room.find_children("*","Light3D",true,false):
        var lamp:=candidate as Light3D
        lamps[lamp]=[lamp.light_energy,lamp.light_color,lamp.light_cull_mask,lamp.visible,lamp.shadow_enabled]
    return lamps

func visible_role_only(viewer:Node,actor:Node3D,protected:Dictionary)->int:
    var visible:=0
    var gear:=0
    var obstruction:=0
    var mask:int=viewer.camera.cull_mask
    for mesh:MeshInstance3D in protected:
        var info:Dictionary=mesh.get_meta("extras",{})
        var role_mesh:=actor.is_ancestor_of(mesh)
        var shown:bool=(mesh.layers & mask)!=0
        if not role_mesh or not info.has("aura_portrait_part"):
            if shown:obstruction+=1
            if mesh.name.begins_with("Akustik kulaklık") and role_mesh:gear+=1
        else:
            if not shown:continue
            visible+=1
            if String(info["aura_portrait_part"]) in ["eye","lid","iris","pupil","face"]:
                check(mesh.skin!=null,"Seçili göz/ten, gerçek iskeletli yüzeyden çıkılmamalı.")
        var before:Array=protected[mesh]
        check(mesh.visible==before[1] and mesh.material_override==before[2]
            and mesh.mesh==before[3] and mesh.skin==before[4] and mesh.transform==before[5],
            "Kamera katmanı ağ, görünürlük, iskelet veya malzeme kaynağı değiştirdi.")
    check(gear>=2,"Daha önce yüzü kapatan gerçek özgün ekipman tanığı sahnede yok.")
    check(visible>=19 and obstruction==0,"Yalnız seçili portre görünmeli; ekipman/oyuncu/oda taşmamalı.")
    return visible

func assert_eye_fit(viewer:Node,actor:Node3D)->void:
    var stage:Vector2=root.get_visible_rect().size
    var sides:Dictionary={}
    for candidate:Node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_portrait_part") not in ["eye","lid"]:
            continue
        var side:String=info.get("aura_face_side","")
        var bounds:AABB=mesh.global_transform*mesh.get_aabb()
        if info.get("aura_portrait_part")=="eye":
            sides[side]=true
        for i:int in 8:
            var corner:Vector3=bounds.get_endpoint(i)
            var pixel:Vector2=viewer.camera.unproject_position(corner)
            check(not viewer.camera.is_position_behind(corner) and pixel.is_finite()
                and pixel.x>.03*stage.x and pixel.x<.97*stage.x
                and pixel.y>.03*stage.y and pixel.y<.97*stage.y,
                "Göz hizası, dar/geniş portre kadrajında üst-alt gerçek kapakları kesiyor.")
    check(sides.size()==2,"İki gözün skinned açılım kutusu gerekli.")

func capture(path:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    var frame:Image=root.get_texture().get_image()
    check(frame!=null and not frame.is_empty(),"Gerçek yerel Godot karesi eksik.")
    if frame==null or frame.is_empty():return
    frame.convert(Image.FORMAT_RGB8)
    check(frame.save_png(path)==OK,"Görüntü yerel doğrulama dizinine yazılamadı.")

func closeups(viewer:Node,folder:String,suffix:String)->void:
    for lay:Node in viewer.find_children("*","CanvasLayer",true,false):
        (lay as CanvasLayer).hide()
    check(activate(viewer,ROLE),"Asıl portre yakın çekiminde özgün oyuncu yok.")
    if not issues.is_empty():return
    var actor:Node3D=viewer.cast_nodes[ROLE]
    option(viewer.portrait.studio.views,0)
    await capture(folder.path_join("oda-"+suffix+".png"))
    viewer.portrait.trigger.pressed.emit()
    option(viewer.portrait.studio.views,5)
    await capture(folder.path_join("goz-"+suffix+".png"))
    viewer.portrait.lid_sliders["R"].value=-1.
    await capture(folder.path_join("kisma-"+suffix+".png"))
    # Independent equal-geometry comparison: retain actual product selection,
    # environment and layer, but lock the same real right-eye camera for A/B.
    var eye:MeshInstance3D
    for item:Node in actor.find_children("*","MeshInstance3D",true,false):
        var info:Dictionary=item.get_meta("extras",{})
        if info.get("aura_portrait_part")=="eye" and info.get("aura_face_side")=="R":
            eye=item as MeshInstance3D
    check(eye!=null,"Eş kadraj için sağ gerçek göz gerekli.")
    if eye==null:return
    var camera:Camera3D=viewer.camera
    var center:Vector3=(eye.global_transform*eye.get_aabb()).get_center()+Vector3(0.,.004,0.)
    camera.projection=Camera3D.PROJECTION_ORTHOGONAL
    camera.size=.117
    camera.global_position=center+actor.global_basis.z.normalized()*.74
    camera.look_at(center)
    await capture(folder.path_join("sabit-"+suffix+".png"))
    camera.projection=Camera3D.PROJECTION_PERSPECTIVE
    viewer.portrait.trigger.pressed.emit()
    await capture(folder.path_join("oda-donus-"+suffix+".png"))

func run()->void:
    var scene:=load("res://review.tscn") as PackedScene
    if not scene:
        quit(2)
        return
    var viewer:Node=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    check(not DirAccess.dir_exists_absolute("res://incoming"),"İnceleme, GLB kaynakları bırakılmadan yapılmalı.")
    var args:=OS.get_cmdline_user_args()
    var output:=args.find("--cek")
    if output>=0 and output+2<args.size():
        await closeups(viewer,args[output+1],args[output+2])
        viewer.free()
        if issues.is_empty():
            print("AURA_PORTRAIT_CLEAN_STAGE_PIXELS_OK")
        quit(0 if issues.is_empty() else 5)
        return
    check(activate(viewer,ROLE),"Onaylı özgün oyuncu seçilemiyor.")
    if not issues.is_empty():
        quit(3)
        return
    var room:Node3D=viewer.active_room
    var actor:Node3D=viewer.cast_nodes[ROLE]
    var snapshot:=room_inputs(room)
    var lamps:=light_inputs(room)
    var original:=scope(viewer)
    var initial_transform:=actor.global_transform
    viewer.portrait.trigger.pressed.emit()
    check(viewer.portrait.close_up and viewer.camera.cull_mask==MASK,"Gerçek portre temiz kamera alanına geçmedi.")
    var adjusted:=scope(viewer)
    check(adjusted["environment"]!=original["environment"] and adjusted["energy"]<original["energy"]*.50
        and not adjusted["shadows"] and (int(adjusted["light_layer"]) & MASK)!=0,
        "Dengeli geçici ışık temiz portre katmanına ulaşmadı.")
    check(adjusted["near"]==original["near"] and adjusted["far"]==original["far"] and adjusted["keep"]==original["keep"],
        "Portre ışığı dışından kamera kırpma güvenliği değişti.")
    var shown:=visible_role_only(viewer,actor,snapshot)
    var studio=viewer.portrait.studio
    option(studio.views,5)
    assert_eye_fit(viewer,actor)
    option(studio.profiles,2)
    for candidate:Node in studio.rig.get_children():
        var artist_light:=candidate as OmniLight3D
        check(artist_light.visible and (artist_light.layers & MASK)!=0 and artist_light.light_cull_mask==MASK,
            "Seçilen geçici ışık gerçek portre kamerasından kayboldu.")
    option(studio.profiles,0)
    viewer.portrait.lid_sliders["R"].value=-.77
    viewer.portrait.gaze_slider.value=.61
    var eye_bind:Array=viewer.portrait.lid_bindings["R"]
    for mesh:MeshInstance3D in eye_bind:
        check(absf(mesh.get_blend_shape_value(1)-.77)<.005,"Temiz katmanda gerçek kısma şekli çalışmıyor.")
    for mesh:MeshInstance3D in viewer.portrait.gaze_bindings:
        check(absf(mesh.get_blend_shape_value(1)-.61)<.005,"Temiz katmanda gerçek bakış yönü çalışmıyor.")
    var material:Material=viewer.portrait.face.material_override
    option(studio.surface,1)
    check(viewer.portrait.face.material_override!=material,"Temiz portre içinde asıl biçim inceleme düğmesi çalışmıyor.")
    option(studio.surface,0)
    check(viewer.portrait.face.material_override==material,"Asıl yüz malzemesi aynen dönmedi.")
    option(studio.views,7)
    check(viewer.camera.fov<=32. and viewer.camera.cull_mask==MASK,"Kulak yakın kadrajı temiz portreden çıkmamalı.")
    viewer.portrait.trigger.pressed.emit()
    await process_frame
    check(scope(viewer)==original and room_inputs(room)==snapshot and light_inputs(room)==lamps
        and initial_transform==actor.global_transform,"Kapatma oda, görünüm, ışık ya da gerçek karakter girdilerini korumadı.")
    var blocker:MeshInstance3D
    for mesh:MeshInstance3D in snapshot:
        if not actor.is_ancestor_of(mesh):
            blocker=mesh
            break
    if is_instance_valid(blocker):
        blocker.layers|=MASK
        viewer.portrait.trigger.pressed.emit()
        check(not is_instance_valid(studio.rig) and scope(viewer)==original and not studio.views.disabled,
            "Katman meşgulken kamera ya da asıl ışık değiştirilmemeli.")
        viewer.portrait.trigger.pressed.emit()
        blocker.layers=snapshot[blocker][0]
    viewer.portrait.trigger.pressed.emit()
    viewer.select_cast(0)
    await process_frame
    check(scope(viewer)==original and room_inputs(room)==snapshot,"Kadroya dönmek temiz kamera alanını korumamalı.")
    check(activate(viewer,ROLE),"Mekân değişiminde özgün roller kayboldu.")
    viewer.portrait.trigger.pressed.emit()
    viewer.show_location((viewer.current_location+1)%viewer.data["locations"].size())
    await process_frame
    check(scope(viewer)==original and not viewer.portrait.close_up,"Oda değişimi kamera ve ışığı eski haline döndürmedi.")
    viewer.free()
    if issues.is_empty():
        print("AURA_PORTRAIT_CLEAN_STAGE_OK: ",shown," gerçek seçili yüzey; dört geri alma koşulu, göz ve kulak.")
    quit(0 if issues.is_empty() else 5)
