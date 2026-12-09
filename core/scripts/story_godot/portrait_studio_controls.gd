extends VBoxContainer
## Selected-actor camera and lighting controls, independent of stored geometry.
signal frame_requested(heading: float, incline: float, framing: String)
const LightStudy = preload("res://portrait_light_study.gd")
const VIEWS := [
    ["Önden",0.,7.,"yuz"],
    ["Sol üç çeyrek",-36.,6.,"yuz"],
    ["Sağ üç çeyrek",36.,6.,"yuz"],
    ["Sol profil",-76.,5.,"yuz"],
    ["Sağ profil",76.,5.,"yuz"],
    ["Göz hizası",0.,0.,"goz"],
]
var rig: Variant = null
var actor: Node3D
var face: MeshInstance3D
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
    for mode in VIEWS:
        views.add_item(mode[0])
    views.tooltip_text="Yalnız seçili yüzü farklı açılardan incele."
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
    _label(inspecting,"Yüz yüzeyi")
    for mode in ["Onaylı malzeme","Nötr form","Işıksız ten rengi"]:
        surface.add_item(mode)
    surface.fit_to_longest_item=false
    surface.custom_minimum_size.x=125.
    surface.tooltip_text="Yalnız seçili yüzün malzeme ve formunu karşılaştır."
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
    visible=true
    rig=LightStudy.new()
    if not rig.bind(actor,face):
        rig.free()
        rig=null
    refresh()

func close_study() -> void:
    if is_instance_valid(rig):
        rig.detach()
    rig=null
    actor=null
    face=null
    visible=false
    views.select(0)
    surface.select(0)
    reset_lighting()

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
        note.text="Odanın var olan ışığı gösteriliyor. Bir portre ışığı seçebilirsin."
    elif compare.button_pressed:
        note.text="Karşılaştırma: sahnenin var olan ışığı. Mimikler ve kamera korunuyor."
    else:
        note.text="Geçici portre ışığı yalnız bu yüzü aydınlatır. Oda ve karakter dosyaları değişmez."
    rig.configure(profiles.selected,intensity.value,compare.button_pressed)

func request_surface(mode:int) -> void:
    if not is_instance_valid(rig) or not rig.set_surface(mode):
        surface.select(0)
        note.text="Bu aktörün doğrulanmış ten malzemesi bu görünümde açılamıyor."
        return
    if mode==2:
        note.text="Işıksız ten rengi gösteriliyor. Form, mimik ve bağlar korunuyor."
    elif mode==1:
        note.text="Nötr yüzey altında hacim ve kontur karşılaştırılıyor. Asıl malzeme dosyada kalır."
    else:
        refresh()

func request_frame(index: int) -> void:
    if not visible or not is_instance_valid(actor) or index<0 or index>=VIEWS.size():
        return
    var shot:Array=VIEWS[index]
    frame_requested.emit(shot[1],shot[2],shot[3])
