extends SceneTree
# Loaded by Godot against an exported selective AURA narrative project.
# Only real fitted blink meshes participate; do not mock the scene or timer.
const MARKER:="birlesen-kirpik-cizgisi-1"
const EYE_PARTS:=["lid","lash","eye","iris","iris-edge","pupil","eye-glint"]
var checks:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(ok:bool,problem:String)->bool:
    if not ok:
        checks.append(problem)
        printerr(problem)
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

func pick(button:OptionButton,index:int)->void:
    button.select(index)
    button.item_selected.emit(index)

func weights(mesh:MeshInstance3D)->PackedFloat32Array:
    var values:=PackedFloat32Array()
    for i in mesh.get_blend_shape_count():
        values.append(mesh.get_blend_shape_value(i))
    return values

func snapshot(actor:Node3D)->Dictionary:
    var value:Dictionary={}
    for node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=node as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if mesh.get_blend_shape_count()==0:continue
        value[mesh.get_path()]={"ag":mesh,"mimik":weights(mesh),
            "yan":info.get("aura_face_side",""),"grup":info.get("aura_portrait_part","")}
    return value

func unchanged(state:Dictionary,except_blink:String)->bool:
    for info:Dictionary in state.values():
        var mesh:MeshInstance3D=info["ag"]
        if not is_instance_valid(mesh):return false
        var expected:PackedFloat32Array=info["mimik"]
        var current:=weights(mesh)
        if current.size()!=expected.size():return false
        if info["yan"]==except_blink and info["grup"] in EYE_PARTS:
            if info["grup"] in ["lid","lash","eye"]:
                # These existing squint/widen channels deliberately get
                # masked on the currently blinking side and are restored.
                continue
            if current.slice(1)!=expected.slice(1):return false
        elif current!=expected:
            return false
    return true

func stamp(actor:Node3D,side:String)->Array[MeshInstance3D]:
    var result:Array[MeshInstance3D]=[]
    for node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=node as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_face_side")==side and info.get("aura_blink_seal")==MARKER:
            result.append(mesh)
    return result

func peak_set(pieces:Array[MeshInstance3D])->float:
    var peak:=0.
    for piece in pieces:
        peak=maxf(peak,piece.get_blend_shape_value(0))
    return peak

func observe(portrait:Node,pieces:Array[MeshInstance3D],state:Dictionary,side:String,base:float,
        minimum:float,until_complete:bool)->Dictionary:
    var time:=Time.get_ticks_msec()
    var progress:=0.
    var greatest:=base
    var started:bool=portrait.blink_active
    var frozen:=true
    var intact:=true
    while Time.get_ticks_msec()-time<6400:
        await process_frame
        if portrait.blink_active:
            started=true
            progress=maxf(progress,portrait.blink_elapsed)
            var seen:=peak_set(pieces)
            greatest=maxf(greatest,seen)
            for piece in pieces:
                frozen=frozen and absf(piece.get_blend_shape_value(0)-seen)<.001
            intact=intact and unchanged(state,side)
            var moving: String="left_eye" if side=="L" else "right_eye"
            var other: String="right_eye" if side=="L" else "left_eye"
            frozen=frozen and not portrait.sliders[moving].editable and portrait.sliders[other].editable
            if greatest>=minimum and not until_complete:break
        elif started:
            break
    need(started and progress>0. and greatest>base+.15 and greatest>=minimum,
        "Oynatma düğmesinden gerçek hareketli kapak görülmedi.")
    need(frozen,"Oynatımda gerçek kapaklar senkron değil veya elle düzenleme kilitlenmedi.")
    need(intact,"Seçili göz oynarken karşı göz, bakış, kaş veya başka mimik değişti.")
    return {"tepe":greatest,"sure_ms":Time.get_ticks_msec()-time,"ilerleme":progress}

func available(portrait:Node,expected:bool)->bool:
    return need(portrait.blink_row.is_visible_in_tree()==expected and (not expected or
        (portrait.blink_side.item_count==3 and portrait.blink_rate.item_count==2
        and not portrait.blink_start.disabled)),"Önizleme yalnız iki onaylı ve bağlı gözde görünmeli.")

func round_trip(viewer:Node)->Dictionary:
    if not need(activate(viewer,"kisi-25"),"Çifte onaylı tanık kaynak açılmadı."):return {}
    var actor:Node3D=viewer.cast_nodes["kisi-25"]
    var transform:=actor.global_transform
    var portrait:Node=viewer.portrait
    portrait.trigger.pressed.emit()
    if not available(portrait,true):return {}
    var left:=stamp(actor,"L")
    var right:=stamp(actor,"R")
    if not need(left.size()==3 and right.size()==3,
        "Gerçek iki kapak ve kirpik kaynakları eksik."):return {}
    portrait.sliders["left_eye"].value=.31
    portrait.sliders["right_eye"].value=.16
    portrait.lid_sliders["L"].value=-.47
    portrait.lid_sliders["R"].value=.54
    portrait.gaze_slider.value=.61
    portrait.brow_sliders["L"].value=-.35
    portrait.brow_sliders["R"].value=.42
    portrait.sliders["smile"].value=.25
    var base:=snapshot(actor)
    need(is_equal_approx(peak_set(left),.31) and is_equal_approx(peak_set(right),.16),
        "Elle seçilmiş iki farklı başlangıç değeri verilmedi.")
    pick(portrait.blink_side,1)
    pick(portrait.blink_rate,1)
    portrait.blink_start.pressed.emit()
    var slow:=await observe(portrait,left,base,"L",.31,.60,false)
    need(portrait.blink_active and not portrait.blink_cancel.disabled,"Yavaş sol önizleme erkenden bitti.")
    portrait.blink_cancel.pressed.emit()
    await process_frame
    need(not portrait.blink_active and portrait.sliders["left_eye"].editable and portrait.sliders["right_eye"].editable
        and is_equal_approx(portrait.sliders["left_eye"].value,.31)
        and is_equal_approx(portrait.sliders["right_eye"].value,.16) and unchanged(base,""),
        "İptal başlangıç değerlerini birebir döndürmedi veya elle düzenlemeyi kilitli bıraktı.")
    pick(portrait.blink_side,2)
    pick(portrait.blink_rate,0)
    portrait.blink_start.pressed.emit()
    var normal:=await observe(portrait,right,base,"R",.16,.91,true)
    need(not portrait.blink_active and portrait.sliders["left_eye"].editable and portrait.sliders["right_eye"].editable
        and unchanged(base,"") and actor.global_transform==transform,
        "Normal oynatım sonunda gerçek kaynak ağırlıkları veya oyuncu konumu değişti.")
    pick(portrait.blink_side,0)
    pick(portrait.blink_rate,1)
    portrait.blink_start.pressed.emit()
    await process_frame
    need(portrait.blink_active,"Oda kapanışı için yeniden başlayan gerçek önizleme yok.")
    portrait.trigger.pressed.emit()
    await process_frame
    need(not portrait.close_up and not portrait.blink_active and not portrait.blink_row.is_visible_in_tree(),
        "Portre kapanınca oynatım ve görünür seçim açık kaldı.")
    var closed:=snapshot(actor)
    for i in range(6):await process_frame
    need(unchanged(closed,"") and actor.global_transform==transform,
        "Portre kapalıyken eski oyuncuya gecikmiş şekil yazımı oldu.")
    if not need(activate(viewer,"kisi-16"),"Yalnız göz açıklığı onaylı negatif oyuncu seçilemedi."):
        return {}
    portrait.trigger.pressed.emit()
    available(portrait,false)
    portrait.trigger.pressed.emit()
    if not need(activate(viewer,"kisi-11"),"Kapsamı onaylı ikinci oyuncu seçilemedi."):return {}
    portrait.trigger.pressed.emit()
    available(portrait,true)
    need(not portrait.blink_active and portrait.sliders["left_eye"].editable and portrait.sliders["right_eye"].editable,
        "Eski oynatım yeni seçili oyuncuya taşındı.")
    return {"yavas_iptal":slow,"normal_bitir":normal,"eski_kaynak_dondu":true}

func run()->void:
    if not need(not DirAccess.dir_exists_absolute("res://incoming"),"Kaynak önbelleksiz gerçek proje gerekli."):
        quit(2)
        return
    var packed:=load("res://review.tscn") as PackedScene
    if not need(packed!=null,"Paketli gerçek öykü inceleme sahnesi eksik."):
        quit(2)
        return
    var viewer:Node=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var report:=await round_trip(viewer)
    viewer.free()
    if checks.is_empty():print("AURA_BLINK_PREVIEW_GODOT_OK: ",JSON.stringify(report))
    quit(0 if checks.is_empty() else 5)
