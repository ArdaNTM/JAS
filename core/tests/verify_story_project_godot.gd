extends SceneTree

var failure := ""

func finish(code: int) -> void:
    if code != 0:
        printerr("AURA birleşik proje: ",failure)
    quit(code)

func _initialize() -> void:
    verify.call_deferred()

func verify() -> void:
    var doc: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://aura-story.json"))
    var receipt: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://aura-proje-aktarim-kaynagi.json"))
    if not doc is Dictionary or not receipt is Dictionary or not receipt.get("sahneler_ayri",false):
        failure="Ayrı sahne dayanakları eksik."; finish(2); return
    if DirAccess.dir_exists_absolute("res://incoming") or FileAccess.file_exists("res://build_scenes.gd"):
        failure="Teslim edilen proje üretim dosyasına bağlı."; finish(2); return
    var packed := ResourceLoader.load("res://review.tscn","PackedScene") as PackedScene
    if not packed:
        failure="İnceleme sahnesi yeniden açılamadı."; finish(2); return
    var app := packed.instantiate() as Node3D
    root.add_child(app)
    await process_frame
    var project_picker := app.get("project_cast_picker") as OptionButton
    var local_picker := app.get("cast_picker") as OptionButton
    var rows: Array = doc["characters"]
    var rooms: Array = doc["locations"]
    if not project_picker or not local_picker or project_picker.item_count != rows.size()+1:
        failure="Kayıtlı oyuncu listesi proje seçicisine ulaşmadı."; finish(2); return
    var seen_actors: Dictionary = {}
    var seen_scenes: Dictionary = {}
    var last_scene := ""
    var last_native_instance := 0
    for i in rows.size():
        var actor: String = rows[i]["id"]
        if seen_actors.has(actor) or project_picker.get_item_metadata(i+1) != actor:
            failure="Karakter kimliği veya proje sırası değişti."; finish(2); return
        seen_actors[actor]=true
        project_picker.select(i+1)
        project_picker.item_selected.emit(i+1)
        var location := int(app.get("current_location"))
        var active := app.get("active_room") as Node3D
        var nodes: Dictionary = app.get("cast_nodes")
        var selection := local_picker.get_selected_id()
        if location < 0 or not active or not nodes.has(actor) or local_picker.selected < 1:
            failure="Doğrudan seçilen karakter açılmadı: "+actor; finish(2); return
        var characters := int(rooms[location]["cast"].size())
        var scene: String = rooms[location]["scene_id"]
        if (app.get("focused_character") != actor or local_picker.get_item_metadata(local_picker.selected) != actor
            or not actor in rooms[location]["cast"] or not active.scene_file_path.ends_with("/"+scene+".tscn")
            or nodes.size() != characters or not str(nodes[actor].scene_file_path).ends_with("/"+actor+".tscn")):
            failure="Yerel karakter Godot sahnesi ile yanlış eşleşti: "+actor; finish(2); return
        if scene == last_scene and last_native_instance != active.get_instance_id():
            failure="Aynı mekânda sonraki karakteri seçmek sahneyi yeniden yükledi."; finish(2); return
        app.call("play_clip","Adım")
        var players: Array = app.get("active_players")
        if players.size()!=1 or not nodes[actor].is_ancestor_of(players[0]):
            failure="Adım yalnız seçilen karakterde çalışmalı."; finish(2); return
        last_scene=scene
        last_native_instance=active.get_instance_id()
        seen_scenes[scene]=true
        if selection < 0:
            failure="Karakter seçimi eksik."; finish(2); return
    if seen_scenes.size() != rooms.size():
        failure="Bazı mekân dilimlerine ulaşılamıyor."; finish(2); return
    print("AURA_PROJECT_GODOT_OK: ",seen_actors.size()," oyuncu ve ",seen_scenes.size()," bağımsız mekân dilimi.")
    app.free()
    finish(0)
