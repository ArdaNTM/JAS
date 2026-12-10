extends SceneTree
# Only used with the isolated first-party project staged by the manual launcher.
const MODEL_BYTES := 30608212
const MODEL_SHA := "de34edb5b08198d08a13a3bc7e70078030cfc56618f779e4837524105bf23ccc"
const PLAN_LEAF := "res://aura-tek-karakter-onizleme.json"
const MODEL_LEAF := "res://karakter.glb"
const LIMIT := 0.45
const NAMES: Array[String] = [
    "cheekSquintLeft", "cheekSquintRight", "eyeBlinkLeft", "eyeBlinkRight",
    "jawOpen", "mouthSmileLeft", "mouthSmileRight",
]
const LABELS: Array[String] = [
    "Sol yanak kısma", "Sağ yanak kısma", "Sol göz kırpma", "Sağ göz kırpma",
    "Çene açma", "Sol gülümseme", "Sağ gülümseme",
]
const FRONT := 0
const QUARTER := 1

const PoseModel=preload("res://pose_memory.gd")
const CloseupModel=preload("res://closeup_views.gd")
const IrisTrial=preload("res://iris_trial.gd")
const MouthTrial=preload("res://mouth_trial.gd")
const HairTrial=preload("res://hair_trial.gd")
const BrowTrial=preload("res://brow_trial.gd")
const CLOSEUPS:Array[String]=["yuz","goz","agiz"]
const CLOSEUP_LABELS:Array[String]=["Yüz","Gözler","Ağız"]
const WORKING:=0
const NEUTRAL_POSE:=1
const A_POSE:=2
const B_POSE:=3

const ATTACHED_CHANNELS:Dictionary={
    "_teeth_base":["jawOpen"],"_tongue01":["jawOpen"],"_eyelashes01":["eyeBlinkLeft","eyeBlinkRight"],
}

var selected: MeshInstance3D
var slots: Dictionary = {}
var attached:Dictionary={}
var attached_indices:Dictionary={}
var sliders: Dictionary = {}
var amounts: Dictionary = {}
var views: OptionButton
var reset: Button
var camera: Camera3D
var pivot:=Vector3.ZERO
var camera_span:=1.
var authored_face:=AABB()
var whole_actor:=AABB()
var events:=0
var current_view:=FRONT
var memory:=PoseModel.new()
var memories:=Dictionary()
var jump:=Dictionary()
var forget_pose:=Dictionary()
var snapshot_text:=Dictionary()
var blend:=HSlider.new()
var blend_amount:=Label.new()
var apply_blend:=Button.new()
var audition:=CheckButton.new()
var back:=Button.new()
var forward:=Button.new()
var pose_note:=Label.new()
var closeup_model:=CloseupModel.new()
var closeup_regions:Dictionary={}
var pair_enabled:=false
var fit_queued:=false
var pairing:=CheckButton.new()
var pair_options:=VBoxContainer.new()
var view_zone:=OptionButton.new()
var pair_expression:=OptionButton.new()
var front_title:=Label.new()
var side_pane:=VBoxContainer.new()
var side_window:=SubViewport.new()
var side_camera:=Camera3D.new()
var optic:=IrisTrial.new()
var optic_menu:OptionButton
var optic_note:Label
var mouth:=MouthTrial.new()
var mouth_menu:OptionButton
var mouth_note:Label
var hair:=HairTrial.new()
var hair_menu:OptionButton
var hair_note:Label
var brow:=BrowTrial.new()
var brow_menu:OptionButton
var brow_note:Label

func _initialize() -> void:
    call_deferred("_start")

func read_exact(path:String,max_size:int,pin:String,exact_size:=0)->PackedByteArray:
    var stream:=FileAccess.open(path,FileAccess.READ)
    if stream==null:
        return PackedByteArray()
    var size:=stream.get_length()
    if size<=0 or size>max_size or (exact_size!=0 and size!=exact_size):
        return PackedByteArray()
    var buffer:=stream.get_buffer(size)
    stream.close()
    if buffer.size()!=size:
        return PackedByteArray()
    var hasher:=HashingContext.new()
    if hasher.start(HashingContext.HASH_SHA256)!=OK or hasher.update(buffer)!=OK or hasher.finish().hex_encode()!=pin:
        return PackedByteArray()
    return buffer

func read_model(plan_pin:String)->Node3D:
    var plan_bytes:=read_exact(PLAN_LEAF,12288,plan_pin)
    if plan_bytes.is_empty():
        return null
    var description:Variant=JSON.parse_string(plan_bytes.get_string_from_utf8())
    if not description is Dictionary:
        return null
    if description.get("profil")!="derin-ayrik-godot-inceleme-1" or description.get("karakter")!="derin-kurgu" or description.get("uretim_yetkisi")!=false:
        return null
    if not description.get("inceleme") is Dictionary or description["inceleme"].get("mimikler")!=NAMES:
        return null
    if not description.get("glb") is Dictionary or description["glb"].get("sha256")!=MODEL_SHA:
        return null
    # No path lookup or second model read after verification: this same
    # immutable local buffer enters the stock GLTFDocument, without a base URI.
    var verified:=read_exact(MODEL_LEAF,MODEL_BYTES,MODEL_SHA,MODEL_BYTES)
    if verified.is_empty():
        return null
    var state:=GLTFState.new()
    var gltf:=GLTFDocument.new()
    if gltf.append_from_buffer(verified,"",state)!=OK:
        return null
    return gltf.generate_scene(state) as Node3D

func select_mesh(scene:Node3D)->bool:
    var queue:Array[Node]=[scene]
    var position:=0
    var mesh_total:=0
    var rig_total:=0
    while position<queue.size():
        var item:=queue[position]
        position+=1
        queue.append_array(item.get_children())
        if item.get_script()!=null or item is AnimationPlayer:
            return false
        if item is Skeleton3D:
            rig_total+=1
            if (item as Skeleton3D).get_bone_count()!=53:
                return false
        if item is MeshInstance3D:
            mesh_total+=1
            var body:=item as MeshInstance3D
            if not body.mesh is ArrayMesh:
                return false
            var authored:=body.mesh.resource_name
            if ATTACHED_CHANNELS.has(authored):
                if attached.has(authored) or not attached_shape_links(body,authored):
                    return false
            if body.get_blend_shape_count()==NAMES.size():
                if selected!=null:
                    return false
                selected=body
    if selected==null or mesh_total!=9 or rig_total!=1 or attached.size()!=ATTACHED_CHANNELS.size():
        return false
    for i in selected.get_blend_shape_count():
        var name:=String(selected.mesh.get_blend_shape_name(i))
        if not NAMES.has(name) or slots.has(name) or not is_zero_approx(selected.get_blend_shape_value(i)):
            return false
        slots[name]=i
    return slots.size()==NAMES.size()

func attached_shape_links(body:MeshInstance3D,authored:String)->bool:
    var wanted:Array=ATTACHED_CHANNELS[authored]
    var indices:Dictionary={}
    for i in body.get_blend_shape_count():
        var key:=String(body.mesh.get_blend_shape_name(i))
        if not wanted.has(key):
            continue
        if indices.has(key) or not is_zero_approx(body.get_blend_shape_value(i)):
            return false
        indices[key]=i
    if indices.size()!=wanted.size():
        return false
    attached[authored]=body
    attached_indices[authored]=indices
    return true

func render_mesh_weight(key:String,weight:float)->void:
    selected.set_blend_shape_value(slots[key],weight)
    for authored in attached_indices:
        var binding:Dictionary=attached_indices[authored]
        if binding.has(key):
            var mesh:MeshInstance3D=attached[authored]
            mesh.set_blend_shape_value(binding[key],weight)

# Measure authored facial regions in Godot coordinates rather than guessing
# that a glTF imported from a different axis convention faces the camera.
func face_region()->AABB:
    var result:=AABB()
    var found:=false
    for surface in selected.mesh.get_surface_count():
        var base:PackedVector3Array=selected.mesh.surface_get_arrays(surface)[Mesh.ARRAY_VERTEX]
        var shapes:Array=selected.mesh.surface_get_blend_shape_arrays(surface)
        if shapes.size()!=NAMES.size():
            continue
        var relative:bool=selected.mesh.blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
        for key in ["eyeBlinkLeft","eyeBlinkRight","mouthSmileLeft","mouthSmileRight","cheekSquintLeft","cheekSquintRight"]:
            var data:PackedVector3Array=shapes[slots[key]][Mesh.ARRAY_VERTEX]
            if data.size()!=base.size():
                continue
            for i in data.size():
                var delta:=data[i] if relative else data[i]-base[i]
                if not delta.is_finite() or delta.length_squared()<.00000025:
                    continue
                var spot:=selected.global_transform*base[i]
                if not spot.is_finite():
                    continue
                result=result.expand(spot) if found else AABB(spot,Vector3.ZERO)
                found=true
    return result

func _start()->void:
    var args:=OS.get_cmdline_user_args()
    if args.size() not in [2,3] or args[0].length()!=64 or not ["incele","kanit"].has(args[1]) or (args.size()==3 and args[2] not in ["iris-denemesi","dudak-denemesi","merkez-dudak-denemesi","sac-denemesi","kas-denemesi"]):
        fail("Yerel plan onayı ve inceleme kipi gerekli.")
        return
    var figure:=read_model(args[0])
    if figure==null or not select_mesh(figure):
        if figure!=null:
            figure.free()
        fail("Kesin Derin paketi veya yedi yerel mimik doğrulanamadı.")
        return
    if args.size()==3 and args[2]=="iris-denemesi":
        var bytes:=read_exact(IrisTrial.LEAF,IrisTrial.BYTES,IrisTrial.SHA,IrisTrial.BYTES)
        if bytes.is_empty() or not optic.prepare(figure,bytes):
            figure.free()
            fail("Açıkça seçilen sabit Derin iris denemesi doğrulanamadı.")
            return
    if args.size()==3 and args[2] in ["dudak-denemesi","merkez-dudak-denemesi"]:
        var central:=args[2]=="merkez-dudak-denemesi"
        var leaf:=MouthTrial.CENTRAL_LEAF if central else MouthTrial.LEAF
        var size:=MouthTrial.CENTRAL_BYTES if central else MouthTrial.BYTES
        var pin:=MouthTrial.CENTRAL_SHA if central else MouthTrial.SHA
        var data:=read_exact(leaf,size,pin,size)
        if data.is_empty() or not mouth.prepare(selected,data,central):
            figure.free()
            fail("Açıkça seçilen sabit Derin dudak denemesi doğrulanamadı.")
            return
    if args.size()==3 and args[2]=="sac-denemesi":
        var atlas:=read_exact(HairTrial.LEAF,HairTrial.BYTES,HairTrial.SHA,HairTrial.BYTES)
        if atlas.is_empty() or not hair.prepare(figure,atlas):
            figure.free()
            fail("Açıkça seçilen sabit Derin saç çizgisi denemesi doğrulanamadı.")
            return
    if args.size()==3 and args[2]=="kas-denemesi":
        var geometry:=read_exact(BrowTrial.LEAF,BrowTrial.BYTES,BrowTrial.SHA,BrowTrial.BYTES)
        if geometry.is_empty() or not brow.prepare(figure,geometry):
            figure.free()
            fail("Açıkça seçilen sabit Derin kaş denemesi doğrulanamadı.")
            return
    if not build(figure):
        fail("Derin yüzünün onaylı ön yönü ve kadrajı bulunamadı.")
        return
    if args[1]=="kanit":
        await process_frame
        await probe(args[0])

func fail(message:String)->void:
    printerr(message)
    quit(2)

func build(figure:Node3D)->bool:
    root.min_size=Vector2i(850,550)
    var surface:=Control.new()
    root.add_child(surface)
    surface.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    var layout:=HBoxContainer.new()
    surface.add_child(layout)
    layout.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    var view_group:=HBoxContainer.new()
    view_group.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    layout.add_child(view_group)
    var first_pane:=VBoxContainer.new()
    first_pane.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    view_group.add_child(first_pane)
    front_title.text="Önden · eşlenmiş yakınlık"
    front_title.visible=false
    first_pane.add_child(front_title)
    var host:=SubViewportContainer.new()
    host.size_flags_vertical=Control.SIZE_EXPAND_FILL
    host.stretch=true
    first_pane.add_child(host)
    var window:=SubViewport.new()
    window.size=Vector2i(700,750)
    window.own_world_3d=true
    window.render_target_update_mode=SubViewport.UPDATE_ALWAYS
    host.add_child(window)
    var stage:=Node3D.new()
    window.add_child(stage)
    stage.add_child(figure)
    whole_actor=scene_bounds(figure)
    authored_face=face_region()
    var head_center:=authored_face.get_center()
    if (authored_face.size.y<.08 or authored_face.size.x<.08
            or head_center.y<=whole_actor.get_center().y or head_center.z<=whole_actor.get_center().z+.008):
        return false
    pivot=head_center+Vector3(0.,authored_face.size.y*.32,0.)
    camera_span=maxf(authored_face.size.y*2.7,.43)

    var sky:=WorldEnvironment.new()
    sky.environment=Environment.new()
    sky.environment.background_mode=Environment.BG_COLOR
    sky.environment.background_color=Color("#202730")
    sky.environment.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR
    sky.environment.ambient_light_color=Color("#eef0f4")
    sky.environment.ambient_light_energy=.55
    stage.add_child(sky)
    point_light(stage,Vector3(-3,4,5),1.6,Color("#fff2df"))
    point_light(stage,Vector3(3,3,-4),.8,Color("#c1d9ff"))
    camera=Camera3D.new()
    camera.projection=Camera3D.PROJECTION_ORTHOGONAL
    camera.size=camera_span
    camera.near=.04
    camera.far=30.
    stage.add_child(camera)
    camera.current=true
    closeup_regions=closeup_model.prepare(selected,figure,slots)
    prepare_second_view(view_group,window)

    var scroll:=ScrollContainer.new()
    scroll.custom_minimum_size.x=344.
    scroll.horizontal_scroll_mode=ScrollContainer.SCROLL_MODE_DISABLED
    if optic.target!=null or mouth.target!=null or hair.target!=null or brow.target!=null:
        # Keep the material selector reachable when the user has scrolled
        # to a pose or paired close-up lower down the same sidebar.
        var sidebar:=VBoxContainer.new()
        sidebar.custom_minimum_size.x=344.
        layout.add_child(sidebar)
        if optic.target!=null:
            build_optic_controls(sidebar)
        if mouth.target!=null:
            build_mouth_controls(sidebar)
        if hair.target!=null:
            build_hair_controls(sidebar)
        if brow.target!=null:
            build_brow_controls(sidebar)
        scroll.size_flags_vertical=Control.SIZE_EXPAND_FILL
        sidebar.add_child(scroll)
    else:
        layout.add_child(scroll)
    var controls:=VBoxContainer.new()
    controls.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    scroll.add_child(controls)
    label(controls,"Derin · yerel mimik incelemesi")
    label(controls,"Yalnız bu önizleme değişir. Model, proje ve sahne kaydedilmez.")
    views=OptionButton.new()
    views.accessibility_name="Onaylı portre açısı"
    views.add_item("Önden",FRONT)
    views.add_item("Sol üç çeyrek",QUARTER)
    views.item_selected.connect(set_view)
    controls.add_child(views)
    set_view(FRONT)
    for i in NAMES.size():
        var key:=NAMES[i]
        label(controls,LABELS[i])
        var row:=HBoxContainer.new()
        controls.add_child(row)
        var handle:=HSlider.new()
        handle.accessibility_name=LABELS[i]
        handle.min_value=0.
        handle.max_value=LIMIT
        handle.step=.01
        handle.size_flags_horizontal=Control.SIZE_EXPAND_FILL
        row.add_child(handle)
        var percent:=Label.new()
        percent.custom_minimum_size.x=42.
        row.add_child(percent)
        sliders[key]=handle
        amounts[key]=percent
        handle.value_changed.connect(change.bind(key))
        handle.drag_started.connect(start_drag)
        handle.drag_ended.connect(finish_drag)
        render_tick(key,0)
    reset=Button.new()
    reset.text="Nötr mimiğe dön"
    reset.pressed.connect(clear_shapes)
    controls.add_child(reset)
    build_pose_controls(controls)
    build_pair_controls(controls)
    label(controls,"Yedi geçici mimik. Animasyon klibi, oyun denetimi ve üretim izni yok.")
    var close:=Button.new()
    close.text="İncelemeyi kapat"
    close.pressed.connect(func(): quit(0))
    controls.add_child(close)
    return true

func build_optic_controls(controls:VBoxContainer)->void:
    label(controls,"Göz malzemesini karşılaştır")
    optic_menu=OptionButton.new()
    optic_note=Label.new()
    optic_menu.accessibility_name="Yerel Derin göz malzemesi"
    optic_menu.add_item("Özgün göz",0)
    optic_menu.add_item("Ayrı kahverengi iris denemesi",1)
    optic_menu.select(0)
    optic_menu.item_selected.connect(request_optic)
    controls.add_child(optic_menu)
    optic_note.text="Özgün göz seçili. Poz ve ışık, iki malzemede aynı kalır."
    optic_note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    controls.add_child(optic_note)

func request_optic(index:int)->void:
    if index not in [0,1] or memory.active_drag():
        optic_menu.select(1 if optic.changed else 0)
        return
    if not optic.select_variant(index==1):
        optic_menu.select(1 if optic.changed else 0)
        optic_note.text="Göz denemesi değiştirilemedi."
        return
    optic_menu.select(index)
    optic_note.text=("Kahverengi iris denemesi seçili; kornea pasif." if optic.changed else
        "Özgün göz seçili. Poz ve ışık, iki malzemede aynı kalır.")

func build_hair_controls(controls:VBoxContainer)->void:
    label(controls,"Saç çizgisini karşılaştır")
    hair_menu=OptionButton.new()
    hair_note=Label.new()
    hair_menu.accessibility_name="Yerel Derin saç çizgisi"
    hair_menu.add_item("Özgün saç",0)
    hair_menu.add_item("Şakak geçişi denemesi",1)
    hair_menu.select(0)
    hair_menu.item_selected.connect(request_hair)
    controls.add_child(hair_menu)
    hair_note.text="Özgün saç seçili. İki görünümde de saç ağı aynı."
    hair_note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    controls.add_child(hair_note)

func request_hair(index:int)->void:
    if index not in [0,1] or memory.active_drag():
        hair_menu.select(1 if hair.changed else 0)
        return
    if not hair.select_variant(index==1):
        hair_menu.select(1 if hair.changed else 0)
        hair_note.text="Saç çizgisi değiştirilemedi; son görünüm korundu."
        return
    hair_menu.select(index)
    hair_note.text=("Şakak geçişi seçili. İskelet, ifade ve ışık aynı."
        if hair.changed else "Özgün saç seçili. İki görünümde de saç ağı aynı.")

func build_brow_controls(controls:VBoxContainer)->void:
    brow_menu=OptionButton.new()
    brow_note=Label.new()
    brow_menu.accessibility_name="Yerel Derin kaş yüzeyi"
    brow_menu.add_item("Özgün kaşlar",0)
    brow_menu.add_item("Kaş yüzeyi denemesi",1)
    brow_menu.select(0)
    brow_menu.item_selected.connect(request_brow)
    controls.add_child(brow_menu)
    brow_note.text="Özgün kaşlar seçili. Aynı kadrajda iki yüzeyi karşılaştırabilirsin."
    brow_note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    controls.add_child(brow_note)

func request_brow(index:int)->void:
    if index not in [0,1] or memory.active_drag():
        brow_menu.select(1 if brow.changed else 0)
        return
    if not brow.select_variant(index==1):
        brow_menu.select(1 if brow.changed else 0)
        brow_note.text="Kaş denemesi uygulanamadı; son görünüm korundu."
        return
    brow_menu.select(index)
    brow_note.text=("Kaş yüzeyi denemesi seçili; kadraj, poz ve ışık aynı."
        if brow.changed else "Özgün kaşlar seçili. Aynı kadrajda iki yüzeyi karşılaştırabilirsin.")

func build_mouth_controls(controls:VBoxContainer)->void:
    label(controls,"Dudak duruşunu karşılaştır")
    mouth_menu=OptionButton.new()
    mouth_note=Label.new()
    mouth_menu.accessibility_name="Yerel Derin dudak duruşu"
    mouth_menu.add_item("Özgün ağız",0)
    mouth_menu.add_item("Merkez dudak duruşu denemesi" if mouth.is_central else "Ayrı dudak duruşu denemesi",1)
    mouth_menu.select(0)
    mouth_menu.item_selected.connect(request_mouth)
    controls.add_child(mouth_menu)
    mouth_note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    controls.add_child(mouth_note)
    update_mouth_label()

func request_mouth(index:int)->void:
    if index not in [0,1] or memory.active_drag():
        mouth_menu.select(1 if mouth.enabled else 0)
        return
    if not mouth.update(index==1,slots):
        mouth_menu.select(1 if mouth.enabled else 0)
        mouth_note.text="Dudak denemesi değiştirilemedi; son görünüm korundu."
        return
    mouth_menu.select(index)
    update_mouth_label()

func update_mouth_label()->void:
    if mouth_note==null:
        return
    if not mouth.enabled:
        mouth_note.text="Özgün ağız seçili. Aynı ifadede iki duruşu karşılaştırabilirsin."
    elif mouth.applied_level==0:
        mouth_note.text="Deneme seçili; açık çene veya gülümsemede özgün duruş korunuyor."
    else:
        mouth_note.text="Yalnız dudakların dinlenme duruşu değişiyor; poz ve geçmiş aynı."

func refresh_mouth()->void:
    if mouth.enabled:
        if mouth.update(true,slots):
            update_mouth_label()
        else:
            # Never keep a replacement built for a different visible pose.
            mouth.update(false,slots)
            mouth_menu.select(0)
            mouth_note.text="Dudak denemesi uygulanamadı; özgün duruşa dönüldü."

func prepare_second_view(group:HBoxContainer,original:SubViewport)->void:
    side_pane.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    group.add_child(side_pane)
    label(side_pane,"Sol üç çeyrek · eşlenmiş yakınlık")
    var holder:=SubViewportContainer.new()
    holder.size_flags_vertical=Control.SIZE_EXPAND_FILL
    holder.stretch=true
    side_pane.add_child(holder)
    side_window.size=Vector2i(700,750)
    side_window.render_target_update_mode=SubViewport.UPDATE_DISABLED
    # Both cameras show the exact same stage/mesh and material instances.
    # No second actor, reload, copy on disk, or alternative lighting/profile.
    side_window.world_3d=original.find_world_3d()
    holder.add_child(side_window)
    side_window.add_child(side_camera)
    side_camera.projection=Camera3D.PROJECTION_ORTHOGONAL
    side_camera.near=.04
    side_camera.far=30.
    side_camera.current=true
    side_pane.visible=false
    original.size_changed.connect(schedule_pair_frame)
    side_window.size_changed.connect(schedule_pair_frame)

func build_pair_controls(controls:VBoxContainer)->void:
    controls.add_child(HSeparator.new())
    pairing.text="Yan yana iki açı göster"
    pairing.disabled=closeup_regions.is_empty()
    pairing.toggled.connect(toggle_pair)
    controls.add_child(pairing)
    controls.add_child(pair_options)
    pair_options.visible=false
    label(pair_options,"Aynı ifade iki açıdan görünür. Düzenlediğin kaydırıcı değerleri ve geçmişin olduğu yerde kalır.")
    for i in CLOSEUPS.size():
        view_zone.add_item(CLOSEUP_LABELS[i],i)
    view_zone.accessibility_name="Eşlenmiş yakın plan bölgesi"
    view_zone.item_selected.connect(request_closeup)
    pair_options.add_child(view_zone)
    pair_expression.add_item("Düzenlenen ifade",WORKING)
    pair_expression.add_item("Nötr",NEUTRAL_POSE)
    pair_expression.add_item("A’daki ifade",A_POSE)
    pair_expression.add_item("B’deki ifade",B_POSE)
    pair_expression.accessibility_name="İki açıda gösterilen ifade"
    pair_expression.item_selected.connect(show_pair_pose)
    pair_options.add_child(pair_expression)

func toggle_pair(on:bool)->void:
    if on and (closeup_regions.is_empty() or memory.active_drag()):
        pairing.set_pressed_no_signal(false)
        return
    if on:
        finish_audition()
    pair_enabled=on
    front_title.visible=on
    side_pane.visible=on
    pair_options.visible=on
    side_window.render_target_update_mode=SubViewport.UPDATE_ALWAYS if on else SubViewport.UPDATE_DISABLED
    if on:
        pair_expression.set_item_disabled(A_POSE,not memory.has_slot("A"))
        pair_expression.set_item_disabled(B_POSE,not memory.has_slot("B"))
        pair_expression.select(WORKING)
        view_zone.select(0)
        show_pair_pose(WORKING)
        schedule_pair_frame()
    else:
        set_visible_pose(memory.values())
        set_view(current_view)
    refresh_history()

func schedule_pair_frame()->void:
    if pair_enabled and not fit_queued:
        fit_queued=true
        call_deferred("fit_pair")

func fit_pair()->void:
    fit_queued=false
    if pair_enabled and view_zone.selected>=0 and view_zone.selected<CLOSEUPS.size():
        closeup_model.frame_pair(CLOSEUPS[view_zone.selected],closeup_regions,camera,side_camera)

func request_closeup(index:int)->void:
    if not pair_enabled or index<0 or index>=CLOSEUPS.size():
        return
    view_zone.select(index)
    fit_pair()

func show_pair_pose(index:int)->void:
    if not pair_enabled:
        return
    var value:=PackedInt32Array()
    match index:
        WORKING: value=memory.values()
        NEUTRAL_POSE: value=PackedInt32Array(PoseModel.BASE)
        A_POSE: value=memory.slot("A")
        B_POSE: value=memory.slot("B")
    if not memory.valid(value):
        return
    pair_expression.select(index)
    # The temporary rendered badge is not the editable slider state. Do
    # not push to history or show different editor values while comparing.
    for i in NAMES.size():
        var key:=NAMES[i]
        render_mesh_weight(key,float(value[i])/100.)
    refresh_mouth()

func point_light(stage:Node3D,where:Vector3,strength:float,color:Color)->void:
    var light:=DirectionalLight3D.new()
    light.light_color=color
    light.light_energy=strength
    stage.add_child(light)
    light.position=where
    light.look_at(pivot)

func label(parent:Control,text:String)->void:
    var item:=Label.new()
    item.text=text
    item.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    parent.add_child(item)

func scene_bounds(scene:Node3D)->AABB:
    var queue:Array[Node]=[scene]
    var combined:=AABB()
    var found:=false
    while not queue.is_empty():
        var item:Node=queue.pop_back()
        queue.append_array(item.get_children())
        if item is MeshInstance3D:
            var mesh:=item as MeshInstance3D
            var box:=mesh.global_transform * mesh.get_aabb()
            if box.size.length_squared()<=0.:
                continue
            combined=combined.merge(box) if found else box
            found=true
    return combined

func set_view(index:int)->void:
    if pair_enabled or (index!=FRONT and index!=QUARTER):
        return
    current_view=index
    camera.size=camera_span
    var heading:=deg_to_rad(-36. if index==QUARTER else 0.)
    var incline:=deg_to_rad(6. if index==QUARTER else 7.)
    var direction:=Vector3(sin(heading)*cos(incline),sin(incline),cos(heading)*cos(incline))
    camera.position=pivot+direction*(camera_span*2.)
    camera.look_at(pivot)

func build_pose_controls(controls:VBoxContainer)->void:
    controls.add_child(HSeparator.new())
    label(controls,"Mimik karşılaştırması · sadece bu oturum")
    label(controls,"Yüzün iki farklı ifadesini A ve B’ye al. İkisi arasında bakmak kaynak modele yazmaz.")
    for key in ["A","B"]:
        var line:=HBoxContainer.new()
        controls.add_child(line)
        var remember:=Button.new()
        remember.text=key+"’ya al" if key=="A" else "B’ye al"
        remember.pressed.connect(capture_pose.bind(key))
        line.add_child(remember)
        memories[key]=remember
        var recall:=Button.new()
        recall.text=key+"’yı uygula" if key=="A" else "B’yi uygula"
        recall.pressed.connect(load_pose.bind(key))
        line.add_child(recall)
        jump[key]=recall
        var remove:=Button.new()
        remove.text=key+"’yı unut" if key=="A" else "B’yi unut"
        remove.pressed.connect(remove_pose.bind(key))
        line.add_child(remove)
        forget_pose[key]=remove
        var status:=Label.new()
        controls.add_child(status)
        snapshot_text[key]=status
    var comparison:=HBoxContainer.new()
    controls.add_child(comparison)
    blend.min_value=0.
    blend.max_value=100.
    blend.step=1.
    blend.value=50.
    blend.accessibility_name="A ve B arasında mimik oranı"
    blend.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    comparison.add_child(blend)
    blend_amount.custom_minimum_size.x=54.
    comparison.add_child(blend_amount)
    blend.value_changed.connect(blend_changed)
    audition.text="Karışımı geçici göster"
    audition.toggled.connect(audition_changed)
    controls.add_child(audition)
    apply_blend.text="Bu karışımı uygula"
    apply_blend.pressed.connect(save_blend)
    controls.add_child(apply_blend)
    var journal:=HBoxContainer.new()
    controls.add_child(journal)
    back.text="Geri al"
    back.pressed.connect(step_back)
    journal.add_child(back)
    forward.text="Yinele"
    forward.pressed.connect(step_forward)
    journal.add_child(forward)
    pose_note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    controls.add_child(pose_note)
    blend_amount.text="%50"
    refresh_history()

func start_drag()->void:
    if not pair_enabled and not audition.button_pressed and memory.begin():
        refresh_history()

func finish_drag(_reported_change:bool)->void:
    memory.finish()
    refresh_history()

func change(raw:float,key:String,count_event:=true)->void:
    if pair_enabled or not slots.has(key) or not is_finite(raw) or audition.button_pressed:
        return
    var tick:=roundi(clampf(raw,0.,LIMIT)*100.)
    memory.set_tick(NAMES.find(key),tick)
    render_tick(key,tick)
    if key in ["jawOpen","mouthSmileLeft","mouthSmileRight"]:
        refresh_mouth()
    refresh_history()
    if count_event:
        events+=1

func render_tick(key:String,tick:int)->void:
    var applied:=float(tick)/100.
    render_mesh_weight(key,applied)
    (sliders[key] as HSlider).set_value_no_signal(applied)
    (amounts[key] as Label).text="%"+str(tick)

func set_visible_pose(values:PackedInt32Array)->void:
    if not memory.valid(values):
        return
    for i in NAMES.size():
        render_tick(NAMES[i],values[i])
    refresh_mouth()
    refresh_history()

func finish_audition()->void:
    if audition.button_pressed:
        audition.set_pressed_no_signal(false)
        set_visible_pose(memory.values())

func clear_shapes()->void:
    if pair_enabled:
        return
    finish_audition()
    memory.neutral()
    set_visible_pose(memory.values())

func capture_pose(key:String)->void:
    if pair_enabled:
        return
    if audition.button_pressed:
        return
    if memory.capture(key):
        refresh_history()

func load_pose(key:String)->void:
    if pair_enabled:
        return
    finish_audition()
    if memory.apply(key):
        set_visible_pose(memory.values())

func remove_pose(key:String)->void:
    if pair_enabled:
        return
    finish_audition()
    if memory.clear_slot(key):
        refresh_history()

func blend_changed(raw:float)->void:
    blend_amount.text="%"+str(roundi(raw))
    if audition.button_pressed:
        set_visible_pose(memory.blended(roundi(raw)))

func audition_changed(on:bool)->void:
    if pair_enabled:
        return
    if on and not memory.active_drag():
        var mixed:=memory.blended(roundi(blend.value))
        if memory.valid(mixed):
            set_visible_pose(mixed)
            return
    audition.set_pressed_no_signal(false)
    set_visible_pose(memory.values())

func save_blend()->void:
    if pair_enabled:
        return
    var candidate:=memory.blended(roundi(blend.value))
    if not memory.valid(candidate):
        return
    finish_audition()
    memory.commit(candidate)
    set_visible_pose(memory.values())

func step_back()->void:
    if pair_enabled:
        return
    finish_audition()
    if memory.undo():
        set_visible_pose(memory.values())

func step_forward()->void:
    if pair_enabled:
        return
    finish_audition()
    if memory.redo():
        set_visible_pose(memory.values())

func refresh_history()->void:
    if reset==null:
        return
    var dragging:=memory.active_drag()
    var temporary:=audition.button_pressed
    var both:=memory.has_slot("A") and memory.has_slot("B")
    views.disabled=pair_enabled
    pairing.disabled=dragging or closeup_regions.is_empty()
    if mouth_menu!=null:
        mouth_menu.disabled=dragging
    if brow_menu!=null:
        brow_menu.disabled=dragging
    for key in ["A","B"]:
        var exists:=memory.has_slot(key)
        (memories[key] as Button).disabled=pair_enabled or dragging or temporary
        (jump[key] as Button).disabled=pair_enabled or dragging or not exists
        (forget_pose[key] as Button).disabled=pair_enabled or dragging or not exists
        var saved:=memory.slot(key)
        var total:=0
        for strength in saved:
            if strength>0:
                total+=1
        (snapshot_text[key] as Label).text=key+" · "+(str(total)+" etkin mimik" if exists else "Boş")
    for key in NAMES:
        (sliders[key] as HSlider).editable=not pair_enabled and not temporary
    blend.editable=not pair_enabled and both and not dragging
    audition.disabled=pair_enabled or not both or dragging
    apply_blend.disabled=pair_enabled or not both or dragging
    reset.disabled=pair_enabled or dragging
    back.disabled=pair_enabled or (not temporary and (dragging or memory.undo_depth()==0))
    forward.disabled=pair_enabled or (not temporary and (dragging or memory.redo_depth()==0))
    pose_note.text=("Geçici karışım, geçmişi değiştirmez. " if temporary else "")
    pose_note.text+="Geri al: "+str(memory.undo_depth())+" · yinele: "+str(memory.redo_depth())+" · son 24 değişiklik"

func face_projection()->Array:
    var positions:Array=[]
    var size:=camera.get_viewport().get_visible_rect().size
    if size.x<1. or size.y<1.:
        return positions
    for i in 8:
        var marker:=authored_face.get_endpoint(i)
        if camera.is_position_behind(marker):
            return []
        var point:=camera.unproject_position(marker)/size
        if not point.is_finite() or point.x<=0. or point.y<=0. or point.x>=1. or point.y>=1.:
            return []
        positions.append([point.x,point.y])
    return positions

func probe(plan_pin:String)->void:
    var neutral:=snapshot()
    if neutral.size()<10000:
        fail("Godot nötr köşe verisini göstermedi.")
        return
    var records:Dictionary={}
    var before:=camera.transform
    var straight:=face_projection()
    if straight.size()!=8:
        fail("Ön açı üretilen yüzün köşelerini kadrajda tutmadı.")
        return
    views.select(QUARTER)
    views.item_selected.emit(QUARTER)
    await process_frame
    if camera.transform.is_equal_approx(before) or current_view!=QUARTER or not snapshot_equal(neutral,snapshot()):
        fail("İki kamera açısı birbirinden bağımsız doğrulanamadı.")
        return
    var quarter:=camera.position
    var related:=face_projection()
    if related.size()!=8 or related==straight:
        fail("Üç çeyrek bakışta gerçek yüzün izdüşümü farklı değil veya kadraj dışında.")
        return
    views.select(FRONT)
    views.item_selected.emit(FRONT)
    set_view(-1)
    if not camera.transform.is_equal_approx(before):
        fail("Ön açı ilk kadraja dönmedi.")
        return
    for key in NAMES:
        var handle:=sliders[key] as HSlider
        handle.value=0.25
        await process_frame
        var now:=snapshot()
        var report:=movement(neutral,now)
        if not is_equal_approx(selected.get_blend_shape_value(slots[key]),.25) or report[0]<20 or report[1]<.00005:
            fail("Yerel kaydırıcı beklenen köşeleri hareket ettirmedi: "+key)
            return
        for other in NAMES:
            if other!=key and not is_zero_approx(selected.get_blend_shape_value(slots[other])):
                fail("Bir mimik ilgisiz kontrolü değiştirdi.")
                return
        if key=="jawOpen":
            views.select(QUARTER)
            views.item_selected.emit(QUARTER)
            await process_frame
            if current_view!=QUARTER or not snapshot_equal(now,snapshot()) or not is_equal_approx(handle.value,.25):
                fail("Açı değiştirmek etkin mimiği değiştirdi.")
                return
            views.select(FRONT)
            views.item_selected.emit(FRONT)
        reset.pressed.emit()
        await process_frame
        if not snapshot_equal(neutral,snapshot()) or not is_zero_approx(handle.value):
            fail("Nötre dönüş köşeleri eski konumlarına getirmedi.")
            return
        # Position of the altered authored vertices distinguishes the two
        # actual sides, not only the two names or equal counts.
        records[key]={"degisen_kose":report[0],"en_buyuk_metre":report[1],"etki_merkezi_x":report[2]}
    for side in ["cheekSquint","eyeBlink","mouthSmile"]:
        var left:float=records[side+"Left"]["etki_merkezi_x"]
        var right:float=records[side+"Right"]["etki_merkezi_x"]
        if left*right>=0. or absf(left-right)<.015:
            fail("Sağ ve sol mimik aynı bölgeyi değiştiriyor: "+side)
            return
    var joint:=sliders["jawOpen"] as HSlider
    var blink:=sliders["eyeBlinkLeft"] as HSlider
    joint.value=.2
    blink.value=.3
    await process_frame
    if not is_equal_approx(joint.value,.2) or not is_equal_approx(blink.value,.3) or movement(neutral,snapshot())[0]<1000:
        fail("Aynı yüzdeki ayrı iki mimik bağımsız ayarlanamadı.")
        return
    reset.pressed.emit()
    (sliders[NAMES[0]] as HSlider).value_changed.emit(NAN)
    await process_frame
    if not snapshot_equal(neutral,snapshot()):
        fail("Geçersiz değer veya ortak sıfırlama nötr yüzü değiştirdi.")
        return
    (sliders[NAMES[0]] as HSlider).value=0.9
    if not is_equal_approx(selected.get_blend_shape_value(slots[NAMES[0]]),LIMIT):
        fail("Mimik üst sınırı korunmadı.")
        return
    (sliders[NAMES[0]] as HSlider).value=-.4
    if not is_zero_approx(selected.get_blend_shape_value(slots[NAMES[0]])) or not snapshot_equal(neutral,snapshot()):
        fail("Mimik alt sınırı korunmadı.")
        return
    var singles:=events
    var stable_companions:=attached_snapshot()
    if stable_companions.size()!=3:
        fail("Derin’in bağlı ağız ve göz parçaları doğrulanamadı.")
        return
    var journal:=await probe_history(neutral)
    if journal.is_empty():
        fail("Yerel mimik karşılaştırması ve kesin geri alma doğrulanamadı.")
        return
    var comparison:=await probe_closeups(neutral,stable_companions)
    if comparison.is_empty():
        fail("Eşlenmiş iki açı, yüz bölgeleri veya kesin poz geri dönüşü doğrulanamadı.")
        return
    var optic_report:Dictionary={}
    if optic.target!=null:
        optic_report=await probe_optic()
        if optic_report.is_empty():
            fail("Göz geçişi aynı rig, kadraj ve mimiği korumadı.")
            return
    var mouth_report:Dictionary={}
    if mouth.target!=null:
        mouth_report=await probe_mouth()
        if mouth_report.is_empty():
            fail("Dudak duruşu aynı rig, kadraj ve mimiği korumadı.")
            return
    var hair_report:Dictionary={}
    if hair.target!=null:
        hair_report=await probe_hair()
        if hair_report.is_empty():
            fail("Saç çizgisi geçişi aynı rig, kadraj ve mimiği korumadı.")
            return
    var brow_report:Dictionary={}
    if brow.target!=null:
        brow_report=await probe_brow()
        if brow_report.is_empty():
            fail("Kaş yüzeyi aynı rig, kadraj ve mimiği korumadı.")
            return
    var camera_xyz:=func(v:Vector3):return [v.x,v.y,v.z]
    var result:Dictionary={
        "plan_sha256":plan_pin,"glb_sha256":MODEL_SHA,"kontroller":records,"sinyaller":singles,"poz_gecmisi":journal,"esli_yakin_plan":comparison,
        "notr_koseler":neutral.size(),"onceki_kadraj":camera_xyz.call(before.origin),
        "uc_ceyrek_kadraj":camera_xyz.call(quarter),"yerel_onizleme":true,"sahne_kaydi":false,
        "yuz_merkezi":camera_xyz.call(authored_face.get_center()),"yuz_boyutu":camera_xyz.call(authored_face.size),
        "beden_merkezi":camera_xyz.call(whole_actor.get_center()),"yuz_izdusumu_on":straight,"yuz_izdusumu_sol":related,
    }
    if not optic_report.is_empty():
        result["optik_deneme"]=optic_report
    if not mouth_report.is_empty():
        result["dudak_deneme"]=mouth_report
    if not hair_report.is_empty():
        result["sac_deneme"]=hair_report
    if not brow_report.is_empty():
        result["kas_deneme"]=brow_report
    print("AURA_DERIN_GODOT_KONTROL ",JSON.stringify(result))
    quit(0)

func mouth_weights()->Dictionary:
    var result:Dictionary={}
    for key in NAMES:
        result[key]=selected.get_blend_shape_value(slots[key])
    return result

func same_mouth_surface(before:ArrayMesh,after:ArrayMesh)->bool:
    if before.surface_get_format(0)!=after.surface_get_format(0):
        return false
    var same:=before.surface_get_arrays(0)
    var tested:=after.surface_get_arrays(0)
    for i in Mesh.ARRAY_MAX:
        if i not in [Mesh.ARRAY_VERTEX,Mesh.ARRAY_NORMAL,Mesh.ARRAY_TANGENT] and same[i]!=tested[i]:
            return false
    # Godot repacks tangent components when adding a surface. Require
    # identical handedness and sub-0.01% component rounding, not bit identity.
    var a:PackedFloat32Array=same[Mesh.ARRAY_TANGENT]
    var b:PackedFloat32Array=tested[Mesh.ARRAY_TANGENT]
    if a.size()!=b.size() or a.size()!=4*MouthTrial.BODY_VERTICES:
        return false
    for i in a.size():
        if not is_finite(b[i]) or (i%4==3 and a[i]!=b[i]) or absf(a[i]-b[i])>.0001:
            return false
    return true

func probe_mouth()->Dictionary:
    if mouth.enabled or mouth_menu.selected!=0 or selected.mesh!=mouth.original:
        return {}
    pairing.set_pressed(false)
    memory=PoseModel.new()
    set_visible_pose(memory.values())
    var initial_mesh:=selected.mesh
    var initial_material:=selected.mesh.surface_get_material(0)
    var skin:=selected.skin
    var rig_path:=selected.skeleton
    var rig:=selected.get_node_or_null(rig_path)
    var l:=sliders["mouthSmileLeft"] as HSlider
    var jaw:=sliders["jawOpen"] as HSlider
    var original_neutral:=snapshot()
    var oral_neutral:=attached_snapshot()
    mouth_menu.item_selected.emit(1)
    await process_frame
    var neutral_change:=movement(original_neutral,snapshot())
    if (mouth.applied_level!=MouthTrial.LEVELS or selected.mesh==initial_mesh or neutral_change[0]<=100
        or neutral_change[0]>=350 or neutral_change[1]>=.001 or not attached_equal(oral_neutral,attached_snapshot())
        or selected.mesh.surface_get_material(0)!=initial_material or selected.get_blend_shape_count()!=7
        or not same_mouth_surface(initial_mesh,selected.mesh)):
        return {}
    mouth_menu.item_selected.emit(-1)
    if not mouth.enabled or mouth_menu.selected!=1:
        return {}
    mouth_menu.item_selected.emit(0)
    if selected.mesh!=initial_mesh or not snapshot_equal(original_neutral,snapshot()):
        return {}
    jaw.value=.03
    var original_onset:=snapshot()
    var oral_onset:=attached_snapshot()
    mouth_menu.item_selected.emit(1)
    var onset_change:=movement(original_onset,snapshot())
    if onset_change[0]<=100 or onset_change[1]<=0. or onset_change[1]>=neutral_change[1] or not attached_equal(oral_onset,attached_snapshot()):
        return {}
    jaw.value=.12
    var wide_on:=snapshot()
    if selected.mesh!=initial_mesh or mouth.applied_level!=0:
        return {}
    mouth_menu.item_selected.emit(0)
    var wide_change:=movement(wide_on,snapshot())
    jaw.value=0.
    l.value=.14
    var smile_original:=snapshot()
    mouth_menu.item_selected.emit(1)
    var smile_change:=movement(smile_original,snapshot())
    if selected.mesh!=initial_mesh or mouth.applied_level!=0 or wide_change[0]!=0 or smile_change[0]!=0:
        return {}
    mouth_menu.item_selected.emit(0)
    var wanted:=PackedInt32Array([7,12,18,23,2,4,6])
    for i in NAMES.size():
        (sliders[NAMES[i]] as HSlider).value=float(wanted[i])/100.
    (memories["A"] as Button).pressed.emit()
    jaw.value=.12
    (memories["B"] as Button).pressed.emit()
    back.pressed.emit()
    pairing.set_pressed(true)
    request_closeup(2)
    await process_frame
    await process_frame
    var front:=camera.transform
    var side:=side_camera.transform
    var pose:=mouth_weights()
    var companions:=attached_snapshot()
    var past:=memory.undo_depth()
    var future:=memory.redo_depth()
    var a:=memory.slot("A")
    var b:=memory.slot("B")
    mouth_menu.item_selected.emit(1)
    var variant_pose:=mouth_weights()
    if mouth.applied_level<=0 or selected.mesh==initial_mesh or selected.mesh.surface_get_material(0)!=initial_material:
        return {}
    mouth_menu.item_selected.emit(0)
    var returned:=mouth_weights()
    if (not pair_enabled or camera.transform!=front or side_camera.transform!=side
        or selected.mesh!=initial_mesh or selected.skin!=skin or selected.skeleton!=rig_path
        or rig==null or selected.get_node_or_null(rig_path)!=rig or not attached_equal(companions,attached_snapshot())
        or not sliders_still(wanted) or memory.values()!=wanted or past!=memory.undo_depth()
        or future!=memory.redo_depth() or a!=memory.slot("A") or b!=memory.slot("B") or pose!=variant_pose or pose!=returned):
        return {}
    # Neutral paired inspection needs the preview gate, not the editor's
    # non-neutral stored slider values. Closing the pair restores the edit.
    mouth_menu.item_selected.emit(1)
    pair_expression.item_selected.emit(NEUTRAL_POSE)
    if mouth.applied_level!=MouthTrial.LEVELS or selected.mesh==initial_mesh or not sliders_still(wanted):
        return {}
    pair_expression.item_selected.emit(B_POSE)
    if mouth.applied_level!=0 or selected.mesh!=initial_mesh or not sliders_still(wanted):
        return {}
    pairing.set_pressed(false)
    if mouth_weights()!=pose or selected.mesh==initial_mesh or mouth.applied_level<=0 or not sliders_still(wanted):
        return {}
    mouth_menu.item_selected.emit(0)
    var weights:Dictionary={}
    for key in NAMES:
        weights[key]={"once":pose[key],"deneme":variant_pose[key],"geri":returned[key]}
    return {"glb_sha256":mouth.source_pin,"ilk_gorunum_ozgun":true,"geri_donus_ayni_ag":true,
        "ayni_iskelet_malzeme":true,"ayni_iki_kamera":true,"ayni_mimik_ve_gecmis":true,"gorsel_kabul":false,
        "notr_degisen_kose":neutral_change[0],"notr_en_buyuk_metre":neutral_change[1],
        "acilista_degisen_kose":onset_change[0],"acikta_degisen_kose":wide_change[0],
        "gulumsemede_degisen_kose":smile_change[0],"mimikler":weights}

func probe_brow()->Dictionary:
    var model:=brow.target
    if brow.changed or brow_menu.selected!=0 or model.mesh!=brow.original:
        return {}
    if not pair_enabled:
        pairing.button_pressed=true
    request_closeup(0)
    (sliders["eyeBlinkRight"] as HSlider).value=.24
    (sliders["cheekSquintLeft"] as HSlider).value=.26
    await process_frame
    var front:=camera.transform
    var side:=side_camera.transform
    var posed:=snapshot()
    var all_companions:=attached_snapshot()
    var expected_weights:=brow.values()
    var pose_values:=memory.values()
    var past:=memory.undo_depth()
    var future:=memory.redo_depth()
    var a:=memory.slot("A")
    var b:=memory.slot("B")
    var skin:=model.skin
    var rig:=model.skeleton
    var original_material:=model.get_active_material(0)
    brow_menu.item_selected.emit(1)
    await process_frame
    if not brow.changed or brow_menu.selected!=1 or model.mesh!=brow.alternate or brow.values()!=expected_weights or model.get_active_material(0)!=original_material:
        return {}
    brow_menu.item_selected.emit(-1)
    if not brow.changed or brow_menu.selected!=1:
        return {}
    brow_menu.item_selected.emit(0)
    await process_frame
    if (brow.changed or brow_menu.selected!=0 or model.mesh!=brow.original or brow.values()!=expected_weights
        or model.skin!=skin or model.skeleton!=rig or model.get_active_material(0)!=original_material
        or camera.transform!=front or side_camera.transform!=side or not snapshot_equal(posed,snapshot())
        or attached_snapshot()!=all_companions or memory.values()!=pose_values
        or past!=memory.undo_depth() or future!=memory.redo_depth() or memory.slot("A")!=a or memory.slot("B")!=b):
        return {}
    return {"glb_sha256":BrowTrial.SHA,"ilk_gorunum_ozgun":true,"geri_donus_ayni_ag":true,
        "ayni_iki_kamera":true,"ayni_bes_kas_mimigi":true,"ayni_ana_mimik_ve_gecmis":true,"gorsel_kabul":false}

func probe_hair()->Dictionary:
    var model:=hair.target
    if hair.changed or hair_menu.selected!=0 or model.get_surface_override_material(0)!=null:
        return {}
    if not pair_enabled:
        pairing.button_pressed=true
    request_closeup(0)
    (sliders["jawOpen"] as HSlider).value=.21
    (sliders["eyeBlinkRight"] as HSlider).value=.29
    await process_frame
    var front:=camera.transform
    var side:=side_camera.transform
    var posed:=snapshot()
    var companions:=attached_snapshot()
    var state:=memory.values()
    var past:=memory.undo_depth()
    var future:=memory.redo_depth()
    var recorded_a:=memory.slot("A")
    var recorded_b:=memory.slot("B")
    var skin:=model.skin
    var route:=model.skeleton
    var world:=model.get_world_3d()
    hair_menu.item_selected.emit(1)
    await process_frame
    if (not hair.changed or hair_menu.selected!=1 or model.get_active_material(0)!=hair.alternate
        or hair.original.albedo_texture==hair.alternate.albedo_texture
        or hair.original.normal_texture!=hair.alternate.normal_texture
        or hair.original.roughness_texture!=hair.alternate.roughness_texture
        or hair.original.transparency!=hair.alternate.transparency or not snapshot_equal(posed,snapshot())):
        return {}
    hair_menu.item_selected.emit(-1)
    if not hair.changed or hair_menu.selected!=1:
        return {}
    hair_menu.item_selected.emit(0)
    await process_frame
    if (hair.changed or hair_menu.selected!=0 or model.get_surface_override_material(0)!=null
        or model.get_active_material(0)!=hair.original or model.mesh!=hair.original_mesh
        or model.skin!=skin or model.skeleton!=route or model.get_world_3d()!=world
        or camera.transform!=front or side_camera.transform!=side
        or not snapshot_equal(posed,snapshot()) or attached_snapshot()!=companions
        or memory.values()!=state or past!=memory.undo_depth() or future!=memory.redo_depth()
        or memory.slot("A")!=recorded_a or memory.slot("B")!=recorded_b):
        return {}
    return {"png_sha256":HairTrial.SHA,"ilk_gorunum_ozgun":true,"geri_donus_ayni_malzeme":true,
        "ayni_ag_ve_iskelet":true,"ayni_iki_kamera":true,"ayni_mimik_ve_gecmis":true,"gorsel_kabul":false}

func probe_optic()->Dictionary:
    if optic.changed or optic.target.mesh!=optic.original or optic_menu.selected!=0 or optic_menu.get_parent() is ScrollContainer:
        return {}
    if not pair_enabled:
        pairing.button_pressed=true
    request_closeup(1)
    var jaw:=sliders["jawOpen"] as HSlider
    var blink:=sliders["eyeBlinkRight"] as HSlider
    jaw.value=.21
    blink.value=.29
    await process_frame
    var front:=camera.transform
    var side:=side_camera.transform
    var initial_pose:=snapshot()
    var siblings:=attached_snapshot()
    var state:=memory.values()
    var past:=memory.undo_depth()
    var next:=memory.redo_depth()
    var skin:=optic.target.skin
    var world:=optic.target.get_world_3d()
    optic_menu.item_selected.emit(1)
    await process_frame
    if (not optic.changed or optic.target.mesh!=optic.alternate or optic_menu.selected!=1
        or optic.target.skin!=skin or optic.target.get_world_3d()!=world
        or camera.transform!=front or side_camera.transform!=side
        or not snapshot_equal(initial_pose,snapshot()) or attached_snapshot()!=siblings
        or memory.values()!=state or past!=memory.undo_depth() or next!=memory.redo_depth()
        or not is_equal_approx(jaw.value,.21) or not is_equal_approx(blink.value,.29)):
        return {}
    optic_menu.item_selected.emit(-1)
    if not optic.changed or optic_menu.selected!=1:
        return {}
    optic_menu.item_selected.emit(0)
    await process_frame
    if (optic.changed or optic.target.mesh!=optic.original or optic_menu.selected!=0
        or not snapshot_equal(initial_pose,snapshot()) or attached_snapshot()!=siblings
        or camera.transform!=front or side_camera.transform!=side
        or memory.values()!=state or past!=memory.undo_depth() or next!=memory.redo_depth()):
        return {}
    return {"onceki_yuzey":1,"deneme_yuzeyi":2,"ilk_gorunum_ozgun":true,"geri_donus_ayni_ag":true,
        "ayni_iskelet":true,"ayni_iki_kamera":true,"ayni_mimik_ve_gecmis":true,"kornea_pasif":true,
        "glb_sha256":IrisTrial.SHA,"gorsel_kabul":false}

# This witness uses the same Controls, labels, signals and baked mesh as the
# interactive review. The only test reset starts a clean in-memory journal.
func probe_history(neutral:PackedVector3Array)->Dictionary:
    memory=PoseModel.new()
    set_visible_pose(memory.values())
    if not (jump["A"] as Button).disabled or not apply_blend.disabled or not audition.disabled:
        return {}
    var jaw:=sliders["jawOpen"] as HSlider
    var lid:=sliders["eyeBlinkLeft"] as HSlider
    var cheek:=sliders["cheekSquintRight"] as HSlider
    var smile:=sliders["mouthSmileLeft"] as HSlider
    jaw.drag_started.emit()
    for tick in [.05,.11,.17,.20]:
        jaw.value=tick
    if memory.undo_depth()!=0 or not back.disabled or not memory.active_drag():
        return {}
    jaw.drag_ended.emit(true)
    await process_frame
    if memory.undo_depth()!=1 or memory.active_drag() or movement(neutral,snapshot())[0]<1000:
        return {}
    back.pressed.emit()
    if not snapshot_equal(neutral,snapshot()) or not is_zero_approx(jaw.value):
        return {}
    forward.pressed.emit()
    if not is_equal_approx(jaw.value,.20):
        return {}
    lid.value=.30
    (memories["A"] as Button).pressed.emit()
    var weight_a:=memory.values()
    var geom_a:=snapshot()
    if memory.slot("A")!=weight_a or movement(neutral,geom_a)[0]<1200:
        return {}
    reset.pressed.emit()
    cheek.value=.18
    smile.value=.24
    (memories["B"] as Button).pressed.emit()
    var weight_b:=memory.values()
    var geom_b:=snapshot()
    if memory.slot("B")!=weight_b or movement(geom_a,geom_b)[0]<2000 or apply_blend.disabled:
        return {}
    var unchanged_camera:=camera.transform
    var depth:=memory.undo_depth()
    var depth_redo:=memory.redo_depth()
    audition.set_pressed(true)
    blend.value=0.
    if not snapshot_equal(geom_a,snapshot()) or memory.values()!=weight_b or jaw.editable:
        return {}
    blend.value=100.
    if not snapshot_equal(geom_b,snapshot()):
        return {}
    blend.value=50.
    await process_frame
    var half:=snapshot()
    var distance:=geometry_midpoint_error(geom_a,geom_b,half)
    var mixed:=memory.blended(50)
    if distance<0. or distance>.000002 or memory.undo_depth()!=depth or memory.redo_depth()!=depth_redo:
        return {}
    var preserved:=snapshot()
    # Disallowed single-slider edits are not supposed to alter an audition.
    jaw.value_changed.emit(.45)
    if not snapshot_equal(preserved,snapshot()) or memory.values()!=weight_b:
        return {}
    audition.set_pressed(false)
    if not jaw.editable or not snapshot_equal(geom_b,snapshot()) or memory.undo_depth()!=depth:
        return {}
    apply_blend.pressed.emit()
    if memory.values()!=mixed or memory.undo_depth()!=depth+1 or not snapshot_equal(half,snapshot()):
        return {}
    back.pressed.emit()
    if not snapshot_equal(geom_b,snapshot()) or memory.redo_depth()!=1:
        return {}
    forward.pressed.emit()
    if not snapshot_equal(half,snapshot()):
        return {}
    (jump["A"] as Button).pressed.emit()
    if not snapshot_equal(geom_a,snapshot()) or not camera.transform.is_equal_approx(unchanged_camera):
        return {}
    back.pressed.emit()
    if not snapshot_equal(half,snapshot()) or memory.redo_depth()!=1:
        return {}
    smile.value=.2
    if memory.redo_depth()!=0 or not forward.disabled or memory.slot("A")!=weight_a or memory.slot("B")!=weight_b:
        return {}
    (forget_pose["B"] as Button).pressed.emit()
    if memory.has_slot("B") or not apply_blend.disabled or not audition.disabled:
        return {}
    reset.pressed.emit()
    if not snapshot_equal(neutral,snapshot()) or not camera.transform.is_equal_approx(unchanged_camera):
        return {}
    var route:=await pointer_control_witness(neutral)
    if route.is_empty():
        return {}
    return {"a":Array(weight_a),"b":Array(weight_b),"orta":Array(mixed),"kaydirma_adimi":1,"yerel_isaretci":route,
            "kose_sayisi":half.size(),"en_buyuk_orta_hata_metre":distance,"gecmis_yazmayan_onizleme":true,
            "gecmis_dallanmasi":true,"notre_dondu":true,"kadraj_degismedi":true}

# Drive Godot's own viewport input, never a physical pointer or host window.
# This catches signal-order changes (pressed value vs drag_started) that a
# signal-only proof cannot detect.
func pointer_control_witness(neutral:PackedVector3Array)->Dictionary:
    var jaw:=sliders["jawOpen"] as HSlider
    memory=PoseModel.new()
    set_visible_pose(memory.values())
    await process_frame
    var bounds:=jaw.get_global_rect()
    if bounds.size.x<80. or bounds.size.y<6.:
        return {}
    var start:=bounds.position+Vector2(12.,bounds.size.y*.5)
    var middle:=bounds.position+Vector2(bounds.size.x*.31,bounds.size.y*.5)
    var end:=bounds.position+Vector2(bounds.size.x*.56,bounds.size.y*.5)
    var origin_events:=events
    push_pointer(start,true)
    await process_frame
    move_pointer(start,middle)
    move_pointer(middle,end)
    await process_frame
    if not memory.active_drag() or memory.undo_depth()!=0:
        return {}
    push_pointer(end,false)
    await process_frame
    if memory.active_drag() or memory.undo_depth()!=1 or events-origin_events<2:
        return {}
    var pose:=snapshot()
    if movement(neutral,pose)[0]<1000:
        return {}
    back.pressed.emit()
    if not snapshot_equal(neutral,snapshot()) or not is_zero_approx(jaw.value):
        return {}
    forward.pressed.emit()
    if not snapshot_equal(pose,snapshot()):
        return {}
    var final_tick:=roundi(jaw.value*100.)
    reset.pressed.emit()
    if not snapshot_equal(neutral,snapshot()):
        return {}
    return {"sinyaller":events-origin_events,"son_yuzde":final_tick,"cozulen_gecmis_adimi":1}

func push_pointer(where:Vector2,pressed:bool)->void:
    var input:=InputEventMouseButton.new()
    input.button_index=MOUSE_BUTTON_LEFT
    input.button_mask=MOUSE_BUTTON_MASK_LEFT if pressed else 0
    input.position=where
    input.global_position=where
    input.pressed=pressed
    root.push_input(input,true)

func move_pointer(previous:Vector2,where:Vector2)->void:
    var input:=InputEventMouseMotion.new()
    input.button_mask=MOUSE_BUTTON_MASK_LEFT
    input.relative=where-previous
    input.position=where
    input.global_position=where
    root.push_input(input,true)

func probe_closeups(neutral:PackedVector3Array,attached_neutral:Dictionary)->Dictionary:
    if closeup_regions.size()!=3 or pairing.disabled:
        printerr("Gerçek Derin yakın plan bölgelerinin sabit sınırları bulunamadı.")
        return {}
    memory=PoseModel.new()
    set_visible_pose(memory.values())
    var jaw:=sliders["jawOpen"] as HSlider
    var eye_left:=sliders["eyeBlinkLeft"] as HSlider
    var eye_right:=sliders["eyeBlinkRight"] as HSlider
    var laugh:=sliders["mouthSmileRight"] as HSlider
    var brow:=sliders["cheekSquintLeft"] as HSlider
    # Open with unfilled slots to prove a missing named expression is not an
    # implicit neutral, and cannot change the approved source or edit journal.
    pairing.set_pressed(true)
    if not pair_enabled or not pair_expression.is_item_disabled(A_POSE) or not pair_expression.is_item_disabled(B_POSE):
        return {}
    pair_expression.item_selected.emit(A_POSE)
    if not snapshot_equal(neutral,snapshot()) or pair_expression.selected!=WORKING:
        return {}
    pairing.set_pressed(false)
    jaw.value=.20
    eye_left.value=.32
    (memories["A"] as Button).pressed.emit()
    var a:=snapshot()
    var attached_a:=attached_snapshot()
    reset.pressed.emit()
    laugh.value=.34
    eye_right.value=.28
    (memories["B"] as Button).pressed.emit()
    var b:=snapshot()
    var attached_b:=attached_snapshot()
    brow.value=.16
    jaw.value=.20
    back.pressed.emit() # Leave actual redo evidence to preserve too.
    var working:=snapshot()
    var attached_work:=attached_snapshot()
    var linked:=verify_attached_motion(attached_neutral,attached_a,attached_b)
    if linked.is_empty():
        printerr("Diş, dil veya kirpiğin mevcut yerel mimiği doğrulanamadı.")
        return {}
    var edit:=memory.values()
    var before_a:=memory.slot("A")
    var before_b:=memory.slot("B")
    var prior:=memory.undo_depth()
    var redo:=memory.redo_depth()
    if movement(a,b)[0]<1200 or movement(working,b)[0]<100 or redo!=1:
        return {}
    views.select(QUARTER)
    views.item_selected.emit(QUARTER)
    var old_camera:=camera.transform
    var old_span:=camera.size
    var world:=camera.get_world_3d()
    pairing.set_pressed(true)
    await process_frame
    await process_frame
    if not pair_enabled or not side_pane.visible or side_camera.get_world_3d()!=world or side_camera.get_viewport()==camera.get_viewport():
        printerr("İki kamera gerçek sahneyi iki ayrı görüntü düzleminde paylaşmadı.")
        return {}
    if side_window.render_target_update_mode!=SubViewport.UPDATE_ALWAYS or not snapshot_equal(working,snapshot()):
        return {}
    var evidence:Dictionary={}
    for i in CLOSEUPS.size():
        var zone:=CLOSEUPS[i]
        view_zone.select(i)
        view_zone.item_selected.emit(i)
        await process_frame
        var region:AABB=closeup_regions[zone]["bolge"]
        var front:=closeup_model.projection(region,camera)
        var side:=closeup_model.projection(region,side_camera)
        if front.size()!=8 or side.size()!=8 or front==side or not is_equal_approx(camera.size,side_camera.size):
            printerr("Gerçek yakın plan iki eşlenmiş açıya sığmadı: "+zone+" "+str(camera.size))
            return {}
        var first_angle:=camera.transform
        var second_angle:=side_camera.transform
        # These are actual loaded, baked coordinates from the one visible
        # mesh. Changes may not move either region's calibrated cameras.
        for pair in [[NEUTRAL_POSE,neutral,attached_neutral],[A_POSE,a,attached_a],
                [B_POSE,b,attached_b],[WORKING,working,attached_work]]:
            pair_expression.select(pair[0])
            pair_expression.item_selected.emit(pair[0])
            await process_frame
            if (not snapshot_equal(pair[1],snapshot()) or not attached_equal(pair[2],attached_snapshot())
                    or not camera.transform.is_equal_approx(first_angle)
                    or not side_camera.transform.is_equal_approx(second_angle)):
                return {}
            if not sliders_still(edit) or memory.values()!=edit or memory.slot("A")!=before_a or memory.slot("B")!=before_b:
                return {}
        evidence[zone]={"on":front,"uc_ceyrek":side,"yukseklik_metre":camera.size,
            "referans_kose":closeup_regions[zone]["referans_kose"],"merkez_y":region.get_center().y}
    if evidence["goz"]["merkez_y"]<=evidence["agiz"]["merkez_y"]+.025:
        printerr("Ağız ve gözlerin özgün merkezleri ayrışmadı: "+JSON.stringify(evidence))
        return {}
    if evidence["goz"]["yukseklik_metre"]>=evidence["yuz"]["yukseklik_metre"] or evidence["agiz"]["yukseklik_metre"]>=evidence["yuz"]["yukseklik_metre"]*.83:
        return {}
    # Resize the actual private editor viewport, not a physical window or
    # input device. Its two region frames must recalibrate to one scale.
    var original_size:=root.content_scale_size
    var old_pair_size:=camera.get_viewport().get_visible_rect().size
    root.content_scale_size=Vector2i(950,620)
    for frame in 5:
        await process_frame
    var new_pair_size:=camera.get_viewport().get_visible_rect().size
    var mouth:AABB=closeup_regions["agiz"]["bolge"]
    var after_front:=closeup_model.projection(mouth,camera)
    var after_side:=closeup_model.projection(mouth,side_camera)
    if (new_pair_size==old_pair_size or after_front.size()!=8 or after_side.size()!=8
            or not is_equal_approx(camera.size,side_camera.size) or not attached_equal(attached_work,attached_snapshot())
            or not snapshot_equal(working,snapshot())):
        printerr("Eşlenmiş ağız kadrajı yeniden boyutlandırmada doğrulanamadı: "+str(old_pair_size)+" -> "+str(new_pair_size))
        return {}
    root.content_scale_size=original_size
    for frame in 5:
        await process_frame
    if not is_equal_approx(camera.size,evidence["agiz"]["yukseklik_metre"]):
        return {}
    pair_expression.item_selected.emit(A_POSE)
    if not snapshot_equal(a,snapshot()):
        return {}
    # Hidden UI/control invocations never replace the exact work pose.
    jaw.value_changed.emit(.45)
    reset.pressed.emit()
    back.pressed.emit()
    forward.pressed.emit()
    (forget_pose["A"] as Button).pressed.emit()
    (memories["B"] as Button).pressed.emit()
    if memory.undo_depth()!=prior or memory.redo_depth()!=redo or not snapshot_equal(a,snapshot()):
        return {}
    pairing.set_pressed(false)
    await process_frame
    if (pair_enabled or side_pane.visible or side_window.render_target_update_mode!=SubViewport.UPDATE_DISABLED
            or not sliders_still(edit) or not snapshot_equal(working,snapshot()) or memory.values()!=edit
            or not attached_equal(attached_work,attached_snapshot())
            or memory.undo_depth()!=prior or memory.redo_depth()!=redo or not camera.transform.is_equal_approx(old_camera)
            or not is_equal_approx(camera.size,old_span) or memory.slot("A")!=before_a or memory.slot("B")!=before_b):
        return {}
    # A previous redo remains effective after closing comparison.
    forward.pressed.emit()
    if memory.redo_depth()!=0 or not is_equal_approx(jaw.value,.20):
        return {}
    back.pressed.emit()
    if memory.redo_depth()!=redo or not snapshot_equal(working,snapshot()):
        return {}
    return {"bolgeler":evidence,"bagli_mimikler":linked,"ortak_dunya":true,"tek_ag_kontrolu":true,"notr_ve_iki_poz":true,
        "kaydirici_ve_gecmis_degismedi":true,"ilk_kadraj_geri_geldi":true,"sonraki_adim_korundu":true,
        "ortak_yeniden_boyut":[[old_pair_size.x,old_pair_size.y],[new_pair_size.x,new_pair_size.y]]}

func attached_snapshot()->Dictionary:
    var result:Dictionary={}
    for authored in attached:
        var mesh:MeshInstance3D=attached[authored]
        var baked:=bake_vertices(mesh)
        if baked.size()<100:
            return {}
        result[authored]=baked
    return result

func attached_equal(first:Dictionary,second:Dictionary)->bool:
    if first.size()!=ATTACHED_CHANNELS.size() or second.size()!=first.size():
        return false
    for authored in ATTACHED_CHANNELS:
        if not first.has(authored) or not second.has(authored) or not snapshot_equal(first[authored],second[authored]):
            return false
    return true

func verify_attached_motion(neutral:Dictionary,a:Dictionary,b:Dictionary)->Dictionary:
    var proof:Dictionary={}
    if neutral.size()!=3 or a.size()!=3 or b.size()!=3:
        return proof
    for authored in ["_teeth_base","_tongue01","_eyelashes01"]:
        var first:=movement(neutral[authored],a[authored])
        var second:=movement(neutral[authored],b[authored])
        if first[0]<10 or first[1]<.0001:
            return {}
        if authored=="_eyelashes01":
            if second[0]<10 or first[2]*second[2]>=0. or absf(first[2]-second[2])<.015:
                return {}
        elif second[0]!=0:
            return {}
        proof[authored]={"a_degisen_kose":first[0],"b_degisen_kose":second[0],"a_en_buyuk_metre":first[1],
            "a_x":first[2],"b_x":second[2],"toplam_kose":neutral[authored].size()}
    return proof

func sliders_still(ticks:PackedInt32Array)->bool:
    for i in NAMES.size():
        var handle:=sliders[NAMES[i]] as HSlider
        if not is_equal_approx(handle.value,float(ticks[i])/100.):
            return false
    return true

func geometry_midpoint_error(first:PackedVector3Array,second:PackedVector3Array,actual:PackedVector3Array)->float:
    if first.size()!=second.size() or second.size()!=actual.size() or actual.size()<10000:
        return -1.
    var greatest:=0.
    for i in actual.size():
        greatest=maxf(greatest,first[i].lerp(second[i],.5).distance_to(actual[i]))
    return greatest

func snapshot()->PackedVector3Array:
    return bake_vertices(selected)

func bake_vertices(instance:MeshInstance3D)->PackedVector3Array:
    var baked:=instance.bake_mesh_from_current_blend_shape_mix()
    var vertices:=PackedVector3Array()
    if baked==null:
        return vertices
    for s in baked.get_surface_count():
        vertices.append_array(baked.surface_get_arrays(s)[Mesh.ARRAY_VERTEX])
    return vertices

func movement(first:PackedVector3Array,last:PackedVector3Array)->Array:
    if first.size()!=last.size():
        return [0,0.,0.]
    var changed:=0
    var maximum:=0.
    var sum_x:=0.
    for i in last.size():
        var distance:=first[i].distance_to(last[i])
        if distance>.000001:
            changed+=1
            maximum=maxf(maximum,distance)
            sum_x+=(selected.global_transform*first[i]).x
    return [changed,maximum,0. if changed==0 else sum_x/changed]

func snapshot_equal(first:PackedVector3Array,last:PackedVector3Array)->bool:
    return first.size()==last.size() and movement(first,last)[0]==0
