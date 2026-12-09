extends SceneTree
# Real packed meshes in live review. No capture is written by the feature.
const ACTOR:="kisi-25"
const MOUTH:=["lip-upper","lip-lower","lip-seam"]
var problems:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(ok:bool,note:String)->void:
    if not ok:
        problems.append(note)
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

func portrait_parts(actor:Node3D)->Dictionary:
    var parts:Dictionary={}
    for candidate:Node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_dialogue_part","") not in MOUTH:continue
        var item:String=info["aura_dialogue_part"]
        need(not parts.has(item),"Gerçek ağız gövdesi aynı parçayı yineliyor.")
        parts[item]=mesh
    return parts

func value_map(parts:Dictionary)->Dictionary:
    var saved:Dictionary={}
    for label:String in parts:
        var mesh:MeshInstance3D=parts[label]
        var row:Array[float]=[]
        for i in mesh.get_blend_shape_count():
            row.append(mesh.get_blend_shape_value(i))
        saved[label]=row
    return saved

func mounted(viewer:Node,actor:Node3D)->Variant:
    viewer.portrait.trigger.pressed.emit()
    var studio:Node=viewer.portrait.studio
    option(studio.views,8)
    need(studio.mouth_row.visible and not studio.mouth_compare.disabled,
        "Karşılaştırma yalnız onaylı ağız yakın planında görünmeli.")
    studio.mouth_compare.button_pressed=true
    var gallery=studio._mouth_comparison
    need(is_instance_valid(gallery) and gallery.panes.size()==2,
        "İki gerçek bağımsız Godot portre görünümü oluşmadı.")
    if not is_instance_valid(gallery):return null
    var view_a:SubViewport=gallery.panes[0]["viewport"]
    var view_b:SubViewport=gallery.panes[1]["viewport"]
    need(view_a.find_world_3d()!=view_b.find_world_3d() and view_a.find_world_3d()!=actor.get_world_3d()
        and view_b.find_world_3d()!=actor.get_world_3d(),
        "Karşılaştırma oda ve oyun dünyasına yeni oyuncu eklememeli.")
    var displays:Array[Node]=gallery.find_children("*","TextureRect",true,false)
    need(displays.size()==2,"İki gerçek görüntü portre panelinde yer almıyor.")
    if displays.size()==2:
        for i in 2:
            var texture_display:=displays[i] as TextureRect
            var displayed:SubViewport=gallery.panes[i]["viewport"]
            need(texture_display.is_visible_in_tree() and texture_display.texture==displayed.get_texture(),
                "Görünen A/B paneli canlı aynı kemik görüntülerine bağlı değil.")
    return gallery

func exact_panes(gallery:Variant,viewer:Node,actor:Node3D,parts:Dictionary)->void:
    for i in gallery.panes.size():
        var pane:Dictionary=gallery.panes[i]
        var root_copy:Node3D=pane["root"]
        var camera:Camera3D=pane["camera"]
        need(root_copy!=actor and root_copy.process_mode==Node.PROCESS_MODE_DISABLED
            and not viewer.active_room.is_ancestor_of(root_copy),
            "Asıl oyuncu yerine hareketsiz, odadan ayrı bir inceleme kopyası gerekli.")
        need(camera.global_transform==viewer.camera.global_transform
            and is_equal_approx(camera.fov,viewer.camera.fov)
            and camera.cull_mask==viewer.camera.cull_mask,
            "A ve B aynı gerçek yakın kadraja bağlanmadı.")
        need(root_copy.global_transform==actor.global_transform,"Eş kadraj, oyuncunun asıl konumunu kopyalamadı.")
        var live_rig:Skeleton3D=gallery.source_skeleton.get_ref()
        var pane_rig:Skeleton3D=pane["rig"]
        need(live_rig!=pane_rig and live_rig.get_bone_count()==pane_rig.get_bone_count(),
            "Her görünüm kendi gerçek iskeletine sahip olmalı.")
        for bone in live_rig.get_bone_count():
            need(live_rig.get_bone_pose_position(bone).is_equal_approx(pane_rig.get_bone_pose_position(bone))
                and live_rig.get_bone_pose_rotation(bone).is_equal_approx(pane_rig.get_bone_pose_rotation(bone)),
                "Eş kadraj, gerçek kemik konumu ya da dönüşünü kaybetti.")
        var mirrored:Dictionary={}
        for label:String in parts:
            var raw:MeshInstance3D=parts[label]
            var mirror:MeshInstance3D=pane["geometry"][actor.get_path_to(raw)]
            mirrored[label]=mirror
            need(mirror!=raw and mirror.mesh==raw.mesh and mirror.skin==raw.skin,
                "Gerçek deri/diş/dil yerine düz görsel gösterildi.")
            for j in raw.get_blend_shape_count():
                var weight:=0. if i==0 and j>0 else raw.get_blend_shape_value(j)
                need(is_equal_approx(mirror.get_blend_shape_value(j),weight),
                    "A nötr ya da B geçerli ağız ifadesinin gerçek biçimi uyuşmadı.")
        need(mirrored.size()==3,"A/B yalnız iki boyutlu görsel değil üç gerçek bağlı ağız ağı içermeli.")

func consent_other(viewer:Node)->void:
    need(activate(viewer,"kisi-1"),"Ayrı onay kapsamı için karşılaştırılan özgün rol yok.")
    viewer.portrait.trigger.pressed.emit()
    need(viewer.portrait.studio.views.get_item_index(8)<0 and not viewer.portrait.studio.mouth_compare.is_visible_in_tree(),
        "Diyalog onayı olmayan oyuncu A/B ağız kıyasına girememeli.")

func interactive(viewer:Node,actor:Node3D,parts:Dictionary)->void:
    var original:=value_map(parts)
    var before_room:Array[Node]=viewer.active_room.find_children("*","MeshInstance3D",true,false)
    var studio:Node=viewer.portrait.studio
    var gallery=mounted(viewer,actor)
    if gallery==null:return
    exact_panes(gallery,viewer,actor,parts)
    need(value_map(parts)==original,"A/B görünümünü açmak asıl oyuncuya yazdı.")
    option(studio.mouth_picker,2)
    var source_a:=value_map(parts)
    exact_panes(gallery,viewer,actor,parts)
    need(source_a==value_map(parts),"Nötr A görünümü asıl açık ağız biçimini sildi.")
    studio.mouth_strength.value=.42
    var source_partial:=value_map(parts)
    exact_panes(gallery,viewer,actor,parts)
    need(source_partial==value_map(parts),"Gerçek karışım karşılaştırmada yanlış değere döndü.")
    viewer.portrait.sliders["smile"].value=.47
    viewer.portrait.gaze_slider.value=.61
    await create_timer(.22).timeout
    exact_panes(gallery,viewer,actor,parts)
    var root_rig:Skeleton3D=gallery.source_skeleton.get_ref()
    var original_bone:=root_rig.get_bone_pose_position(0)
    root_rig.set_bone_pose_position(0,original_bone+Vector3(.003,-.002,0.))
    await create_timer(.22).timeout
    exact_panes(gallery,viewer,actor,parts)
    root_rig.set_bone_pose_position(0,original_bone)
    var source_after:=value_map(parts)
    var live:Dictionary=gallery.panes[1]["geometry"]
    var open_lip:MeshInstance3D=live[actor.get_path_to(parts["lip-upper"])]
    need(is_equal_approx(open_lip.get_blend_shape_value(0),.47),
        "Geçerli gülümseme güncellemesi görüntü kopyasında dondu.")
    studio.mouth_compare.button_pressed=false
    await process_frame
    need(not is_instance_valid(gallery) and value_map(parts)==source_after,
        "A/B kapanışı kopyaları ya da asıl ağız biçimini değiştirdi.")
    studio.mouth_compare.button_pressed=true
    gallery=studio._mouth_comparison
    need(is_instance_valid(gallery),"Daha önce kapatılan A/B tekrar açılamadı.")
    if not is_instance_valid(gallery):return
    option(studio.views,5)
    await process_frame
    need(not is_instance_valid(gallery) and not studio.mouth_row.visible
        and not studio.mouth_compare.button_pressed,"Göz kadrajı A/B kopyalarını kaldıramadı.")
    option(studio.views,8)
    studio.mouth_compare.button_pressed=true
    gallery=studio._mouth_comparison
    viewer.dialogue_button.pressed.emit()
    await process_frame
    need(not is_instance_valid(gallery) and viewer.current_clip=="Diyalog"
        and studio.mouth_compare.disabled and not studio.mouth_compare.button_pressed,
        "Asıl diyalog, ayrı ağız görünümünü güvenli şekilde kesmedi.")
    viewer.scrub(4./7.)
    need(is_equal_approx(parts["lip-seam"].get_blend_shape_value(4),1.),
        "A/B incelemesinden sonra asıl O zaman anahtarı bozuldu.")
    viewer.select_cast(0)
    need(viewer.active_room.find_children("*","MeshInstance3D",true,false)==before_room,
        "Odada karşılaştırma kopyası / yeni ağ kalmış.")
    need(value_map(parts)==original,"Normal görünüme dönmek eski ağız ağırlıklarını geri almadı.")
    consent_other(viewer)

func render_panes(gallery:Variant,folder:String,left:String,right:String)->void:
    await process_frame
    await RenderingServer.frame_post_draw
    await RenderingServer.frame_post_draw
    for i in 2:
        var frame:Image=gallery.panes[i]["viewport"].get_texture().get_image()
        need(frame!=null and not frame.is_empty(),"Gerçek bağımsız render görüntüsü alınamadı.")
        if frame==null or frame.is_empty():return
        frame.convert(Image.FORMAT_RGB8)
        need(frame.save_png(folder.path_join([left,right][i]+".png"))==OK,
            "Test, çalışma dizininde yerel görüntüyü kaydedemedi.")

func visual(viewer:Node,actor:Node3D,folder:String)->void:
    need(DisplayServer.get_name()!="headless","A/B piksel tanığı için gerçek görüntü sürücüsü gerekli.")
    var studio:Node=viewer.portrait.studio
    var gallery=mounted(viewer,actor)
    if gallery==null:return
    await render_panes(gallery,folder,"notr-a","notr-b")
    option(studio.mouth_picker,2)
    await render_panes(gallery,folder,"referans-a","acik-b")
    option(studio.mouth_picker,5)
    await render_panes(gallery,folder,"referans-o","yuvarlak-b")
    studio.mouth_strength.value=.45
    await render_panes(gallery,folder,"referans-karisim","karisim-b")
    studio.mouth_compare.button_pressed=false
    await process_frame
    need(not is_instance_valid(gallery),"Ekran tanığından sonra iki gerçek görüntü kopyası kalmış.")

func run()->void:
    var scene:=load("res://review.tscn") as PackedScene
    if not scene:
        quit(2)
        return
    var viewer:Node=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    need(not DirAccess.dir_exists_absolute("res://incoming"),"İnceleme, kaynak GLB'yi yeniden yüklememeli.")
    need(activate(viewer,ACTOR),"Onaylı kurgusal oyuncu bulunamadı.")
    if not problems.is_empty():
        quit(3)
        return
    var actor:Node3D=viewer.cast_nodes[ACTOR]
    var parts:=portrait_parts(actor)
    need(parts.size()==3,"Öyküde gerçek üç mevcut diyalog ağı gerekli.")
    var args:=OS.get_cmdline_user_args()
    var output:=args.find("--cek")
    if output>=0 and output+1<args.size():
        await visual(viewer,actor,args[output+1])
    else:
        await interactive(viewer,actor,parts)
    viewer.free()
    if problems.is_empty():
        print("AURA_MOUTH_COMPARISON_GODOT_OK: iki bağımsız gerçek iskelet; aynı kamera, nötr/biçim, temiz geri dönüş.")
    quit(0 if problems.is_empty() else 5)
