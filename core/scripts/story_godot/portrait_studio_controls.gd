extends VBoxContainer
## Selected-actor camera and lighting controls, independent of stored geometry.
signal frame_requested(heading: float, incline: float, framing: String)
signal smile_preview_requested(value: float)
const LightStudy = preload("res://portrait_light_study.gd")
const BASE_VIEW_COUNT:=6
const VIEWS := [
    ["Önden",0.,7.,"yuz"],
    ["Sol üç çeyrek",-36.,6.,"yuz"],
    ["Sağ üç çeyrek",36.,6.,"yuz"],
    ["Sol profil",-76.,5.,"yuz"],
    ["Sağ profil",76.,5.,"yuz"],
    ["Göz hizası",0.,0.,"goz"],
    ["Sol kulak · yakın",-79.,3.,"kulak-sol"],
    ["Sağ kulak · yakın",79.,3.,"kulak-sag"],
    ["Ağız · yakından",0.,3.,"agiz"],
    ["Boyun · önden",0.,-4.,"boyun"],
    ["Boyun · üç çeyrek",-34.,-4.,"boyun"],
    ["Gözler · sol üç çeyrek",-34.,1.,"goz"],
    ["Gözler · sağ üç çeyrek",34.,1.,"goz"],
    ["Sol göz kapağı · yakın",-18.,-1.,"kapak-sol"],
    ["Sağ göz kapağı · yakın",18.,-1.,"kapak-sag"],
]
const MOUTH_FRAME:=8
const NECK_FRAME:=9
const CURVED_EYE_FRAME:=11
const LID_FRAME:=13
const LID_STAMP:="tene-oturan-kapak-1"
const NECK_RELIEF:="boyun-gecisi-1"
const MOUTH_PARTS:=["lip-upper","lip-lower","lip-seam"]
const MOUTH_SHAPES:=["Gülümseme","A · Açık","E · Geniş","İ · Dar","O · Yuvarlak","U · Büzük","M · Dudak kapanışı"]
const SMILE_ATTACHMENT:="yuzle-birlikte-gulumseme-1"
const SMILE_SPEECH_PRESETS:=[
    ["Birleşik mimik seç",0,0.,0.],
    ["Gülümseme + A",1,.57,.68],
    ["Gülümseme + E",2,.57,.68],
    ["Gülümseme + O",4,.57,.68],
    ["Gülümseme + M",6,.57,.68],
]
var rig: Variant = null
var actor: Node3D
var face: MeshInstance3D
var surface_target: MeshInstance3D
var ears: Dictionary={}
var lid_sections:Dictionary={}
var lid_pose_envelopes:Dictionary={}
var lid_surface_picker:=OptionButton.new()
var _lid_frame:=""
var neck:MeshInstance3D
var _clean_frame:=false
var surface_label:=Label.new()
var views := OptionButton.new()
var profiles := OptionButton.new()
var surface := OptionButton.new()
var intensity := HSlider.new()
var percentage := Label.new()
var compare := Button.new()
var reset := Button.new()
var note := Label.new()
var mouth_row:=HFlowContainer.new()
var mouth_picker:=OptionButton.new()
var mouth_strength:=HSlider.new()
var mouth_clear:=Button.new()
var mouth_compare:=Button.new()
var mouth_note:=Label.new()
var _mouth_comparison:MouthComparison
var _mouth_comparison_host:=VBoxContainer.new()
var _mouth_parts:Dictionary={}
var _mouth_saved:Dictionary={}
var _mouth_busy:=false
var _mouth_framed:=false
var _curved_eye_views:=false
var smile_speech_row:=HFlowContainer.new()
var smile_speech_picker:=OptionButton.new()
var smile_speech_clear:=Button.new()
var smile_speech_note:=Label.new()
var _smile_slider:HSlider
var _smile_mix:Dictionary={}

func _ready() -> void:
    visible=false
    var heading := Label.new()
    heading.text="Portre çekim ve ışık incelemesi"
    add_child(heading)
    var framing := HFlowContainer.new()
    add_child(framing)
    _label(framing,"Kamera açısı")
    for index in BASE_VIEW_COUNT:
        views.add_item(VIEWS[index][0],index)
    views.tooltip_text="Yalnız seçili portreyi onaylı yüzeylerinden incele."
    views.fit_to_longest_item=false
    views.item_selected.connect(request_frame)
    views.custom_minimum_size.x=125.
    framing.add_child(views)
    build_mouth_controls()
    build_smile_speech_controls()
    var lighting := HFlowContainer.new()
    add_child(lighting)
    _label(lighting,"Aydınlatma")
    for mode in LightStudy.profiles():
        profiles.add_item(mode)
    profiles.fit_to_longest_item=false
    profiles.tooltip_text="Yalnız seçili karakterin geçici portre ışıkları."
    profiles.custom_minimum_size.x=135.
    profiles.item_selected.connect(func(_value): refresh())
    lighting.add_child(profiles)
    _label(lighting,"Işık gücü")
    intensity.min_value=0.
    intensity.max_value=1.4
    intensity.step=.01
    intensity.value=1.
    intensity.custom_minimum_size=Vector2(107,28)
    intensity.tooltip_text="Yalnız inceleme ışıklarını azalt veya artır."
    intensity.value_changed.connect(func(_value): refresh())
    lighting.add_child(intensity)
    percentage.text="%100"
    lighting.add_child(percentage)
    var inspecting := HFlowContainer.new()
    add_child(inspecting)
    surface_label.text="Yüz yüzeyi"
    inspecting.add_child(surface_label)
    lid_surface_picker.add_item("Üst kapak",0)
    lid_surface_picker.add_item("Alt kapak",1)
    lid_surface_picker.accessibility_name="Yakından incelenen göz kapağı yüzeyi"
    lid_surface_picker.tooltip_text="Kadrajı veya mimiği değiştirmeden üst ya da alt kapağın yüzeyini incele."
    lid_surface_picker.item_selected.connect(request_lid_surface)
    lid_surface_picker.visible=false
    inspecting.add_child(lid_surface_picker)
    for mode in ["Onaylı malzeme","Nötr form","Işıksız ten rengi"]:
        surface.add_item(mode)
    surface.fit_to_longest_item=false
    surface.custom_minimum_size.x=125.
    surface.tooltip_text="Yalnız kadrajı seçili yüzeyin malzeme ve formunu karşılaştır."
    surface.item_selected.connect(request_surface)
    inspecting.add_child(surface)
    var actions := HFlowContainer.new()
    add_child(actions)
    compare.text="Sahne ışığıyla karşılaştır"
    compare.toggle_mode=true
    compare.tooltip_text="Mevcut mimikleri ve kamera açısını değiştirmeden inceleme ışıklarını kapat."
    compare.toggled.connect(func(_value): refresh())
    actions.add_child(compare)
    reset.text="İnceleme ışığını sıfırla"
    reset.tooltip_text="Mimiklere, sahneye veya kamera açısına dokunmadan ışıkları kapat."
    reset.pressed.connect(reset_lighting)
    actions.add_child(reset)
    note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    add_child(note)
    close_study()

func _label(row: Control,name: String) -> void:
    var node := Label.new()
    node.text=name
    row.add_child(node)

func open_study(selected: Node3D, portrait: MeshInstance3D, curved_eye_views:bool=false) -> void:
    close_study()
    if not is_instance_valid(selected) or not is_instance_valid(portrait):
        return
    actor=selected
    face=portrait
    surface_target=face
    _curved_eye_views=curved_eye_views
    scan_ears()
    scan_lid_attachment()
    scan_mouth()
    scan_neck()
    refresh_views()
    visible=true
    rig=LightStudy.new()
    if not rig.bind(actor,face):
        rig.free()
        rig=null
    refresh()

func close_study() -> void:
    close_mouth_comparison()
    restore_mouth_pose()
    set_clean_frame(false)
    if is_instance_valid(rig):
        rig.detach()
    rig=null
    actor=null
    face=null
    surface_target=null
    ears.clear()
    lid_sections.clear()
    lid_pose_envelopes.clear()
    _lid_frame=""
    lid_surface_picker.select(0)
    lid_surface_picker.visible=false
    neck=null
    _mouth_parts.clear()
    _mouth_framed=false
    _curved_eye_views=false
    refresh_views()
    refresh_mouth_controls()
    surface_label.text="Yüz yüzeyi"
    visible=false
    views.select(0)
    surface.select(0)
    reset_lighting()

func camera_layer(candidate:Node3D) -> int:
    return rig.camera_layer(candidate) if is_instance_valid(rig) else 0

func set_clean_frame(enabled:bool) -> void:
    if _clean_frame==enabled:return
    _clean_frame=enabled
    profiles.set_item_text(0,"Dengeli portre ışığı" if enabled else "Sahnenin ışığı")
    compare.text="Dengeli ışıkla karşılaştır" if enabled else "Sahne ışığıyla karşılaştır"
    refresh()

func reset_lighting() -> void:
    profiles.select(0)
    intensity.set_value_no_signal(1.)
    compare.set_pressed_no_signal(false)
    refresh()

func refresh() -> void:
    var ready:=is_instance_valid(rig)
    profiles.disabled=not ready
    surface.disabled=not ready
    surface.set_item_disabled(2,not ready or not rig.has_paint())
    var examining:=ready and profiles.selected>0
    intensity.editable=examining and not compare.button_pressed
    compare.disabled=not examining
    reset.disabled=not examining
    percentage.text="%%%d" % roundi(intensity.value*100.)
    if not ready:
        note.text="Bu sahnede ayrı ışık katmanı kullanılamıyor. Kamera açılarını yine inceleyebilirsin."
        return
    if not examining:
        compare.set_pressed_no_signal(false)
        note.text=("Yüz, saç ve boyun ayrıldı; oda ve takılı ekipman bu kadraj dışında. Dengeli portre ışığı."
            if _clean_frame else "Odanın var olan ışığı gösteriliyor. Bir portre ışığı seçebilirsin.")
    elif compare.button_pressed:
        note.text=("Karşılaştırma: dengeli portre ışığı. Mimikler ve kamera korunuyor."
            if _clean_frame else "Karşılaştırma: sahnenin var olan ışığı. Mimikler ve kamera korunuyor.")
    else:
        note.text="Geçici portre ışığı seçili portreye uygulanır. Oda ve karakter dosyaları değişmez."
    rig.configure(profiles.selected,intensity.value,compare.button_pressed)
    refresh_mouth_comparison()

func request_surface(mode:int) -> void:
    if not is_instance_valid(rig) or not rig.set_surface(mode):
        surface.select(0)
        note.text="Bu aktörün doğrulanmış ten malzemesi bu görünümde açılamıyor."
        return
    if mode==2:
        note.text="Seçili yüzeyin ışık almayan ten rengi gösteriliyor. Form, mimik ve bağlar korunuyor."
    elif mode==1:
        note.text="Nötr yüzey altında hacim ve kontur karşılaştırılıyor. Asıl malzeme dosyada kalır."
    else:
        refresh()

func scan_ears() -> void:
    ears.clear()
    if is_instance_valid(actor):
        for candidate in actor.find_children("*","MeshInstance3D",true,false):
            var mesh:=candidate as MeshInstance3D
            var extra=mesh.get_meta("extras",{})
            if not extra is Dictionary or extra.get("aura_ear_sculpt")!="kulak-kikirdak-1" or extra.get("aura_portrait_part")!="ear":
                continue
            var side:String=extra.get("aura_face_side","")
            if side not in ["L","R"] or ears.has(side) or not mesh.get_aabb().has_volume():
                ears.clear()
                break
            ears[side]=mesh
    if ears.size()!=2:
        ears.clear()

func refresh_views() -> void:
    # IDs stay semantic when an optional view is absent; the six historical
    # frames and separate ear entries retain their original ordering.
    while views.item_count>BASE_VIEW_COUNT:
        views.remove_item(views.item_count-1)
    if views.item_count==BASE_VIEW_COUNT and ears.has("L") and ears.has("R"):
        for i in range(BASE_VIEW_COUNT,MOUTH_FRAME):
            views.add_item(VIEWS[i][0],i)
    if _mouth_parts.size()==3:
        views.add_item(VIEWS[MOUTH_FRAME][0],MOUTH_FRAME)
    if is_instance_valid(neck):
        for i in range(NECK_FRAME,CURVED_EYE_FRAME):
            views.add_item(VIEWS[i][0],i)
    if _curved_eye_views:
        for i in range(CURVED_EYE_FRAME,LID_FRAME):
            views.add_item(VIEWS[i][0],i)
    if lid_sections.size()==4:
        for i in range(LID_FRAME,VIEWS.size()):
            views.add_item(VIEWS[i][0],i)

func build_mouth_controls() -> void:
    var panel:=VBoxContainer.new()
    add_child(panel)
    panel.add_child(mouth_row)
    _label(mouth_row,"Ağız biçimi")
    mouth_picker.add_item("Geçerli biçim",0)
    mouth_picker.add_item("Nötr",1)
    for i in range(1,MOUTH_SHAPES.size()):
        mouth_picker.add_item(MOUTH_SHAPES[i],i+1)
    mouth_picker.tooltip_text="Yalnız bu karakterdeki gerçek kayıtlı ağız biçimini geçici göster."
    mouth_picker.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    mouth_picker.fit_to_longest_item=false
    mouth_picker.item_selected.connect(request_mouth_shape)
    mouth_row.add_child(mouth_picker)
    mouth_strength.min_value=0.
    mouth_strength.max_value=1.
    mouth_strength.step=.01
    mouth_strength.value=1.
    mouth_strength.tooltip_text="Geçerli biçimle seçilen ağız biçimini karıştır."
    mouth_strength.custom_minimum_size.x=54.
    mouth_strength.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    mouth_strength.value_changed.connect(func(_value):request_mouth_shape(mouth_picker.selected))
    mouth_row.add_child(mouth_strength)
    mouth_clear.text="Biçimi geri al"
    mouth_clear.pressed.connect(restore_mouth_pose)
    mouth_row.add_child(mouth_clear)
    mouth_compare.text="Yüz yüze karşılaştır"
    mouth_compare.tooltip_text="Nötr ağız ve seçili ağız biçimini aynı açı ve ışıkta yan yana göster."
    mouth_compare.toggle_mode=true
    mouth_compare.toggled.connect(toggle_mouth_comparison)
    mouth_row.add_child(mouth_compare)
    panel.add_child(_mouth_comparison_host)
    mouth_note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    panel.add_child(mouth_note)
    refresh_mouth_controls()

func build_smile_speech_controls() -> void:
    var holder:=VBoxContainer.new()
    add_child(holder)
    holder.add_child(smile_speech_row)
    _label(smile_speech_row,"Gülümseme ve konuşma")
    for i:int in SMILE_SPEECH_PRESETS.size():
        smile_speech_picker.add_item(SMILE_SPEECH_PRESETS[i][0],i)
    smile_speech_picker.accessibility_name="Gülümseme ve konuşma örneği"
    smile_speech_picker.tooltip_text="Gerçek gülümseme ile tek bir ağız biçimini aynı anda geçici incele."
    smile_speech_picker.fit_to_longest_item=false
    smile_speech_picker.size_flags_horizontal=Control.SIZE_EXPAND_FILL
    smile_speech_picker.item_selected.connect(request_smile_speech)
    smile_speech_row.add_child(smile_speech_picker)
    smile_speech_clear.text="Önceki ifadeye dön"
    smile_speech_clear.tooltip_text="Gülümsemeyi ve daha önce seçtiğin ağız biçimini aynen geri yükle."
    smile_speech_clear.pressed.connect(func():restore_smile_speech(true))
    smile_speech_row.add_child(smile_speech_clear)
    smile_speech_note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    holder.add_child(smile_speech_note)
    refresh_smile_speech_controls()

func attach_smile_slider(control:HSlider) -> void:
    if is_instance_valid(_smile_slider):
        restore_smile_speech(false)
    _smile_slider=control
    refresh_smile_speech_controls()

func can_preview_smile() -> bool:
    if not _mouth_framed or _mouth_busy or not is_instance_valid(_smile_slider) or not is_instance_valid(actor):
        return false
    if not is_instance_valid(face) or not actor.is_ancestor_of(face) or face.get_blend_shape_count()<1:
        return false
    if face.mesh.get_blend_shape_name(0)!="Gülümseme" or face.get_meta("extras",{}).get("aura_face_craft")!="ten-mimik-1":
        return false
    if _mouth_parts.size()!=3:return false
    for part:String in MOUTH_PARTS:
        var mesh:MeshInstance3D=_mouth_parts.get(part)
        if not is_instance_valid(mesh) or not actor.is_ancestor_of(mesh) or mesh.get_blend_shape_count()!=7:
            return false
        if mesh.get_meta("extras",{}).get("aura_smile_attachment")!=SMILE_ATTACHMENT:
            return false
    return true

func refresh_smile_speech_controls() -> void:
    var available:=can_preview_smile()
    smile_speech_row.visible=available
    smile_speech_note.visible=available
    smile_speech_picker.disabled=not available
    smile_speech_clear.disabled=_smile_mix.is_empty()
    smile_speech_note.text="Kayıt değişmez; gülümseme ve ses biçimi yalnız görünümde birlikte hareket eder."
    if not _smile_mix.is_empty():
        smile_speech_note.text="Geçici örnek: gülümseme %57, seçilen ağız biçimi %68. Göz ve diğer mimikler değişmez."

func mesh_weights(mesh:MeshInstance3D,count:int) -> PackedFloat32Array:
    var result:=PackedFloat32Array()
    for i in count:
        var value:=mesh.get_blend_shape_value(i)
        if not is_finite(value):return PackedFloat32Array()
        result.append(value)
    return result

func request_smile_speech(index:int) -> void:
    if not can_preview_smile() or index<0 or index>=smile_speech_picker.item_count:
        return
    var which:=smile_speech_picker.get_item_id(index)
    if which==0:
        restore_smile_speech(false)
        return
    if which<1 or which>=SMILE_SPEECH_PRESETS.size():return
    if _smile_mix.is_empty():
        var stored:Dictionary={}
        var base_face:=mesh_weights(face,1)
        if base_face.size()!=1 or not is_finite(_smile_slider.value):return
        for label:String in MOUTH_PARTS:
            var mesh:MeshInstance3D=_mouth_parts[label]
            var base:=mesh_weights(mesh,7)
            if base.size()!=7:return
            stored[label]=[weakref(mesh),base]
        _smile_mix={"actor":weakref(actor),"face":weakref(face),"head":base_face[0],
            "slider":_smile_slider.value,"editable":_smile_slider.editable,"mouth":stored}
        close_mouth_comparison()
        _smile_slider.editable=false
    var preset:Array=SMILE_SPEECH_PRESETS[which]
    _smile_slider.set_value_no_signal(preset[2])
    smile_preview_requested.emit(_smile_slider.value)
    for label:String in MOUTH_PARTS:
        var mesh:MeshInstance3D=_mouth_parts[label]
        for j in range(1,7):
            mesh.set_blend_shape_value(j,preset[3] if j==int(preset[1]) else 0.)
    smile_speech_picker.select(index)
    refresh_mouth_controls()

func restore_smile_speech(refocus:bool=false) -> void:
    if _smile_mix.is_empty():return
    var stored:=_smile_mix
    _smile_mix={}
    var same_actor:bool=is_instance_valid(actor) and stored["actor"].get_ref()==actor
    if is_instance_valid(_smile_slider):
        _smile_slider.editable=stored["editable"]
        if same_actor:
            _smile_slider.set_value_no_signal(stored["slider"])
            smile_preview_requested.emit(_smile_slider.value)
    if same_actor:
        var previous:=stored["face"].get_ref() as MeshInstance3D
        if is_instance_valid(previous) and actor.is_ancestor_of(previous):
            previous.set_blend_shape_value(0,stored["head"])
        for binding:Array in stored["mouth"].values():
            var mesh:=binding[0].get_ref() as MeshInstance3D
            if not is_instance_valid(mesh) or not actor.is_ancestor_of(mesh):continue
            for i in binding[1].size():mesh.set_blend_shape_value(i,binding[1][i])
    smile_speech_picker.select(0)
    refresh_mouth_controls()
    if refocus and smile_speech_picker.is_visible_in_tree() and not smile_speech_picker.disabled:
        smile_speech_picker.grab_focus()

func scan_mouth() -> void:
    _mouth_parts.clear()
    if not is_instance_valid(actor):return
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        var part:=str(info.get("aura_dialogue_part",""))
        if part not in MOUTH_PARTS:continue
        if (_mouth_parts.has(part) or info.get("aura_portrait_part")!=part
            or info.get("aura_lip_contour")!="biçimli-dudak-1" or mesh.skin==null
            or mesh.get_blend_shape_count()!=7 or not mesh.get_aabb().has_volume()):
            _mouth_parts.clear()
            return
        if part=="lip-seam" and info.get("aura_oral_interior")!="bicimli-agiz-ici-1":
            _mouth_parts.clear()
            return
        for i in MOUTH_SHAPES.size():
            if mesh.mesh.get_blend_shape_name(i)!=MOUTH_SHAPES[i]:
                _mouth_parts.clear()
                return
        _mouth_parts[part]=mesh
    if _mouth_parts.size()!=3:_mouth_parts.clear()

func refresh_mouth_controls() -> void:
    var avail:bool=_mouth_framed and _mouth_parts.size()==3
    mouth_row.visible=avail
    mouth_note.visible=avail
    var mixed:=not _smile_mix.is_empty()
    mouth_picker.disabled=not avail or _mouth_busy or mixed
    mouth_strength.editable=avail and not _mouth_busy and not mixed and not _mouth_saved.is_empty()
    mouth_clear.disabled=not avail or _mouth_busy or mixed or _mouth_saved.is_empty()
    mouth_compare.disabled=not avail or _mouth_busy or mixed or not _clean_frame
    refresh_smile_speech_controls()
    mouth_note.text=("Diyalog zaman çizelgesi ağız biçimini yönetiyor."
        if _mouth_busy else "Yalnız görünüm değişir. Geri al, önceki biçimi aynen döndürür.")

func set_mouth_busy(busy:bool) -> void:
    if busy:
        close_mouth_comparison()
        restore_mouth_pose()
    _mouth_busy=busy
    refresh_mouth_controls()

func restore_mouth_pose() -> void:
    restore_smile_speech(false)
    for binding:Array in _mouth_saved.values():
        var mesh:MeshInstance3D=binding[0].get_ref()
        if not is_instance_valid(mesh):continue
        for i in range(1,MOUTH_SHAPES.size()):
            mesh.set_blend_shape_value(i,binding[1][i-1])
    _mouth_saved.clear()
    if mouth_picker.item_count>0:mouth_picker.select(0)
    mouth_strength.set_value_no_signal(1.)
    refresh_mouth_controls()
    refresh_mouth_comparison()

func request_mouth_shape(index:int) -> void:
    if _mouth_busy or not _smile_mix.is_empty() or not _mouth_framed or _mouth_parts.size()!=3 or index<0 or index>=mouth_picker.item_count:
        return
    var which:int=mouth_picker.get_item_id(index)
    if which==0:
        restore_mouth_pose()
        return
    if not is_finite(mouth_strength.value):return
    var mix:=clampf(mouth_strength.value,0.,1.)
    if _mouth_saved.is_empty():
        # Snapshot all channels influenced by this slider, not the smile or
        # any eye/gaze. Capture a complete trio before making the first write.
        var captured:Dictionary={}
        for part:String in MOUTH_PARTS:
            var mesh:MeshInstance3D=_mouth_parts.get(part)
            if not is_instance_valid(mesh):return
            var values:PackedFloat32Array=[]
            for i in range(1,MOUTH_SHAPES.size()):
                var source:float=mesh.get_blend_shape_value(i)
                if not is_finite(source):return
                values.append(source)
            captured[part]=[weakref(mesh),values]
        _mouth_saved=captured
    for binding:Array in _mouth_saved.values():
        var mesh:MeshInstance3D=binding[0].get_ref()
        if not is_instance_valid(mesh):
            restore_mouth_pose()
            return
        for i in range(1,MOUTH_SHAPES.size()):
            mesh.set_blend_shape_value(i,lerpf(binding[1][i-1],1. if i==which-1 else 0.,mix))
    refresh_mouth_controls()
    refresh_mouth_comparison()

func close_mouth_comparison() -> void:
    mouth_compare.set_pressed_no_signal(false)
    if is_instance_valid(_mouth_comparison):
        _mouth_comparison.retire()
    _mouth_comparison=null

func refresh_mouth_comparison() -> void:
    if is_instance_valid(_mouth_comparison) and not _mouth_comparison.sync():
        close_mouth_comparison()

func toggle_mouth_comparison(enabled:bool) -> void:
    if not enabled:
        close_mouth_comparison()
        return
    if not _mouth_framed or _mouth_busy or not _smile_mix.is_empty() or not _clean_frame or _mouth_parts.size()!=3:
        close_mouth_comparison()
        return
    var camera:=get_viewport().get_camera_3d()
    if not is_instance_valid(camera) or not is_instance_valid(actor):
        close_mouth_comparison()
        return
    _mouth_comparison=MouthComparison.new()
    _mouth_comparison_host.add_child(_mouth_comparison)
    if not _mouth_comparison.mount(actor,camera,_mouth_parts):
        close_mouth_comparison()
        mouth_note.text="Bu portrede eş kadraj karşılaştırması açılamadı. Geçerli biçim değişmedi."

func mouth_bounds(candidate:Node3D) -> AABB:
    if candidate!=actor or _mouth_parts.size()!=3:return AABB()
    var envelope:=AABB()
    for part:String in MOUTH_PARTS:
        var mesh:MeshInstance3D=_mouth_parts.get(part)
        if not is_instance_valid(mesh) or not candidate.is_ancestor_of(mesh):
            return AABB()
        var area:=mesh.global_transform*mesh.get_aabb()
        if not area.has_volume() or not area.size.is_finite() or not area.get_center().is_finite():
            return AABB()
        envelope=envelope.merge(area) if envelope.has_volume() else area
    return envelope

func scan_neck() -> void:
    neck=null
    if not is_instance_valid(actor):return
    for part in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=part as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_neck_relief")!=NECK_RELIEF:continue
        if neck!=null or info.get("aura_portrait_part")!="neck" or not mesh.skin or not mesh.mesh:
            neck=null
            return
        neck=mesh


func neck_bounds(candidate:Node3D) -> AABB:
    if candidate!=actor or not is_instance_valid(neck) or not candidate.is_ancestor_of(neck):
        return AABB()
    # Slice out the unchanged collar/contact rings; frame the actual front
    # sculpted neck, not the whole torso or the back of the cylinder.
    var area:=neck.get_aabb()
    if not area.has_volume() or not area.size.is_finite() or not area.get_center().is_finite():
        return AABB()
    if area.size.y<.09 or area.size.y>.32:
        return AABB()
    var feature:=AABB(area.position+area.size*Vector3(.28,.29,.54),area.size*Vector3(.44,.55,.47))
    return neck.global_transform*feature


func lid_pose_bounds(mesh:MeshInstance3D) -> AABB:
    # The current eye controls blend at most one aperture target with a
    # complementary blink coefficient. Their convex hull contains all allowed
    # live poses, so no frame-by-frame mesh scanning or camera jumps are needed.
    if not mesh.mesh is ArrayMesh or mesh.mesh.get_surface_count()!=1:
        return AABB()
    var arrays:=mesh.mesh.surface_get_arrays(0)
    var base:PackedVector3Array=arrays[Mesh.ARRAY_VERTEX]
    var targets:=mesh.mesh.surface_get_blend_shape_arrays(0)
    if base.size()<500 or base.size()>850 or targets.size()!=3:
        return AABB()
    var joined:=AABB(base[0],Vector3.ZERO)
    for vertex:Vector3 in base:
        if not vertex.is_finite():return AABB()
        joined=joined.expand(vertex)
    var relative:bool=(mesh.mesh as ArrayMesh).blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
    for target:Array in targets:
        var vertices:PackedVector3Array=target[Mesh.ARRAY_VERTEX]
        if vertices.size()!=base.size():return AABB()
        for i in vertices.size():
            var point:Vector3=base[i]+vertices[i] if relative else vertices[i]
            if not point.is_finite() or point.distance_to(base[i])>.032:return AABB()
            joined=joined.expand(point)
    return joined if joined.has_volume() and joined.size.length()<.23 else AABB()

func scan_lid_attachment() -> void:
    lid_sections.clear()
    lid_pose_envelopes.clear()
    if not is_instance_valid(actor) or not is_instance_valid(face):
        return
    if face.get_meta("extras",{}).get("aura_face_craft")!="ten-mimik-1":
        return
    for part in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=part as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get("aura_lid_attachment")!=LID_STAMP:continue
        var side:=str(info.get("aura_face_side",""))
        var section:=str(info.get("aura_lid_role",""))
        var key:=side+"-"+section
        if (side not in ["L","R"] or section not in ["upper","lower"] or lid_sections.has(key)
            or info.get("aura_portrait_part")!="lid" or mesh.skin==null or mesh.get_blend_shape_count()!=3):
            lid_sections.clear()
            lid_pose_envelopes.clear()
            return
        var posed:=lid_pose_bounds(mesh)
        if not posed.has_volume():
            lid_sections.clear()
            lid_pose_envelopes.clear()
            return
        lid_sections[key]=mesh
        lid_pose_envelopes[key]=posed
    if lid_sections.size()!=4:
        lid_sections.clear()
        lid_pose_envelopes.clear()

func lid_bounds(candidate:Node3D,framing:String) -> AABB:
    if candidate!=actor or not is_instance_valid(actor) or lid_sections.size()!=4:
        return AABB()
    if framing not in ["kapak-sol","kapak-sag"]:return AABB()
    var side:="L" if framing=="kapak-sol" else "R"
    var envelope:=AABB()
    for part:String in ["upper","lower"]:
        var mesh:MeshInstance3D=lid_sections.get(side+"-"+part)
        if not is_instance_valid(mesh) or not actor.is_ancestor_of(mesh):
            return AABB()
        var posed:AABB=lid_pose_envelopes.get(side+"-"+part,AABB())
        var area:=mesh.global_transform*posed
        if not area.has_volume() or not area.get_center().is_finite() or not area.size.is_finite():
            return AABB()
        envelope=envelope.merge(area) if envelope.has_volume() else area
    return envelope

func lid_surface_at(framing:String,index:int) -> MeshInstance3D:
    if framing not in ["kapak-sol","kapak-sag"] or index not in [0,1] or lid_sections.size()!=4:
        return null
    var side:="L" if framing=="kapak-sol" else "R"
    var part:="upper" if index==0 else "lower"
    var item:=lid_sections.get(side+"-"+part) as MeshInstance3D
    if not is_instance_valid(actor) or not is_instance_valid(item) or not actor.is_ancestor_of(item):
        return null
    return item

func lid_surface_title(framing:String,index:int) -> String:
    return "%s %s göz kapağı" % ["Sol" if framing=="kapak-sol" else "Sağ","üst" if index==0 else "alt"]

func request_lid_surface(index:int) -> void:
    if not visible or not lid_surface_picker.is_visible_in_tree() or not is_instance_valid(rig):
        return
    var candidate:=lid_surface_at(_lid_frame,index)
    if not is_instance_valid(candidate) or not rig.focus_mesh(candidate,true):
        return
    lid_surface_picker.select(index)
    surface_target=candidate
    surface_label.text=lid_surface_title(_lid_frame,index)
    surface.select(rig.state()["yüzey"])
    refresh()

func framing_mesh(framing:String) -> MeshInstance3D:
    if framing=="kulak-sol":
        return ears.get("L")
    if framing=="kulak-sag":
        return ears.get("R")
    if framing=="agiz":
        return _mouth_parts.get("lip-seam")
    if framing=="boyun":
        return neck
    if framing=="kapak-sol":return lid_sections.get("L-upper")
    if framing=="kapak-sag":return lid_sections.get("R-upper")
    return face if framing in ["yuz","goz"] else null

func request_frame(index: int) -> void:
    if not visible or not is_instance_valid(actor) or index<0 or index>=views.item_count:
        return
    var view_id:=views.get_item_id(index)
    if view_id<0 or view_id>=VIEWS.size():return
    var shot:Array=VIEWS[view_id]
    var lid:bool=shot[3] in ["kapak-sol","kapak-sag"]
    var target:=framing_mesh(shot[3])
    if lid:
        if _lid_frame.is_empty():lid_surface_picker.select(0)
        target=lid_surface_at(shot[3],lid_surface_picker.selected)
    if not is_instance_valid(target):
        return
    _lid_frame=shot[3] if lid else ""
    lid_surface_picker.visible=lid
    var mouth:bool=shot[3]=="agiz"
    if not mouth:
        close_mouth_comparison()
        restore_mouth_pose()
    _mouth_framed=mouth
    refresh_mouth_controls()
    var close_profile:bool=shot[3] in ["kulak-sol","kulak-sag","agiz","boyun","kapak-sol","kapak-sag"]
    surface_target=target
    surface_label.text=({"kulak-sol":"Sol kulak yüzeyi","kulak-sag":"Sağ kulak yüzeyi",
        "agiz":"Ağız içi yüzeyi","boyun":"Boyun yüzeyi",
        }).get(shot[3],"Yüz yüzeyi")
    if lid:surface_label.text=lid_surface_title(_lid_frame,lid_surface_picker.selected)
    if is_instance_valid(rig):
        if not rig.focus_mesh(target,close_profile):
            return
        surface.select(rig.state()["yüzey"])
        refresh()
    frame_requested.emit(shot[1],shot[2],shot[3])
    refresh_mouth_comparison()


class MouthComparison extends HBoxContainer:
    # Live artist review only. Two bounded, isolated, offscreen renders
    # sharing read-only materials and the real skeleton/mesh geometry.
    const CROP:=Vector2i(320,200)
    const MAX_NODES:=190
    const MAX_BONES:=132
    const MAX_MESHES:=108
    const PORTRAIT_LAYER:=1 << 19
    var source_actor:WeakRef
    var source_camera:WeakRef
    var source_skeleton:WeakRef
    var source_key:WeakRef
    var source_meshes:Dictionary={}
    var mouth_paths:Dictionary={}
    var source_lamps:Dictionary={}
    var panes:Array[Dictionary]=[]
    var last_camera:=Transform3D.IDENTITY
    var last_actor:=Transform3D.IDENTITY
    var last_fov:=0.
    var last_projection:=-1
    var last_shapes:PackedFloat32Array=[]
    var last_bones:PackedFloat32Array=[]
    var watch_elapsed:=0.
    var gone:=false

    func walk_local(root_node:Node)->Array[Node]:
        var visits:Array[Node]=[root_node]
        var cursor:=0
        while cursor<visits.size():
            visits.append_array(visits[cursor].get_children())
            cursor+=1
            if visits.size()>MAX_NODES:return []
        return visits

    func mount(actor_in:Node3D,camera_in:Camera3D,parts:Dictionary)->bool:
        if (actor_in==null or camera_in==null or parts.size()!=3
            or camera_in.cull_mask!=PORTRAIT_LAYER or camera_in.environment==null):
            return false
        var members:=walk_local(actor_in)
        if members.is_empty():return false
        var skeletons:Array[Skeleton3D]=[]
        for node:Node in members:
            if node is Skeleton3D:skeletons.append(node)
            if node is MeshInstance3D:
                var mesh:=node as MeshInstance3D
                if (mesh.layers & PORTRAIT_LAYER)!=0:
                    if mesh.mesh==null or mesh.get_blend_shape_count()>16:return false
                    source_meshes[actor_in.get_path_to(mesh)]=weakref(mesh)
            if node is OmniLight3D:
                var lamp:=node as OmniLight3D
                if lamp.light_cull_mask==PORTRAIT_LAYER:
                    source_lamps[actor_in.get_path_to(lamp)]=weakref(lamp)
        if (skeletons.size()!=1 or skeletons[0].get_bone_count()<10 or skeletons[0].get_bone_count()>MAX_BONES
            or source_meshes.size()<10 or source_meshes.size()>MAX_MESHES or source_lamps.size()>3):
            return false
        for label:String in parts:
            var mesh:MeshInstance3D=parts[label]
            var path:=actor_in.get_path_to(mesh)
            if not source_meshes.has(path) or mesh.get_blend_shape_count()!=7 or mesh.skin==null:
                return false
            mouth_paths[path]=true
        for node:Node in camera_in.get_parent().get_children():
            if node is DirectionalLight3D:
                source_key=weakref(node)
                break
        if source_key==null:return false
        source_actor=weakref(actor_in)
        source_camera=weakref(camera_in)
        source_skeleton=weakref(skeletons[0])
        for title:String in ["A · Nötr ağız","B · Geçerli ağız"]:
            var pane:=build_pane(title,actor_in,camera_in.environment,actor_in.get_path_to(skeletons[0]))
            if pane.is_empty():return false
            panes.append(pane)
        return sync()

    func build_pane(title:String,actor_in:Node3D,lighting:Environment,bone_path:NodePath)->Dictionary:
        var column:=VBoxContainer.new()
        column.size_flags_horizontal=Control.SIZE_EXPAND_FILL
        add_child(column)
        var label:=Label.new()
        label.text=title
        label.horizontal_alignment=HORIZONTAL_ALIGNMENT_CENTER
        column.add_child(label)
        var target:=SubViewport.new()
        target.name=title
        target.own_world_3d=true
        target.size=CROP
        target.render_target_update_mode=SubViewport.UPDATE_DISABLED
        target.physics_object_picking=false
        target.gui_disable_input=true
        column.add_child(target)
        var display:=TextureRect.new()
        display.expand_mode=TextureRect.EXPAND_IGNORE_SIZE
        display.stretch_mode=TextureRect.STRETCH_KEEP_ASPECT_CENTERED
        display.custom_minimum_size=Vector2(94.,92.)
        display.mouse_filter=Control.MOUSE_FILTER_IGNORE
        display.texture=target.get_texture()
        column.add_child(display)
        # No script, signal, group, instance callbacks or transaction paths.
        # The duplicated actor is inert from before _enter_tree onward.
        var copied:=actor_in.duplicate(0) as Node3D
        if copied==null:return {}
        copied.process_mode=Node.PROCESS_MODE_DISABLED
        var duplicate_nodes:=walk_local(copied)
        if duplicate_nodes.is_empty() or duplicate_nodes.any(func(node):return node.get_script()!=null):
            copied.free()
            return {}
        target.add_child(copied)
        var rig:=copied.get_node_or_null(bone_path) as Skeleton3D
        if rig==null:return {}
        var orbit:=Camera3D.new()
        orbit.environment=lighting.duplicate() as Environment
        orbit.cull_mask=PORTRAIT_LAYER
        target.add_child(orbit)
        orbit.current=true
        var light:=DirectionalLight3D.new()
        light.layers=PORTRAIT_LAYER
        light.light_cull_mask=PORTRAIT_LAYER
        light.shadow_enabled=false
        target.add_child(light)
        var geometry:Dictionary={}
        for path:NodePath in source_meshes:
            var other:=copied.get_node_or_null(path) as MeshInstance3D
            var source:MeshInstance3D=source_meshes[path].get_ref()
            if other==null or source==null or other.mesh!=source.mesh or other.skin!=source.skin:
                return {}
            geometry[path]=other
        var lamps:Dictionary={}
        for path:NodePath in source_lamps:
            var lamp:=copied.get_node_or_null(path) as OmniLight3D
            if lamp==null:return {}
            lamps[path]=lamp
        return {"viewport":target,"root":copied,"camera":orbit,"key":light,"rig":rig,
            "geometry":geometry,"lamps":lamps}

    func sync() -> bool:
        if gone or panes.size()!=2:return false
        var actor_in:Node3D=source_actor.get_ref()
        var camera_in:Camera3D=source_camera.get_ref()
        var original_rig:Skeleton3D=source_skeleton.get_ref()
        var key:DirectionalLight3D=source_key.get_ref()
        if (actor_in==null or camera_in==null or original_rig==null or key==null
            or camera_in.cull_mask!=PORTRAIT_LAYER):
            return false
        for i in panes.size():
            var pane:Dictionary=panes[i]
            var copied:Node3D=pane["root"]
            copied.global_transform=actor_in.global_transform
            var orbit:Camera3D=pane["camera"]
            orbit.projection=camera_in.projection
            orbit.keep_aspect=camera_in.keep_aspect
            orbit.fov=camera_in.fov
            orbit.size=camera_in.size
            orbit.near=camera_in.near
            orbit.far=camera_in.far
            orbit.global_transform=camera_in.global_transform
            var light:DirectionalLight3D=pane["key"]
            light.global_transform=key.global_transform
            light.light_color=key.light_color
            light.light_energy=key.light_energy
            light.visible=key.visible
            var rig:Skeleton3D=pane["rig"]
            for bone in original_rig.get_bone_count():
                rig.set_bone_pose_position(bone,original_rig.get_bone_pose_position(bone))
                rig.set_bone_pose_rotation(bone,original_rig.get_bone_pose_rotation(bone))
                rig.set_bone_pose_scale(bone,original_rig.get_bone_pose_scale(bone))
            for path:NodePath in source_meshes:
                var src:MeshInstance3D=source_meshes[path].get_ref()
                if src==null:return false
                var dst:MeshInstance3D=pane["geometry"][path]
                dst.material_override=src.material_override
                dst.visible=src.visible
                for index in src.get_blend_shape_count():
                    var weight:float=src.get_blend_shape_value(index)
                    if not is_finite(weight):return false
                    # A is neutral only for the six mouth shapes. Keep
                    # all unrelated face, lid, gaze and smile fields intact.
                    dst.set_blend_shape_value(index,0. if i==0 and index>0 and mouth_paths.has(path) else weight)
            for path:NodePath in source_lamps:
                var src:OmniLight3D=source_lamps[path].get_ref()
                if src==null:return false
                var dst:OmniLight3D=pane["lamps"][path]
                dst.visible=src.visible
                dst.position=src.position
                dst.light_color=src.light_color
                dst.light_energy=src.light_energy
                dst.omni_range=src.omni_range
            pane["viewport"].render_target_update_mode=SubViewport.UPDATE_ONCE
        last_camera=camera_in.global_transform
        last_actor=actor_in.global_transform
        last_fov=camera_in.fov
        last_projection=camera_in.projection
        last_shapes=observe_shape_channels()
        last_bones=observe_bone_poses(original_rig)
        return true

    func observe_shape_channels()->PackedFloat32Array:
        var values:PackedFloat32Array=[]
        for path:NodePath in source_meshes:
            var mesh:MeshInstance3D=source_meshes[path].get_ref()
            if mesh==null:continue
            for index in mesh.get_blend_shape_count():
                values.append(mesh.get_blend_shape_value(index))
        return values

    func observe_bone_poses(rig:Skeleton3D)->PackedFloat32Array:
        var values:PackedFloat32Array=[]
        for i in rig.get_bone_count():
            var p:=rig.get_bone_pose_position(i)
            var q:=rig.get_bone_pose_rotation(i)
            var scale:=rig.get_bone_pose_scale(i)
            values.append_array(PackedFloat32Array([p.x,p.y,p.z,q.x,q.y,q.z,q.w,scale.x,scale.y,scale.z]))
        return values

    func _process(delta:float)->void:
        if gone or panes.size()!=2:return
        var camera_in:Camera3D=source_camera.get_ref()
        var actor_in:Node3D=source_actor.get_ref()
        if camera_in==null or actor_in==null:return
        if (camera_in.global_transform!=last_camera or actor_in.global_transform!=last_actor
            or camera_in.fov!=last_fov or camera_in.projection!=last_projection):
            sync()
            return
        # The pane itself is on demand. Poll only while open, and render
        # neither viewport if independent face controls have not changed.
        watch_elapsed+=delta
        if watch_elapsed<.125:return
        watch_elapsed=0.
        var rig:Skeleton3D=source_skeleton.get_ref()
        if not is_instance_valid(rig):return
        if observe_shape_channels()!=last_shapes or observe_bone_poses(rig)!=last_bones:sync()

    func retire() -> void:
        gone=true
        set_process(false)
        for pane:Dictionary in panes:
            pane["viewport"].render_target_update_mode=SubViewport.UPDATE_DISABLED
        if get_parent()!=null:get_parent().remove_child(self)
        queue_free()
