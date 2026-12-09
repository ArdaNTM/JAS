extends SceneTree
# Select native actor and measure real packed meshes and skin deformation after the source GLBs are gone.
const TAG:="aura_haircraft_attachment"
const PROFILE:="saca-yapisan-kilavuz-1"
const COUNTS:={"duz":32,"dalgali":40,"kivircik":48}
var failures:Array[String]=[]

func _initialize()->void:
    run.call_deferred()

func need(value:bool,what:String)->void:
    if not value:
        failures.append(what)
        printerr(what)

func selected(viewer:Node,role:String)->int:
    for loc:int in viewer.data["locations"].size():
        viewer.show_location(loc)
        for i in viewer.cast_picker.item_count:
            if viewer.cast_picker.get_item_metadata(i)==role:
                viewer.cast_picker.select(i)
                viewer.cast_picker.item_selected.emit(i)
                return loc
    return -1

func validate_weights(mesh:MeshInstance3D)->bool:
    var skeleton:=mesh.get_node_or_null(mesh.skeleton) as Skeleton3D
    if not skeleton or not mesh.skin or not mesh.mesh or mesh.mesh.get_surface_count()!=1:
        return false
    var rows:=mesh.mesh.surface_get_arrays(0)
    var verts:PackedVector3Array=rows[Mesh.ARRAY_VERTEX]
    var joints:PackedInt32Array=rows[Mesh.ARRAY_BONES]
    var influence:PackedFloat32Array=rows[Mesh.ARRAY_WEIGHTS]
    if verts.is_empty() or influence.size()!=joints.size() or influence.size()%verts.size()!=0:
        return false
    var stride:=int(influence.size()/verts.size())
    if not stride in [4,8]:
        return false
    var head:=skeleton.find_bone("bas")
    for start:int in range(0,influence.size(),stride):
        var valid:=0
        for offset in range(stride):
            var w:=influence[start+offset]
            var j:=joints[start+offset]
            if not is_finite(w) or w<0. or w>1. or j<0 or j>=mesh.skin.get_bind_count():
                return false
            if w<=.000001:
                continue
            if (mesh.skin.get_bind_bone(j)!=head and mesh.skin.get_bind_name(j)!=&"bas") or absf(w-1.)>.000001:
                return false
            valid+=1
        if valid!=1:
            return false
    return true

func slices(item:MeshInstance3D)->PackedVector3Array:
    # Transform the true packed arrays using the live native Skeleton3D pose
    # and Skin inverse bind. Headless dummy rendering itself is not a GPU.
    var skeleton:=item.get_node(item.skeleton) as Skeleton3D
    var joint:=skeleton.find_bone("bas")
    var rows:=item.mesh.surface_get_arrays(0)
    var verts:PackedVector3Array=rows[Mesh.ARRAY_VERTEX]
    var joints:PackedInt32Array=rows[Mesh.ARRAY_BONES]
    var weights:PackedFloat32Array=rows[Mesh.ARRAY_WEIGHTS]
    var stride:=int(weights.size()/verts.size())
    var pose:=skeleton.get_bone_global_pose(joint)
    var result:=PackedVector3Array()
    for i in verts.size():
        for k in stride:
            var offset:=i*stride+k
            if weights[offset]>.99999:
                var bind:=item.skin.get_bind_pose(joints[offset])
                result.append(pose * bind * verts[i])
                break
    return result

func movement(before:PackedVector3Array,after:PackedVector3Array)->float:
    if before.is_empty() or before.size()!=after.size():
        return -1.
    var peak:=0.
    for i in before.size():
        peak=maxf(peak,before[i].distance_to(after[i]))
    return peak

func verify(viewer:Node,role:String,baseline:bool)->void:
    var picked:=selected(viewer,role)
    if picked<0:
        need(false,"Onaylı örnek kadroda "+role+" yok.")
        return
    var actor:Node3D=viewer.cast_nodes[role]
    var meshes:Array[MeshInstance3D]=[]
    var scalp:MeshInstance3D
    var locks:=0
    var zones:Dictionary={}
    var tones:Dictionary={}
    var markers:=0
    for node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=node as MeshInstance3D
        var info:Dictionary=mesh.get_meta("extras",{})
        if info.get(TAG)==PROFILE:
            markers+=1
        if info.get("aura_portrait_part")=="hair":
            scalp=mesh
            meshes.append(mesh)
        elif info.get("aura_portrait_part")=="hair-lock":
            locks+=int(info["aura_haircraft_count"])
            zones[info["aura_haircraft_zone"]]=1
            tones[int(info["aura_haircraft_tone"])]=1
            meshes.append(mesh)
            var slot:=int(info["aura_haircraft_tone"])
            var mat:=mesh.mesh.surface_get_material(0) as StandardMaterial3D
            need(mat!=null and absf(mat.roughness-[.77,.66,.59][slot])<.005,
                "Fiziksel saç temel ton malzemesi korunmadı.")
    if not scalp or meshes.size()<4:
        need(false,"Gerçek saç örtüsü ve bağımsız tutam grupları bulunmalı.")
        return
    need(zones.size()==4 and tones.size()==3 and locks in COUNTS.values(),
        "Dört özgün saç bölgesi ve üç malzeme aynı sayıda yeniden açılmalı.")
    need(markers==(0 if baseline else meshes.size()),"Sadece seçili yerel kapsama doğru aidiyet işlenmeli.")
    for mesh in meshes:
        need(validate_weights(mesh),"Her içe alınan örtü/tutam köşesi bütünüyle baş kemiğini izlemeli.")
    var skeleton:=scalp.get_node_or_null(scalp.skeleton) as Skeleton3D
    var head:=skeleton.find_bone("bas")
    if baseline:
        return
    var studio:Node=viewer.portrait
    studio.trigger.pressed.emit()
    need(studio.close_up and studio.studio.views.item_count==8,
        "Mevcut yakın portre ve iki kulak kadrajı kullanılabilmeli.")
    var side:=6
    studio.studio.views.select(side)
    studio.studio.views.item_selected.emit(side)
    need(viewer.camera.fov<35.,"Korunan kulak çalışması gerçekten ayrı kamera açısını kullanmalı.")
    studio.trigger.pressed.emit()
    var same:Dictionary={}
    for mesh in meshes:
        var native:=slices(mesh)
        need(not native.is_empty(),"Donanım bağlantısı olmadan gerçek yerel ağ örneği hazırlanmalı.")
        same[mesh]=native
    var original:=skeleton.get_bone_pose_rotation(head)
    skeleton.set_bone_pose_rotation(head,original*Quaternion(Vector3.RIGHT,.22))
    skeleton.force_update_all_bone_transforms()
    for mesh in meshes:
        need(movement(same[mesh],slices(mesh))>.010,"Baş dönünce gerçek saç örtüsü ve bütün gruplar da dönmeli.")
    skeleton.set_bone_pose_rotation(head,original)
    skeleton.force_update_all_bone_transforms()
    for mesh in meshes:
        need(absf(movement(same[mesh],slices(mesh)))<.000005,"Baş pozu sıfırlanınca aynı saç koordinatları dönmeli.")

func run()->void:
    if DirAccess.dir_exists_absolute("res://incoming"):
        printerr("Sadece kaynağından bağımsız Godot teslimini çalıştır.")
        quit(2)
        return
    var root_scene:=load("res://review.tscn") as PackedScene
    if root_scene==null:
        printerr("Düzenlenebilir gerçek inceleme sahnesi eksik.")
        quit(2)
        return
    var viewer:=root_scene.instantiate()
    root.add_child(viewer)
    await process_frame
    var args:=OS.get_cmdline_user_args()
    var target:="su" if args.has("--su") else "ipek"
    verify(viewer,target,args.has("--arsiv"))
    if not args.has("--arsiv"):
        verify(viewer,"ipek" if target=="su" else "su",true)
    viewer.free()
    if failures.is_empty():
        print("AURA_HAIR_ATTACHMENT_GODOT_OK: gerçek ",target," ve korunmuş özgün saç, baş hareketi, portre, malzeme.")
    quit(0 if failures.is_empty() else 3)
