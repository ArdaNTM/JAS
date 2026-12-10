extends SceneTree
# Diagnostic only. Native CPU import/morph binding; no viewport draw.
const SAFE := {"Dil":0.0101,"Dişler ve diş eti":0.0034,"Derin • düzenlenebilir insan anatomisi":0.0061}
const PROBES := [0.0,0.15,0.23,0.30,0.48,0.70,1.0,0.0]
var problems: Array[String] = []
func _initialize()->void:
    preview.call_deferred()
func insist(ok:bool,message:String)->bool:
    if not ok:
        problems.append(message)
    return ok
func open_actor(path:String)->Node3D:
    var doc:=GLTFDocument.new()
    var state:=GLTFState.new()
    if not insist(doc.append_from_file(path,state)==OK,"Yerel GLB içe aktarılamadı."):return null
    var e=doc.generate_scene(state)
    if not insist(e is Node3D,"Yerel GLB sahnesi eksik."):return null
    root.add_child(e)
    return e
func meshes(e:Node3D)->Dictionary:
    var items:Dictionary={}
    for o in e.find_children("*","MeshInstance3D",true,false):
        var m:=o as MeshInstance3D
        insist(not items.has(m.name),"Aynı adda iki ağ.")
        items[m.name]=m
    return items
func rig(e:Node3D)->Array:
    var rigs=e.find_children("*","Skeleton3D",true,false)
    if not insist(rigs.size()==1,"Bir karakter, bir iskelet olmalı."):return []
    var r:=rigs[0] as Skeleton3D
    var rows:Array=[]
    for i in r.get_bone_count():
        rows.append([r.get_bone_name(i),r.get_bone_parent(i),r.get_bone_rest(i)])
    return rows
func skin(m:MeshInstance3D)->Array:
    var s=m.skin
    if not insist(s!=null,"Deri bağı eksik."):return []
    var rows:Array=[]
    for i in s.get_bind_count():
        rows.append([s.get_bind_name(i),s.get_bind_bone(i),s.get_bind_pose(i)])
    return rows
func material_sig(mesh:Mesh,surface:int)->Array:
    var material:=mesh.surface_get_material(surface) as StandardMaterial3D
    if not insist(material!=null and material.albedo_texture!=null,"Yerel atlas eksik."):return []
    var pins:Array=[]
    for tex in [material.albedo_texture,material.normal_texture,material.ao_texture,
                material.roughness_texture,material.metallic_texture]:
        pins.append(null if tex==null else tex.get_image().get_data().hex_encode().sha256_text())
    return [material.albedo_color,material.metallic,material.roughness,material.transparency,pins]
func preview()->void:
    var args:=OS.get_cmdline_user_args()
    if args.size()!=2:
        printerr("İki yerel GLB gerekli.");quit(4);return
    var a:=open_actor(args[0])
    var b:=open_actor(args[1])
    if a==null or b==null:
        printerr(problems);quit(4);return
    var r0:=rig(a)
    var r1:=rig(b)
    insist(r0.size()==53 and r0==r1,"Kemikler veya bağ duruşu değişti.")
    var ma:=meshes(a)
    var mb:=meshes(b)
    if not insist(ma.size()==9 and ma.keys()==mb.keys(),"Tek karakterin ağ listesi değişti."):
        printerr(problems);quit(4);return
    var changed:Dictionary={}
    var names:Dictionary={}
    for name in ma:
        var x:MeshInstance3D=ma[name]
        var y:MeshInstance3D=mb[name]
        if not insist(x.mesh is ArrayMesh and y.mesh is ArrayMesh and x.transform==y.transform and skin(x)==skin(y),
                      "Ağ yerleşimi veya deri bağı değişti: "+name):continue
        var bx:=x.mesh as ArrayMesh
        var by:=y.mesh as ArrayMesh
        if not insist(bx.blend_shape_mode==Mesh.BLEND_SHAPE_MODE_NORMALIZED
                and by.blend_shape_mode==Mesh.BLEND_SHAPE_MODE_NORMALIZED
                and bx.get_blend_shape_count()==by.get_blend_shape_count()
                and bx.get_surface_count()==by.get_surface_count()
                and bx.get_surface_count()==1,"Yüzey veya biçim anahtarı değişti: "+name):continue
        for i in bx.get_blend_shape_count():
            insist(bx.get_blend_shape_name(i)==by.get_blend_shape_name(i),"Mimik adı değişti.")
            names[bx.get_blend_shape_name(i)]=true
        for surface in bx.get_surface_count():
            var base: Array=bx.surface_get_arrays(surface)
            insist(base==by.surface_get_arrays(surface),"Durgun ağ verisi değişti: "+name)
            insist(material_sig(bx,surface)==material_sig(by,surface),"Malzeme değişti: "+name)
            var kx:Array=bx.surface_get_blend_shape_arrays(surface)
            var ky:Array=by.surface_get_blend_shape_arrays(surface)
            for i in kx.size():
                var label:=bx.get_blend_shape_name(i)
                if label!="jawOpen" or not SAFE.has(name):
                    insist(kx[i]==ky[i],"İzinli olmayan mimik değişti: "+name+" "+label)
                    continue
                insist(is_zero_approx(x.get_blend_shape_value(i)) and is_zero_approx(y.get_blend_shape_value(i)),
                       "Başlangıçta çene açık.")
                var p:PackedVector3Array=kx[i][Mesh.ARRAY_VERTEX]
                var q:PackedVector3Array=ky[i][Mesh.ARRAY_VERTEX]
                var no:PackedVector3Array=kx[i][Mesh.ARRAY_NORMAL]
                var nn:PackedVector3Array=ky[i][Mesh.ARRAY_NORMAL]
                var neutral:PackedVector3Array=base[Mesh.ARRAY_VERTEX]
                if not insist(p.size()==q.size() and p.size()==no.size() and no.size()==nn.size() and nn.size()==neutral.size(),
                              "Mimik dizisinin boyu değişti."):continue
                var moved:=0
                var sample:=0
                var peak:=0.0
                var normals:=0
                for j in p.size():
                    var delta:=p[j].distance_to(q[j])
                    if delta>peak:peak=delta;sample=j
                    if delta>0.0000002:moved+=1
                    if no[j].distance_to(nn[j])>0.000002:normals+=1
                    insist(nn[j].is_finite(),"Sonlu olmayan yüz normali.")
                insist(moved>100 and normals>100 and peak<SAFE[name],"Ağız biçimi sınırı aşıldı: "+name)
                for weight in PROBES:
                    x.set_blend_shape_value(i,weight)
                    y.set_blend_shape_value(i,weight)
                    insist(is_equal_approx(x.get_blend_shape_value(i),weight)
                            and is_equal_approx(y.get_blend_shape_value(i),weight),"Mimik ağırlığı ayarlanamadı.")
                    # Headless has no actual GPU playback; quantify native
                    # imported vertex interpolation, not a rendered frame.
                    var aa:Vector3=neutral[sample].lerp(p[sample],weight)
                    var bb:Vector3=neutral[sample].lerp(q[sample],weight)
                    insist(absf(aa.distance_to(bb)-peak*weight)<0.000001,
                           "İçe alınan mimik kayması beklenen yerde değil.")
                changed[name]=[moved,normals,peak]
    insist(changed.size()==3 and names.size()==7,"Üç ağız yüzeyi ve yedi mimik doğrulanmalı.")
    if not problems.is_empty():
        printerr(problems)
        quit(4)
        return
    print(JSON.stringify({"bones":r0.size(),"meshes":ma.size(),"morphs":names.size(),"changed":changed,"rendered":false}))
    quit()
