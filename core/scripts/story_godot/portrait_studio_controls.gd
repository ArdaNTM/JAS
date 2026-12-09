extends VBoxContainer
## Selected-actor camera and lighting controls, independent of stored geometry.
signal frame_requested(heading: float, incline: float, framing: String)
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
]
const MOUTH_FRAME:=8
const MOUTH_PARTS:=["lip-upper","lip-lower","lip-seam"]
const MOUTH_SHAPES:=["Gülümseme","A · Açık","E · Geniş","İ · Dar","O · Yuvarlak","U · Büzük","M · Dudak kapanışı"]
var rig: Variant = null
var actor: Node3D
var face: MeshInstance3D
var surface_target: MeshInstance3D
var ears: Dictionary={}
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
var mouth_note:=Label.new()
var _mouth_parts:Dictionary={}
var _mouth_saved:Dictionary={}
var _mouth_busy:=false
var _mouth_framed:=false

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

func open_study(selected: Node3D, portrait: MeshInstance3D) -> void:
    close_study()
    if not is_instance_valid(selected) or not is_instance_valid(portrait):
        return
    actor=selected
    face=portrait
    surface_target=face
    scan_ears()
    scan_mouth()
    refresh_views()
    visible=true
    rig=LightStudy.new()
    if not rig.bind(actor,face):
        rig.free()
        rig=null
    refresh()

func close_study() -> void:
    restore_mouth_pose()
    set_clean_frame(false)
    if is_instance_valid(rig):
        rig.detach()
    rig=null
    actor=null
    face=null
    surface_target=null
    ears.clear()
    _mouth_parts.clear()
    _mouth_framed=false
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
    mouth_note.autowrap_mode=TextServer.AUTOWRAP_WORD_SMART
    panel.add_child(mouth_note)
    refresh_mouth_controls()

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
    mouth_picker.disabled=not avail or _mouth_busy
    mouth_strength.editable=avail and not _mouth_busy and not _mouth_saved.is_empty()
    mouth_clear.disabled=not avail or _mouth_busy or _mouth_saved.is_empty()
    mouth_note.text=("Diyalog zaman çizelgesi ağız biçimini yönetiyor."
        if _mouth_busy else "Yalnız görünüm değişir. Geri al, önceki biçimi aynen döndürür.")

func set_mouth_busy(busy:bool) -> void:
    if busy:restore_mouth_pose()
    _mouth_busy=busy
    refresh_mouth_controls()

func restore_mouth_pose() -> void:
    for binding:Array in _mouth_saved.values():
        var mesh:MeshInstance3D=binding[0].get_ref()
        if not is_instance_valid(mesh):continue
        for i in range(1,MOUTH_SHAPES.size()):
            mesh.set_blend_shape_value(i,binding[1][i-1])
    _mouth_saved.clear()
    if mouth_picker.item_count>0:mouth_picker.select(0)
    mouth_strength.set_value_no_signal(1.)
    refresh_mouth_controls()

func request_mouth_shape(index:int) -> void:
    if _mouth_busy or not _mouth_framed or _mouth_parts.size()!=3 or index<0 or index>=mouth_picker.item_count:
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

func framing_mesh(framing:String) -> MeshInstance3D:
    if framing=="kulak-sol":
        return ears.get("L")
    if framing=="kulak-sag":
        return ears.get("R")
    if framing=="agiz":
        return _mouth_parts.get("lip-seam")
    return face if framing in ["yuz","goz"] else null

func request_frame(index: int) -> void:
    if not visible or not is_instance_valid(actor) or index<0 or index>=views.item_count:
        return
    var view_id:=views.get_item_id(index)
    if view_id<0 or view_id>=VIEWS.size():return
    var shot:Array=VIEWS[view_id]
    var target:=framing_mesh(shot[3])
    if not is_instance_valid(target):
        return
    var mouth:bool=shot[3]=="agiz"
    if not mouth:restore_mouth_pose()
    _mouth_framed=mouth
    refresh_mouth_controls()
    var close_profile:bool=shot[3] in ["kulak-sol","kulak-sag","agiz"]
    surface_target=target
    surface_label.text=({"kulak-sol":"Sol kulak yüzeyi","kulak-sag":"Sağ kulak yüzeyi",
        "agiz":"Ağız içi yüzeyi"}).get(shot[3],"Yüz yüzeyi")
    if is_instance_valid(rig):
        if not rig.focus_mesh(target,close_profile):
            return
        surface.select(rig.state()["yüzey"])
        refresh()
    frame_requested.emit(shot[1],shot[2],shot[3])
