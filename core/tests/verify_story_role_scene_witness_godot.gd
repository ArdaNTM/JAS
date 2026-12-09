extends SceneTree
# Acceptance only. Native witness CLI intentionally never starts Godot.
# Caller supplies known original test studios whose receipts were already verified.

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA sahne tanığı: ",reason)
    quit(3)

func descendants(initial: Node) -> Array[Node]:
    var out: Array[Node] = [initial]
    var cursor := 0
    while cursor < out.size():
        out.append_array(out[cursor].get_children())
        cursor += 1
    return out

func verify() -> void:
    var args:=OS.get_cmdline_user_args()
    if args.size()!=2 or args[1] not in ["onceki","sonraki"]:
        fail("Tanık ve taraf açıkça seçilmeli.");return
    var raw:Variant=JSON.parse_string(FileAccess.get_file_as_string(args[0]))
    var project:Variant=JSON.parse_string(FileAccess.get_file_as_string("res://aura-story.json"))
    if not raw is Dictionary or not project is Dictionary:
        fail("Yerel Godot karşılaştırma girdisi eksik.");return
    var original_receipt:=FileAccess.get_sha256("res://aura-proje-dosyalari.json")
    if original_receipt!=raw[args[1]]["teslim_sha256"]:
        fail("Tanık bu teslimi açmadı.");return
    var scene:=load("res://review.tscn") as PackedScene
    if not scene:
        fail("Üretimle gelen inceleme sahnesi eksik.");return
    var app:=scene.instantiate()
    root.add_child(app)
    await process_frame
    var picker:=app.get("project_cast_picker") as OptionButton
    if not picker or picker.item_count!=project["characters"].size()+1:
        fail("Gerçek proje kadrosu seçicisi eksik.");return
    for actor in raw["karakterler"]:
        if not select_in_review(app,picker,actor["kimlik"],actor[args[1]]):
            fail("Seçilen oyuncu kesin yerleşimde açılamadı: "+actor["kimlik"]);return
        print("AURA_ROLE_WITNESS_NATIVE_ACTOR: ",actor["kimlik"],"@",actor[args[1]]["sahne"])
    print("AURA_ROLE_WITNESS_NATIVE_OK: ",args[1]," · ",raw["karakterler"].size()," onaylı oyuncu.")
    app.free()
    quit()

func select_in_review(app: Node, picker: OptionButton,id: String,trail: Dictionary) -> bool:
    var index:=-1
    for i in range(1,picker.item_count):
        if picker.get_item_metadata(i)==id:
            index=i
            break
    if index<1 or picker.get_item_text(index)!=trail["ad"]:return false
    picker.select(index)
    picker.item_selected.emit(index)
    var room:=app.get("active_room") as Node3D
    var cast:Dictionary=app.get("cast_nodes")
    if not room or app.get("focused_character")!=id or cast.size()!=trail["kadro"].size() or not cast.has(id):return false
    if room.scene_file_path!="res://mekanlar/"+trail["sahne"]+".tscn":return false
    if not trail["kadro"].all(func(key):return cast.has(key)):return false
    var resident:=cast[id] as Node3D
    if not resident or resident.get_meta("aura_spawned_character","")!=id:return false
    if resident.scene_file_path!="res://karakterler/"+id+".tscn":return false
    var bones:=0
    var players:=0
    for node in descendants(resident):
        if node is Skeleton3D:bones=node.get_bone_count()
        if node is AnimationPlayer:
            players+=1
            if not trail["klipler"].all(func(clip):return node.has_animation(clip)):return false
    if bones!=trail["kemik_sayisi"] or players!=1:return false
    var floor_name:String={"entry":"Peron döşemesi","workshop":"Atölye döşemesi","roof":"Çatı döşemesi"}[trail["duzen"]]
    var floor_found:=false
    for node in descendants(room):
        if node is MeshInstance3D and node.name==floor_name and node.mesh!=null:floor_found=true
    if not floor_found:return false
    app.call("play_clip","Adım")
    var active:Array=app.get("active_players")
    return active.size()==1 and resident.is_ancestor_of(active[0])
