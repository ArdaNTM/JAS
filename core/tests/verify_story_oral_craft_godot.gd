extends SceneTree
# Confirm the approved actor's existing player transports the three mouth
# weights, and optionally capture its actual local mouth rasterization.
const ID:="kisi-25"
const MARKER:="bicimli-agiz-ici-1"
const CHANNELS:={"a":"A · Açık","e":"E · Geniş","i":"İ · Dar","o":"O · Yuvarlak","u":"U · Büzük","m":"M · Dudak kapanışı"}
var faults:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(condition:bool,note:String)->void:
    if not condition:
        faults.append(note)
        printerr(note)

func activate(viewer:Node,role:String)->bool:
    for loc:int in viewer.data["locations"].size():
        if role not in viewer.data["locations"][loc]["cast"]:
            continue
        viewer.show_location(loc)
        for option:int in viewer.cast_picker.item_count:
            if viewer.cast_picker.get_item_metadata(option)!=role:
                continue
            viewer.cast_picker.select(option)
            viewer.cast_picker.item_selected.emit(option)
            return true
    return false

func pieces(actor:Node)->Dictionary:
    var parts:Dictionary={}
    for candidate:Node in actor.find_children("*","MeshInstance3D",true,false):
        var item:=candidate as MeshInstance3D
        var info:Dictionary=item.get_meta("extras",{})
        if info.get("aura_dialogue_part","") not in ["lip-upper","lip-lower","lip-seam"]:
            continue
        var label:String=str(info["aura_dialogue_part"])
        need(not parts.has(label),label+" iki ayrı diyalog parçası olarak geldi.")
        parts[label]=item
    return parts

func painter(viewer:Node,oral:MeshInstance3D,expected:bool)->void:
    var extra:Dictionary=oral.get_meta("extras",{})
    need((extra.get("aura_oral_interior","")==MARKER)==expected,"Ağız içi onay kapsamı taşınmadı.")
    need(oral.skin!=null and oral.mesh.get_surface_count()==1 and oral.get_aabb().has_volume(),
        "Düzenlenebilir ağız içi tek, skinned, gerçek bir ağ olmalı.")
    var active:=oral.get_active_material(0) as BaseMaterial3D
    var raw=oral.mesh.surface_get_arrays(0)[Mesh.ARRAY_COLOR]
    if not expected:
        need(raw==null or raw.size()==0,"Eski ya da onaysız ağız içine boya girdi.")
        need(active!=null and not active.vertex_color_use_as_albedo,"Eski ağız malzemesi değişti.")
        return
    need(active!=null and active.vertex_color_use_as_albedo,
        "Taşınan diş/dil tonu işleme motorunda etkin değil.")
    need(active!=null and absf(active.roughness-.83)<.005 and active.metallic<.002,
        "Ağız içi boya, eski koyu arka dokunun malzeme davranışını bozdu.")
    if raw==null:
        need(false,"Yeniden açılan Godot gerçek renk noktalarını kaybetti.")
        return
    var colors:PackedColorArray=raw
    var vertices:PackedVector3Array=oral.mesh.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]
    need(vertices.size()==colors.size() and colors.size()>=918,
        "Taşınan ağız içi rengi gerçek düzenlenebilir noktalara bağlı değil.")
    var dark:=0
    var enamel:=0
    var soft:=0
    for value:Color in colors:
        if value.r<.10 and value.g<.04:dark+=1
        elif value.r>.36 and value.g>.18:enamel+=1
        elif value.r>.10 and value.g<.085:soft+=1
    need(dark>=120 and enamel>=260 and soft>=200,"Koyu arka, mine ve yumuşak doku ayrı tonlarla görünmeli.")

func bound_pose(parts:Dictionary,code:String)->void:
    for part:String in parts:
        var actor:MeshInstance3D=parts[part]
        var count:=0
        for i:int in actor.get_blend_shape_count():
            var shape:=str(actor.mesh.get_blend_shape_name(i))
            var pose=CHANNELS.find_key(shape)
            if pose==null:
                continue
            count+=1
            var weight:float=float(pose==code)
            need(absf(actor.get_blend_shape_value(i)-weight)<.005,
                "Oynatılan "+part+" ağız biçimi onaylı zaman çizelgesiyle eşleşmiyor.")
        need(count==6,"Altı düzenlenebilir biçim gerçekte yüklenmedi: "+part)

func capture(viewer:Node,parts:Dictionary,spec:Dictionary,folder:String,suffix:String)->void:
    need(DisplayServer.get_name()!="headless","Ağız içi pikseli için yerel oluşturucu gerekli.")
    var actor:Node3D=viewer.cast_nodes[ID]
    for lay:Node in viewer.find_children("*","CanvasLayer",true,false):
        (lay as CanvasLayer).hide()
    for foreground:Node in viewer.active_room.find_children("*","MeshInstance3D",true,false):
        if not actor.is_ancestor_of(foreground):
            (foreground as MeshInstance3D).hide()
    var upper:MeshInstance3D=parts["lip-upper"]
    var lower:MeshInstance3D=parts["lip-lower"]
    var center:Vector3=((upper.global_transform*upper.get_aabb()).get_center()+
        (lower.global_transform*lower.get_aabb()).get_center())*.5
    var camera:Camera3D=viewer.camera
    var facing:Vector3=actor.global_basis.z.normalized()
    camera.projection=Camera3D.PROJECTION_ORTHOGONAL
    camera.size=.166
    camera.global_position=center+facing*.80
    camera.look_at(center)
    var length:float=float(spec["kareler"].back()["kare"]-1.)/24.
    var captured:Dictionary={}
    for row:Dictionary in spec["kareler"]:
        var code:String=row["agiz"]
        if code not in ["dinlen","a","o","m"] or captured.has(code):
            continue
        viewer.scrub(float(row["kare"]-1.)/(24.*length))
        bound_pose(parts,code)
        await process_frame
        await RenderingServer.frame_post_draw
        await RenderingServer.frame_post_draw
        var image:Image=root.get_texture().get_image()
        need(image!=null and not image.is_empty(),"Ağız içi sahnesi gerçek piksel döndürmedi.")
        if image==null or image.is_empty():
            continue
        image.convert(Image.FORMAT_RGB8)
        need(image.save_png(folder.path_join(code+"-"+suffix+".png"))==OK,"Yerel PNG tanığı kaydedilemedi.")
        captured[code]=true
    need(captured.size()==4,"Dört gerçek pozun kamera tanığı yok.")

func run()->void:
    var args:=OS.get_cmdline_user_args()
    var cue:=args.find("--diyalog")
    if cue<0 or cue+1>=args.size():
        quit(2)
        return
    var raw:=FileAccess.get_file_as_string(args[cue+1])
    var receipt=JSON.parse_string(raw)
    if not receipt is Dictionary or receipt.get("karakter","")!=ID:
        quit(2)
        return
    var scene:=load("res://review.tscn") as PackedScene
    if not scene:
        quit(2)
        return
    var viewer:Node=scene.instantiate()
    root.add_child(viewer)
    await process_frame
    need(not DirAccess.dir_exists_absolute("res://incoming"),"İnceleme için kaynak GLB yeniden yüklenmemeli.")
    need(activate(viewer,ID),"Onaylı kurgusal oyuncu bulunamadı.")
    if not faults.is_empty():
        quit(3)
        return
    viewer.dialogue_button.pressed.emit()
    need(viewer.current_clip=="Diyalog" and viewer.portrait.close_up and viewer.active_players.size()==1,
        "Gerçek seçili diyalog oynatıcısı açılmadı.")
    var parts:=pieces(viewer.cast_nodes[ID])
    need(parts.size()==3,"Ağız içi, üç asıl ağız kanalının dışına ayrı klip ekledi.")
    if not faults.is_empty():
        quit(3)
        return
    var approved:bool="--ic-gerekli" in args
    painter(viewer,parts["lip-seam"],approved)
    var length:float=float(receipt["kareler"].back()["kare"]-1.)/24.
    for row:Dictionary in receipt["kareler"]:
        viewer.scrub(float(row["kare"]-1.)/(24.*length))
        bound_pose(parts,row["agiz"])
    var output:=args.find("--cek")
    if output>=0 and output+1<args.size() and faults.is_empty():
        await capture(viewer,parts,receipt,args[output+1],"sonra" if approved else "once")
    viewer.free()
    if faults.is_empty():
        print("AURA_ORAL_CRAFT_GODOT_OK: ",receipt["kareler"].size()," yerel kare; 6 biçim; 3 bağlı ağ; iç detay=",approved)
    quit(0 if faults.is_empty() else 5)
