extends SceneTree
# Test through real exported actor scenes and the existing Godot review controls.
const ACTOR:="kisi-25"
const MARKER:="yuzle-birlikte-gulumseme-1"
const PARTS:=["lip-upper","lip-lower","lip-seam"]
var problems:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(ok:bool,note:String)->bool:
    if not ok:
        problems.append(note)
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
    need(false,"Native gülümseme veya kamera seçeneği yok.")

func read_weights(mesh:MeshInstance3D)->PackedFloat32Array:
    var values:=PackedFloat32Array()
    for i in mesh.get_blend_shape_count():
        values.append(mesh.get_blend_shape_value(i))
    return values

func mouths(actor:Node3D)->Dictionary:
    var shapes:Dictionary={}
    for node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=node as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        var label:String=info.get("aura_portrait_part","")
        if label in PARTS:shapes[label]=mesh
    return shapes

func read_mouths(parts:Dictionary)->Dictionary:
    var values:Dictionary={}
    for which:String in PARTS:
        values[which]=read_weights(parts[which])
    return values

func other_state(actor:Node3D,face:MeshInstance3D)->Dictionary:
    var state:Dictionary={}
    for node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=node as MeshInstance3D
        if not mesh.get_blend_shape_count():continue
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_portrait_part","") in PARTS:continue
        var weights:=read_weights(mesh)
        if mesh==face:weights=weights.slice(1)
        state[mesh.get_path()]=weights
    return state

func expect_pose(mouth:Dictionary,shape:int,smile:float,size:float)->void:
    for label:String in PARTS:
        var mesh:MeshInstance3D=mouth[label]
        var pose:=read_weights(mesh)
        need(pose.size()==7 and is_equal_approx(pose[0],smile),
            "Gerçek üç ağız ağı gülümseme biçimini birlikte taşımadı.")
        if pose.size()!=7:continue
        for i in range(1,7):
            need(is_equal_approx(pose[i],size if i==shape else 0.),
                "Seçilmeyen gerçek diyalog biçimi de değişti.")

func use_actor(viewer:Node,patch_available:bool)->Dictionary:
    if not need(activate(viewer,ACTOR),"Diyalog ve yüz işçiliği onaylı oyuncu açılmadı."):return {}
    var actor:Node3D=viewer.cast_nodes[ACTOR]
    var position:=actor.global_transform
    viewer.portrait.trigger.pressed.emit()
    var portrait:Node=viewer.portrait
    var studio:Node=portrait.studio
    pick(studio.views,8)
    need(studio.mouth_row.visible and studio.smile_speech_row.is_visible_in_tree()==patch_available,
        "Birleşik önizleme yeni düzenlenebilir gülümseme onayına uymuyor.")
    var mouth:=mouths(actor)
    if not need(mouth.size()==3,"Üç fiziksel konuşma ağı yok."):return {}
    for mesh in mouth.values():
        var info:Dictionary=mesh.get_meta("extras",{})
        need((info.get("aura_smile_attachment","")==MARKER)==patch_available,
            "Doğrudan kullanılan onaylı geometri ile ses önizlemesi ayrıldı.")
    if not patch_available:return {"arsiv":true}
    portrait.sliders["smile"].value=.33
    portrait.gaze_slider.value=.61
    portrait.sliders["left_eye"].value=.39
    portrait.craft_sliders[0].value=.26
    portrait.brow_sliders["L"].value=-.42
    for part in mouth.values():
        part.set_blend_shape_value(4,.21)
        part.set_blend_shape_value(6,.12)
    var untouched:=read_mouths(mouth)
    pick(studio.mouth_picker,3)
    studio.mouth_strength.value=.31
    var manual:=read_mouths(mouth)
    var reference_face:=read_weights(portrait.face)
    var rest:=other_state(actor,portrait.face)
    var checked:=[]
    for item in [[1,1],[2,2],[3,4],[4,6]]:
        pick(studio.smile_speech_picker,item[0])
        expect_pose(mouth,item[1],.57,.68)
        need(is_equal_approx(portrait.face.get_blend_shape_value(0),.57) and not portrait.sliders["smile"].editable
            and studio.mouth_picker.disabled and study_active(studio),
            "Birleşik önizleme gerçek başı etkilemedi veya çakışan denetimi kilitlemedi.")
        studio.request_mouth_shape(2)
        expect_pose(mouth,item[1],.57,.68)
        need(other_state(actor,portrait.face)==rest,"Kaş, göz, yanak veya bakışa yazıldı.")
        checked.append(item[0])
    studio.smile_speech_clear.pressed.emit()
    need(read_mouths(mouth)==manual and read_weights(portrait.face)==reference_face
        and other_state(actor,portrait.face)==rest and portrait.sliders["smile"].editable
        and studio.mouth_picker.selected==3 and is_equal_approx(studio.mouth_strength.value,.31),
        "Önceki ifadeye dön, ham manuel ağırlıkları veya denetimi birebir geri yüklemedi.")
    studio.mouth_clear.pressed.emit()
    need(read_mouths(mouth)==untouched,"Var olan manuel temizleme doğru altında yatan ifadeyi unutmuş.")
    pick(studio.smile_speech_picker,1)
    pick(studio.views,0)
    need(read_mouths(mouth)==untouched and read_weights(portrait.face)==reference_face
        and not studio.smile_speech_row.visible and portrait.sliders["smile"].editable,
        "Ağız kadrajından normale geçerken geçici gülümseme veya ses biçimi taşındı.")
    pick(studio.views,8)
    pick(studio.smile_speech_picker,3)
    viewer.dialogue_button.pressed.emit()
    need(viewer.current_clip=="Diyalog" and viewer.active_players.size()==1
        and studio.smile_speech_picker.disabled and not studio.smile_speech_row.visible
        and is_equal_approx(portrait.sliders["smile"].value,0.),
        "Kayıtlı diyalog gerçek ağız denetiminin yetkisini geri almadı.")
    viewer.scrub(4./7.)
    expect_pose(mouth,4,0.,1.)
    var dial:=read_mouths(mouth)
    studio.request_smile_speech(1)
    need(read_mouths(mouth)==dial,"Kilitli önizleme gerçek diyalog kaydına yazdı.")
    viewer.select_cast(0)
    need(not portrait.close_up and not studio.smile_speech_row.visible
        and portrait.sliders["smile"].editable and position==actor.global_transform,
        "Portre kapanınca geçici gülümseme kilidi/konumu kaldı.")
    need(activate(viewer,"kisi-11"),"Diyalog onaysız ikinci yerel oyuncu bulunamadı.")
    portrait.trigger.pressed.emit()
    need(not studio.smile_speech_row.is_visible_in_tree()
        and studio.smile_speech_clear.disabled,"Önceki diyalog kapsamı diğer oyuncuya taşındı.")
    return {"ornekler":checked,"manuel_aynen":true,"diyalog_aynen":true,"aktor_ayri":true}

func study_active(studio:Node)->bool:
    return studio.smile_speech_row.is_visible_in_tree() and not studio.smile_speech_clear.disabled

func run()->void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        quit(2)
        return
    var packed:=load("res://review.tscn") as PackedScene
    if not packed:
        quit(2)
        return
    var viewer:Node=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var out:=use_actor(viewer,"--once" not in OS.get_cmdline_user_args())
    viewer.free()
    if problems.is_empty():print("AURA_SMILE_SPEECH_PRESETS_GODOT_OK: ",JSON.stringify(out))
    quit(0 if problems.is_empty() else 5)
