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
]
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

func _ready() -> void:
    visible=false
    var heading := Label.new()
    heading.text="Portre çekim ve ışık incelemesi"
    add_child(heading)
    var framing := HFlowContainer.new()
    add_child(framing)
    _label(framing,"Kamera açısı")
    for index in BASE_VIEW_COUNT:
        views.add_item(VIEWS[index][0])
    views.tooltip_text="Yalnız seçili portreyi onaylı yüzeylerinden incele."
    views.fit_to_longest_item=false
    views.item_selected.connect(request_frame)
    views.custom_minimum_size.x=125.
    framing.add_child(views)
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
    visible=true
    rig=LightStudy.new()
    if not rig.bind(actor,face):
        rig.free()
        rig=null
    refresh()

func close_study() -> void:
    set_clean_frame(false)
    if is_instance_valid(rig):
        rig.detach()
    rig=null
    actor=null
    face=null
    surface_target=null
    ears.clear()
    update_ear_options()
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
    update_ear_options()

func update_ear_options() -> void:
    # Preserve the exact historic six-view list on archived or nonselected
    # actors. Nothing looks like a broken or permission-requesting option.
    while views.item_count>BASE_VIEW_COUNT:
        views.remove_item(views.item_count-1)
    if views.item_count==BASE_VIEW_COUNT and ears.has("L") and ears.has("R"):
        for i in range(BASE_VIEW_COUNT,VIEWS.size()):
            views.add_item(VIEWS[i][0])

func framing_mesh(framing:String) -> MeshInstance3D:
    if framing=="kulak-sol":
        return ears.get("L")
    if framing=="kulak-sag":
        return ears.get("R")
    return face if framing in ["yuz","goz"] else null

func request_frame(index: int) -> void:
    if not visible or not is_instance_valid(actor) or index<0 or index>=views.item_count:
        return
    var shot:Array=VIEWS[index]
    var target:=framing_mesh(shot[3])
    if not is_instance_valid(target):
        return
    var close_profile:bool=shot[3] in ["kulak-sol","kulak-sag"]
    surface_target=target
    surface_label.text="Sol kulak yüzeyi" if shot[3]=="kulak-sol" else ("Sağ kulak yüzeyi" if close_profile else "Yüz yüzeyi")
    if is_instance_valid(rig):
        if not rig.focus_mesh(target,close_profile):
            return
        surface.select(rig.state()["yüzey"])
        refresh()
    frame_requested.emit(shot[1],shot[2],shot[3])
