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
        change(0.,key,false)
    reset=Button.new()
    reset.text="Nötr mimiğe dön"
    reset.pressed.connect(clear_shapes)
    controls.add_child(reset)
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

func change(raw:float,key:String,count_event:=true)->void:
    if not slots.has(key) or not is_finite(raw):
        return
    var applied:=clampf(raw,0.,LIMIT)
    selected.set_blend_shape_value(slots[key],applied)
    (sliders[key] as HSlider).set_value_no_signal(applied)
    (amounts[key] as Label).text="%"+str(roundi(applied*100.))
    if count_event:
        events+=1

func clear_shapes()->void:
    for key in NAMES:
        change(0.,key,false)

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
    var camera_xyz:=func(v:Vector3):return [v.x,v.y,v.z]
    print("AURA_DERIN_GODOT_KONTROL ",JSON.stringify({
        "plan_sha256":plan_pin,"glb_sha256":MODEL_SHA,"kontroller":records,"sinyaller":events,
        "notr_koseler":neutral.size(),"onceki_kadraj":camera_xyz.call(before.origin),
        "uc_ceyrek_kadraj":camera_xyz.call(quarter),"yerel_onizleme":true,"sahne_kaydi":false,
        "yuz_merkezi":camera_xyz.call(authored_face.get_center()),"yuz_boyutu":camera_xyz.call(authored_face.size),
        "beden_merkezi":camera_xyz.call(whole_actor.get_center()),"yuz_izdusumu_on":straight,"yuz_izdusumu_sol":related,
    }))
    quit(0)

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
