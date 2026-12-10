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

var selected: MeshInstance3D
var slots: Dictionary = {}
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
            if body.get_blend_shape_count()==NAMES.size():
                if selected!=null:
                    return false
                selected=body
    if selected==null or mesh_total!=9 or rig_total!=1:
        return false
    for i in selected.get_blend_shape_count():
        var name:=String(selected.mesh.get_blend_shape_name(i))
        if not NAMES.has(name) or slots.has(name) or not is_zero_approx(selected.get_blend_shape_value(i)):
            return false
        slots[name]=i
    return slots.size()==NAMES.size()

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
    if args.size()!=2 or args[0].length()!=64 or not ["incele","kanit"].has(args[1]):
        fail("Yerel plan onayı ve inceleme kipi gerekli.")
        return
    var figure:=read_model(args[0])
    if figure==null or not select_mesh(figure):
        if figure!=null:
            figure.free()
        fail("Kesin Derin paketi veya yedi yerel mimik doğrulanamadı.")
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
    var surface:=Control.new()
    root.add_child(surface)
    surface.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    var layout:=HBoxContainer.new()
    surface.add_child(layout)
    layout.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    var host:=SubViewportContainer.new()
    host.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    host.stretch=true
    layout.add_child(host)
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

    var scroll:=ScrollContainer.new()
    scroll.custom_minimum_size.x=344.
    scroll.horizontal_scroll_mode=ScrollContainer.SCROLL_MODE_DISABLED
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
    label(controls,"Yedi geçici mimik. Animasyon klibi, oyun denetimi ve üretim izni yok.")
    var close:=Button.new()
    close.text="İncelemeyi kapat"
    close.pressed.connect(func(): quit(0))
    controls.add_child(close)
    return true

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
    if index!=FRONT and index!=QUARTER:
        return
    current_view=index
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
    if not audition.button_pressed and memory.begin():
        refresh_history()

func finish_drag(_reported_change:bool)->void:
    memory.finish()
    refresh_history()

func change(raw:float,key:String,count_event:=true)->void:
    if not slots.has(key) or not is_finite(raw) or audition.button_pressed:
        return
    var tick:=roundi(clampf(raw,0.,LIMIT)*100.)
    memory.set_tick(NAMES.find(key),tick)
    render_tick(key,tick)
    refresh_history()
    if count_event:
        events+=1

func render_tick(key:String,tick:int)->void:
    var applied:=float(tick)/100.
    selected.set_blend_shape_value(slots[key],applied)
    (sliders[key] as HSlider).set_value_no_signal(applied)
    (amounts[key] as Label).text="%"+str(tick)

func set_visible_pose(values:PackedInt32Array)->void:
    if not memory.valid(values):
        return
    for i in NAMES.size():
        render_tick(NAMES[i],values[i])
    refresh_history()

func finish_audition()->void:
    if audition.button_pressed:
        audition.set_pressed_no_signal(false)
        set_visible_pose(memory.values())

func clear_shapes()->void:
    finish_audition()
    memory.neutral()
    set_visible_pose(memory.values())

func capture_pose(key:String)->void:
    if audition.button_pressed:
        return
    if memory.capture(key):
        refresh_history()

func load_pose(key:String)->void:
    finish_audition()
    if memory.apply(key):
        set_visible_pose(memory.values())

func remove_pose(key:String)->void:
    finish_audition()
    if memory.clear_slot(key):
        refresh_history()

func blend_changed(raw:float)->void:
    blend_amount.text="%"+str(roundi(raw))
    if audition.button_pressed:
        set_visible_pose(memory.blended(roundi(raw)))

func audition_changed(on:bool)->void:
    if on and not memory.active_drag():
        var mixed:=memory.blended(roundi(blend.value))
        if memory.valid(mixed):
            set_visible_pose(mixed)
            return
    audition.set_pressed_no_signal(false)
    set_visible_pose(memory.values())

func save_blend()->void:
    var candidate:=memory.blended(roundi(blend.value))
    if not memory.valid(candidate):
        return
    finish_audition()
    memory.commit(candidate)
    set_visible_pose(memory.values())

func step_back()->void:
    finish_audition()
    if memory.undo():
        set_visible_pose(memory.values())

func step_forward()->void:
    finish_audition()
    if memory.redo():
        set_visible_pose(memory.values())

func refresh_history()->void:
    if reset==null:
        return
    var dragging:=memory.active_drag()
    var temporary:=audition.button_pressed
    var both:=memory.has_slot("A") and memory.has_slot("B")
    for key in ["A","B"]:
        var exists:=memory.has_slot(key)
        (memories[key] as Button).disabled=dragging or temporary
        (jump[key] as Button).disabled=dragging or not exists
        (forget_pose[key] as Button).disabled=dragging or not exists
        var saved:=memory.slot(key)
        var total:=0
        for strength in saved:
            if strength>0:
                total+=1
        (snapshot_text[key] as Label).text=key+" · "+(str(total)+" etkin mimik" if exists else "Boş")
    for key in NAMES:
        (sliders[key] as HSlider).editable=not temporary
    blend.editable=both and not dragging
    audition.disabled=not both or dragging
    apply_blend.disabled=not both or dragging
    reset.disabled=dragging
    back.disabled=not temporary and (dragging or memory.undo_depth()==0)
    forward.disabled=not temporary and (dragging or memory.redo_depth()==0)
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
    var journal:=await probe_history(neutral)
    if journal.is_empty():
        fail("Yerel mimik karşılaştırması ve kesin geri alma doğrulanamadı.")
        return
    var camera_xyz:=func(v:Vector3):return [v.x,v.y,v.z]
    print("AURA_DERIN_GODOT_KONTROL ",JSON.stringify({
        "plan_sha256":plan_pin,"glb_sha256":MODEL_SHA,"kontroller":records,"sinyaller":singles,"poz_gecmisi":journal,
        "notr_koseler":neutral.size(),"onceki_kadraj":camera_xyz.call(before.origin),
        "uc_ceyrek_kadraj":camera_xyz.call(quarter),"yerel_onizleme":true,"sahne_kaydi":false,
        "yuz_merkezi":camera_xyz.call(authored_face.get_center()),"yuz_boyutu":camera_xyz.call(authored_face.size),
        "beden_merkezi":camera_xyz.call(whole_actor.get_center()),"yuz_izdusumu_on":straight,"yuz_izdusumu_sol":related,
    }))
    quit(0)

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

func geometry_midpoint_error(first:PackedVector3Array,second:PackedVector3Array,actual:PackedVector3Array)->float:
    if first.size()!=second.size() or second.size()!=actual.size() or actual.size()<10000:
        return -1.
    var greatest:=0.
    for i in actual.size():
        greatest=maxf(greatest,first[i].lerp(second[i],.5).distance_to(actual[i]))
    return greatest

func snapshot()->PackedVector3Array:
    var baked:=selected.bake_mesh_from_current_blend_shape_mix()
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
