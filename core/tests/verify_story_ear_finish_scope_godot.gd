extends SceneTree
# Exercise production entrypoint on actual imported surfaces and metadata.
var failures:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(value:bool,message:String)->bool:
    if not value:
        failures.append(message)
        printerr(message)
    return value

func activate(viewer:Node,role:String)->Node3D:
    for loc:int in viewer.data["locations"].size():
        if role not in viewer.data["locations"][loc]["cast"]:continue
        viewer.show_location(loc)
        for option:int in viewer.cast_picker.item_count:
            if viewer.cast_picker.get_item_metadata(option)!=role:continue
            viewer.cast_picker.select(option)
            viewer.cast_picker.item_selected.emit(option)
            return viewer.cast_nodes[role]
    return null

func snapshot(actor:Node3D)->Dictionary:
    var recorded:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        if not mesh.mesh:continue
        var mat:=mesh.mesh.surface_get_material(0) as StandardMaterial3D
        recorded[mesh]=[mesh.mesh,mesh.material_override,mesh.get_surface_override_material(0),
                        mat,mat.vertex_color_use_as_albedo if mat else false,mesh.skin,mesh.transform]
    return recorded

func mark(node:Node,key:String,replacement:Variant)->void:
    var data:Dictionary=node.get_meta("extras",{}).duplicate(true)
    if replacement==null:data.erase(key)
    else:data[key]=replacement
    node.set_meta("extras",data)

func reject_then_restore(binder:GDScript,actor:Node3D,node:Node,authority:bool,field:String,value:Variant)->void:
    var old:Dictionary=node.get_meta("extras",{}).duplicate(true)
    mark(node,field,value)
    var before:=snapshot(actor)
    need(not binder.bind(actor,authority),"Eksik veya onaysız kulak pigmenti kabul edildi: "+field)
    need(snapshot(actor)==before,"Başarısız bir kulak bağı diğer yüzeyi değiştirdi: "+field)
    node.set_meta("extras",old)

func run()->void:
    var binder:=load("res://ear_pigment.gd") as GDScript
    var packed:=load("res://review.tscn") as PackedScene
    if not need(binder!=null and packed!=null,"Dışa aktarılan asıl oyuncu veya pigment kaynağı yok."):quit(3);return
    var viewer:Node=packed.instantiate()
    root.add_child(viewer)
    await process_frame
    var actor:=activate(viewer,"kisi-11")
    if not need(actor!=null,"Çifte onaylı özgün oyuncu yok."):quit(4);return
    var rig:Node
    var parts:Dictionary={}
    for item in actor.find_children("*","",true,false):
        var info:Dictionary=item.get_meta("extras",{})
        if info.get("aura_ear_sculpt")!="kulak-kikirdak-1":continue
        if info.get("aura_role")=="character-rig":
            rig=item
        elif info.get("aura_portrait_part")=="ear":
            parts[info.get("aura_face_side")]=item
    if not need(parts.size()==2 and rig!=null,"İki gerçek kulak ve baş işareti gerekli."):quit(4);return
    var right:MeshInstance3D=parts["R"]
    var left:MeshInstance3D=parts["L"]
    need(binder.verify_saved(actor,true),"Kaydedilip yeniden açılan iki gerçek PBR bağının kanıtı eksik.")
    var stored_l:=left.get_surface_override_material(0)
    var stored_r:=right.get_surface_override_material(0)
    left.set_surface_override_material(0,null)
    need(not binder.verify_saved(actor,true),"Tek taraflı kayıtlı pigment kaybı doğrulamadan geçti.")
    left.set_surface_override_material(0,stored_r)
    need(not binder.verify_saved(actor,true),"Paylaşılan kopya kullanıcıya iki ayrı kulak gibi gösterildi.")
    left.set_surface_override_material(0,stored_l)
    need(binder.verify_saved(actor,true),"Asıl kaydedilen PBR kaynağı aynen dönmedi.")
    var preserved:=snapshot(actor)
    need(not binder.bind(actor,false) and snapshot(actor)==preserved,
         "Dışa aktarılmış pigment onaysız bir kapsamda uygulanamaz.")
    for case in [["aura_ear_sculpt",null],["aura_ear_profile_um",null],["aura_face_side","L"],
        ["aura_ear_sculpt","tanimsiz"],["aura_portrait_part","iris"]]:
        reject_then_restore(binder,actor,right,true,case[0],case[1])
    reject_then_restore(binder,actor,rig,true,"aura_ear_sculpt",null)
    var old_skin:=right.skin
    right.skin=null
    var missing:=snapshot(actor)
    need(not binder.bind(actor,true) and snapshot(actor)==missing,
         "Baş iskeleti olmayan kulak kabul edildi veya eş kulak değiştirildi.")
    right.skin=old_skin
    var old_mesh:=right.mesh
    right.mesh=left.mesh
    var duplicated:=snapshot(actor)
    need(not binder.bind(actor,true) and snapshot(actor)==duplicated,
         "Aynı kaynak ikiz kıkırdak pakete kabul edildi.")
    right.mesh=old_mesh
    var raw:=right.mesh.surface_get_material(0) as StandardMaterial3D
    var matte:=raw.albedo_color
    raw.albedo_color=Color("#b79d84")
    var double_tinted:=snapshot(actor)
    need(not binder.bind(actor,true) and snapshot(actor)==double_tinted,
         "Çifte renk uygulanacak kıkırdak malzemesi yanlış kabul edildi.")
    raw.albedo_color=matte
    need(snapshot(actor)==preserved,"Geçici deneme gerçek portreyi değiştirdi.")
    var held:=activate(viewer,"kisi-16")
    if need(held!=null,"Arşiv karşı örneği bulunamadı."):
        var archive:=snapshot(held)
        need(binder.bind(held,false) and binder.bind(held,true) and snapshot(held)==archive,
             "Kulak pigment kaydı olmayan eski biçimin gerçek malzemesi değişti.")
    if failures.is_empty():print("AURA_EAR_FINISH_TRANSACTIONAL_SCOPE_OK")
    quit(0 if failures.is_empty() else 5)
