extends SceneTree
## Probe a reopened packed project; no source GLB or exporter code may be present.

func _initialize() -> void:
    verify.call_deferred()

func fail(reason: String) -> void:
    printerr("AURA mekân testi: ",reason)
    quit(3)

func order(pair: Array) -> Array:
    var values=pair.duplicate()
    values.sort()
    return values

func horizontal(n: Vector3) -> Vector3:
    return Vector3(n.x,0,n.z)

func slide_towards(play, target: Vector3, limit: int) -> bool:
    for frame in limit:
        var remaining := horizontal(target-play.walker.position)
        if remaining.length()<.10:
            play.nudge=Vector3.ZERO
            return true
        play.nudge=remaining.normalized()
        await physics_frame
    play.nudge=Vector3.ZERO
    return false

func settle(play, at: Vector3) -> bool:
    play.walker.position=at+Vector3.UP*.94
    play.walker.velocity=Vector3.ZERO
    play.nudge=Vector3.ZERO
    for _i in 20:
        await physics_frame
    return play.walker.is_on_floor() and absf(play.walker.position.y-at.y-.84)<.045

func ray(play, from: Vector3, to: Vector3) -> Dictionary:
    var query := PhysicsRayQueryParameters3D.create(from,to)
    query.exclude=[play.walker.get_rid()]
    return play.get_world_3d().direct_space_state.intersect_ray(query)

func operate(play,body: AnimatableBody3D,target: float) -> bool:
    play.player_input=true
    Input.action_press("aura_walk_kapi")
    for _i in 5:await physics_frame
    Input.action_release("aura_walk_kapi")
    play.player_input=false
    if not is_instance_valid(play.moving_gate) or absf(body.rotation_degrees.y-target)<1.:
        return false
    for _i in 26:await physics_frame
    return absf(body.rotation_degrees.y-target)<.001 and not is_instance_valid(play.moving_gate)

func traverse(play, path: Array) -> bool:
    if path.is_empty():return false
    for i in range(1,path.size()):
        var from:Vector3=play.room_point(path[i-1])
        var to:Vector3=play.room_point(path[i])
        var labels:=order([path[i-1],path[i]])
        var id:="kapi-kanat-"+str(labels[0])+"-"+str(labels[1])
        if play.gates.has(id):
            var gate:AnimatableBody3D=play.gates[id]
            if play.gate_is_locked(gate):return false
            if absf(gate.rotation_degrees.y)<1.:
                var axis:Vector3=gate.get_meta("aura_gate_direction")
                var fixed:Vector3=gate.get_meta("aura_gate_center")
                # If on the opening side, pause outside the actual sweep.
                # Otherwise walk to the safe near face of the gate.
                var approach:=fixed-axis*.84
                if (from-fixed).dot(axis)>0.:approach=fixed+axis*1.58
                if not await slide_towards(play,approach,99):
                    return false
                var angle:float=gate.get_meta("aura_gate_angle")
                if not await operate(play,gate,angle):return false
        if not await slide_towards(play,to,124):return false
    return true

func check_progression(play) -> bool:
    var locks:Dictionary=play.index.get("kilitler",{})
    if locks.is_empty():return true
    if play.local_switches.size()!=locks.size() or play.signals.size()!=locks.size():return false
    for id in locks:
        var spec:Dictionary=locks[id]
        var plate:MeshInstance3D=play.local_switches.get(id)
        var gate:AnimatableBody3D=play.gates.get(spec["kapi"])
        var raw:Array=spec["konum"]
        var location:=Vector3(raw[0],raw[1],raw[2])
        if not plate or plate.global_position.distance_to(location)>.001 or not gate or not play.gate_is_locked(gate):
            return false
        var fixed:Vector3=gate.get_meta("aura_gate_center")
        var axis:Vector3=gate.get_meta("aura_gate_direction")
        if not await settle(play,fixed-axis*.84):
            return false
        play.player_input=true
        Input.action_press("aura_walk_kapi")
        for _i in 5:await physics_frame
        Input.action_release("aura_walk_kapi")
        play.player_input=false
        if is_instance_valid(play.moving_gate) or absf(gate.rotation_degrees.y)>.001:return false

    # Start over from the true story start, then follow the verified witness
    # without teleports. The plan's lock graph is not a physics shortcut.
    play.respawn()
    if not await settle(play,play.room_point(play.index["baslangic"])):return false
    var witness:Dictionary=play.index["etkilesim_rotasi"]
    for step in witness["adimlar"]:
        if not await traverse(play,step["canlandir"]):return false
        var spec:Dictionary=locks[step["kumanda"]]
        var plate:MeshInstance3D=play.local_switches[step["kumanda"]]
        var room:Vector3=play.room_point(spec["oda"])
        var normal:=horizontal(plate.global_position-room).normalized()
        if not await slide_towards(play,room+normal*1.20,75):return false
        if play.switch_in_reach()!=step["kumanda"]:return false
        play.player_input=true
        Input.action_press("aura_walk_kumanda")
        for _i in 4:await physics_frame
        Input.action_release("aura_walk_kumanda")
        play.player_input=false
        var gate:AnimatableBody3D=play.gates[step["kapi"]]
        var indicator:MeshInstance3D=play.signals[spec["isaret"]]
        var lit:=indicator.get_surface_override_material(0) as StandardMaterial3D
        if play.gate_is_locked(gate) or not lit or not lit.albedo_color.is_equal_approx(Color("#4DD39B")):
            return false
        if not await slide_towards(play,room,65):return false
    if not await traverse(play,witness["varis"]) or not play.arrived:return false
    play.respawn()
    if play.activated_switches.size()!=locks.size():return false
    # Restore the closed pose for subsequent independent open/close tests;
    # normal R respawn preserves session-local unlocked switch state.
    for gate:AnimatableBody3D in play.gates.values():
        if absf(gate.rotation_degrees.y)<1.:continue
        var fixed:Vector3=gate.get_meta("aura_gate_center")
        var axis:Vector3=gate.get_meta("aura_gate_direction")
        if not await settle(play,fixed-axis*.84) or not await operate(play,gate,0.):
            return false
    return true

func verify() -> void:
    if FileAccess.file_exists("res://oyku-mekani.glb") or FileAccess.file_exists("res://build_level.gd"):
        fail("Doğrulama bağımsız paket kopyasında yapılmalı.");return
    var packed := load("res://yuru.tscn") as PackedScene
    if not packed:
        fail("Yürüyüş sahnesi eksik.");return
    var play=packed.instantiate()
    root.add_child(play)
    play.player_input=false
    var data:Dictionary=play.index
    var floors:Dictionary=data.get("kaplamalar",{})
    var applied:= {}
    var panes:Dictionary={}
    var seen_frames:Dictionary={}
    var mesh_count:=0
    var solids:=0
    for child in play.find_children("*","MeshInstance3D",true,false):
        var mesh := child as MeshInstance3D
        var info = mesh.get_meta("extras",{})
        if not info is Dictionary or not info.has("aura_level_kind"):
            fail("Düzenlenebilir sahnede tanımsız ağ var.");return
        if info["aura_level_kind"]=="kaplama":
            var key:String=info["aura_level_part"]
            if not floors.has(key) or applied.has(key):
                fail("Düzenlenebilir oda kaplaması bilinmiyor veya yineleniyor.");return
            var profile:Dictionary=floors[key]
            var bound:=mesh.get_aabb()
            if mesh.global_position.distance_to(play.room_point(profile["oda"]))>.001 or absf(bound.position.y-float(profile["taban"]))>.0001 or absf(bound.end.y-float(profile["tepe"]))>.0001:
                fail("Oda kaplamasının içeri alınan yüksekliği veya oda konumu değişti.");return
            var crop:Array=[]
            for surface in mesh.mesh.get_surface_count():
                var array:Array=mesh.mesh.surface_get_arrays(surface)
                if not mesh.mesh.surface_get_material(surface) is StandardMaterial3D or array[Mesh.ARRAY_INDEX].size()%60!=0:
                    fail("Kaplamanın düzenlenebilir üçgenleri veya PBR malzemesi eksik.");return
                crop.append(array[Mesh.ARRAY_INDEX].size()/60)
            var wanted:Array=profile["tonlar"].filter(func(n): return n>0).map(func(n): return int(n))
            crop.sort()
            wanted.sort()
            if crop!=wanted:
                fail("Kaplama elemanı sayısı paketlenirken değişti.");return
            applied[key]=true
        if info["aura_level_kind"]=="pencere-cam":
            var key:String=info["aura_level_part"]
            var glass:=mesh.mesh.surface_get_material(0) as StandardMaterial3D
            if panes.has(key) or not glass or glass.transparency==BaseMaterial3D.TRANSPARENCY_DISABLED or absf(glass.albedo_color.a-.23)>.002:
                fail("Yeniden açılan cam malzemesi saydam değil.");return
            panes[key]=mesh
        if info["aura_level_kind"]=="pencere-cerceve":
            var key:String=info["aura_level_part"]
            if seen_frames.has(key):
                fail("Pencere çerçevesi yineleniyor.");return
            seen_frames[key]=mesh
        var collision:=mesh.find_children("*","CollisionShape3D",true,false)
        if info["aura_level_kind"]=="kapi-kanat":
            var pivot:=mesh.get_parent() as AnimatableBody3D
            if not pivot or not pivot.has_meta("aura_gate") or not pivot.get_child(1) is CollisionShape3D or not pivot.get_child(1).shape is BoxShape3D:
                fail("Paket kapısı gerçek menteşe ve hareketli çarpışma gövdesini kaybetti.");return
            solids+=1
        elif not info.get("aura_level_collision",false):
            if not collision.is_empty():
                fail("Yalnız görsel parça çarpışma engeli olmuş.");return
        else:
            if collision.size()!=1 or not collision[0].shape is ConcavePolygonShape3D:
                fail("GLB'nin gerçek katı yüzeyi yeniden açılmadı.");return
            var faces:PackedVector3Array=collision[0].shape.get_faces()
            if faces.size()<36 or faces.size()>900 or (info["aura_level_kind"]!="esya" and faces.size()!=36):
                fail("GLB üçgen sayısı gerçek katı yüzeyle uyuşmuyor.");return
            solids+=1
        mesh_count+=1
    if applied.size()!=floors.size():
        fail("Oda kaplamalarının hepsi yeniden açılmadı.");return
    if mesh_count!=int(data["parca_sayisi"]):
        fail("Tam geometrinin tümü düzenlenebilir sahnede bulunmalı.");return
    var verified_lights:=0
    var lamps:Dictionary={}
    for node in play.find_children("*","OmniLight3D",true,false):
        var lamp:=node as OmniLight3D
        var id:=str(lamp.get_meta("aura_level_light_room",""))
        if id=="" or lamps.has(id):
            fail("Yinelenen veya tanımsız oda ışığı.");return
        lamps[id]=lamp
    var adornment:Dictionary=data.get("doseme",{})
    for lamp in adornment.get("islar",[]):
        var id:String=lamp["oda"]
        if not lamps.has(id):
            fail("Onaylı gerçek oda ışığı bulunamadı.");return
        var actual:=lamps[id] as OmniLight3D
        var expected:Vector3=play.room_point(id)+Vector3.UP*2.35
        if actual.global_position.distance_to(expected)>.001 or not actual.light_color.is_equal_approx(Color.html(str(lamp["renk"]))) or absf(actual.light_energy-float(lamp["guc"])/72.)>.002:
            fail("Işık konumu, rengi veya gücü korunmadı.");return
        verified_lights+=1
    if lamps.size()!=verified_lights:
        fail("Tanımsız oda ışığı aktarıldı.");return
    var supports:=0
    for room in data["odalar"]:
        if not await settle(play,play.room_point(room["id"])):
            fail("Karakter gerçek zeminde duramadı: "+str(room["id"]));return
        supports+=1

    # Check every doorway from actual collision faces, not a second hand-made
    # list of walkable rectangles. Probe center, near jambs and the lintel.
    if not await check_progression(play):
        fail("Kilit kumandaları gerçek yürüyüşle açılıp varışa ulaşılmadı.");return
    var route_edges:=0
    var swung:=0
    var climbed:=0
    var linked:= {}
    for door in data["gecitler"]:
        var p:Vector3=play.room_point(door["a"])
        var q:Vector3=play.room_point(door["b"])
        var tangent:Vector3=horizontal(q-p).normalized()
        var flank:=Vector3(-tangent.z,0,tangent.x)
        var center:Vector3=Vector3((p.x+q.x)/2.,maxf(p.y,q.y),(p.z+q.z)/2.)
        var half_width:=float(door["genislik_cm"])/200.
        var gate_id:="kapi-kanat-"+str(door["a"])+"-"+str(door["b"])
        if play.gates.has(gate_id):
            var gate:AnimatableBody3D=play.gates[gate_id]
            var closed_at:=center+Vector3.UP*1.12
            var shut:=ray(play,closed_at-tangent*.34,closed_at+tangent*.34)
            if shut.is_empty() or shut.collider!=gate:
                fail("Kapalı kanat gerçek geçit yolunu kesmedi.");return
            if not await settle(play,p) or await slide_towards(play,q,53):
                fail("Kapalı hareketli kanat karakteri durdurmadı.");return
            play.player_input=true
            Input.action_press("aura_walk_kapi")
            for _i in 4:await physics_frame
            Input.action_release("aura_walk_kapi")
            play.player_input=false
            if is_instance_valid(play.moving_gate) or absf(gate.rotation_degrees.y)>.001:
                fail("Karakter eşikteyken kapı hareket etmemeli.");return
            var swing_dir:Vector3=gate.get_meta("aura_gate_direction")
            if not await settle(play,center-swing_dir*.82):
                fail("Kapıya güvenli yaklaşma zemini bulunmadı.");return
            var angle:float=gate.get_meta("aura_gate_angle")
            if not await operate(play,gate,angle):
                fail("Kapı yerel F eylemiyle 90 derece açılmadı.");return
            if not ray(play,closed_at-tangent*.34,closed_at+tangent*.34).is_empty():
                fail("Açılan kanat gerçek geçit ekseninden çekilmedi.");return
            var collision_before_close:=ray(play,closed_at-tangent*.34,closed_at+tangent*.34)
            if not collision_before_close.is_empty() or not await operate(play,gate,0.):
                fail("Açılan kapı aynı güvenli konumdan geri kapanmadı.");return
            shut=ray(play,closed_at-tangent*.34,closed_at+tangent*.34)
            if shut.is_empty() or shut.collider!=gate or not await operate(play,gate,angle):
                fail("Tekrar kapanan kanat çarpışmayı geri getirmedi.");return
            swung+=1
        var up:=Vector3.UP*1.25
        for direction in [-1,1]:
            var opening:=center+flank*float(direction)*(half_width-.033)+up
            var jamb:=center+flank*float(direction)*(half_width+.033)+up
            # A parked leaf occupies up to 5 cm at its hinge-side jamb.
            # Keep the original precise jamb check for ordinary wall geometry.
            if play.gates.has(gate_id):opening-=flank*float(direction)*.075
            if not ray(play,opening-tangent*.34,opening+tangent*.34).is_empty() or ray(play,jamb-tangent*.34,jamb+tangent*.34).is_empty():
                fail("Onaylı geçit genişliği gerçek yüzeyle uyuşmadı.");return
        var above:=center+Vector3.UP*(float(data["gecit_yuksekligi"])+.07)
        if ray(play,above-tangent*.34,above+tangent*.34).is_empty():
            fail("Kapı lentosu gerçek geometride yok.");return
        if not await settle(play,p) or not await slide_towards(play,q,102):
            fail("Karakter kapsülü onaylı geçitten geçemedi.");return
        if absf(p.y-q.y)>.001:
            var low:Vector3=p if p.y<q.y else q
            var high:Vector3=q if p.y<q.y else p
            var axis:Vector3=horizontal(high-low).normalized()
            var flank_ramp:=Vector3(-axis.z,0,axis.x)
            for forward in [0.65,1.25,1.82]:
                var probe:Vector3=low+axis*forward
                var sample:Dictionary=ray(play,probe+Vector3.UP*.50,probe-Vector3.UP*.10)
                var expected:float=low.y+(float(forward)-.50)*.24/1.50
                if sample.is_empty() or absf(sample.position.y-expected)>.002 or not str(sample.collider.get_meta("aura_level_solid","")).begins_with("rampa-"):
                    fail("Rampa ölçülen yüksekliği onaylı eğime uymuyor.");return
                var outside:Vector3=probe+flank_ramp*(half_width+.06)
                var side_probe:=ray(play,outside+Vector3.UP*.50,outside-Vector3.UP*.1)
                if side_probe.is_empty() or absf(side_probe.position.y-low.y)>.001:
                    fail("Rampanın dışındaki yapısal zeminin kotu değişti.");return
            # Existing above check walks either orientation, but prove both with
            # exact heights and natural settling of the same player capsule.
            for direction in [1,-1]:
                var first:Vector3=low if direction==1 else high
                var last:Vector3=high if direction==1 else low
                if not await settle(play,first) or not await slide_towards(play,last,128):
                    fail("Karakter rampayı iki yönde yürüyemedi.");return
                for _i in 8:
                    await physics_frame
                if absf(play.walker.position.y-last.y-.84)>.04 or not play.walker.is_on_floor():
                    fail("Karakter rampadan sonra gerçek varış zeminine ulaşmadı.");return
            climbed+=1
        if play.gates.has(gate_id) and (not await settle(play,q) or not await slide_towards(play,p,102)):
            fail("Açılan hareketli kapıdan ters yönde yürünemedi.");return
        route_edges+=1
        linked[str(order([door["a"],door["b"]]))]=true

    var closed:=0
    for a in data["odalar"].size():
        for b in range(a+1,data["odalar"].size()):
            var id_a:String=data["odalar"][a]["id"]
            var id_b:String=data["odalar"][b]["id"]
            var p:Vector3=play.room_point(id_a)
            var q:Vector3=play.room_point(id_b)
            if absf(horizontal(p-q).length()-4.)>.001 or linked.has(str(order([id_a,id_b]))):
                continue
            if not await settle(play,p):
                fail("Kapalı duvar testi zemini bulamadı.");return
            if await slide_towards(play,q,76):
                fail("Bağlantısız bitişik odanın kapalı duvarı geçildi.");return
            var stop:Vector3=horizontal(play.walker.position-p)
            # Wall boundary at 2 m; a .265 m capsule and .09 m half-wall
            # depth stop it near 1.64 m instead of entering the next space.
            if stop.length()<1.56 or stop.length()>1.76:
                fail("Kapalı duvarda beklenen fiziksel duruş uzaklığı ölçülmedi.");return
            closed+=1

    var ceilings:=0
    var ceiling_nodes:Dictionary={}
    for candidate in play.find_children("*","MeshInstance3D",true,false):
        var panel:=candidate as MeshInstance3D
        var tags=panel.get_meta("extras",{})
        if tags is Dictionary and tags.get("aura_level_kind")=="tavan":
            var key:String=tags["aura_level_part"]
            if ceiling_nodes.has(key) or not panel.visible:
                fail("Tavan levhası yineleniyor veya varsayılan durumda görünmüyor.");return
            ceiling_nodes[key]=panel
    var measured:=0
    for roof in data.get("tavanlar",[]):
        var room:Vector3=play.room_point(roof["oda"])
        var soffit:=room+Vector3.UP*float(data["duvar_yuksekligi"])
        var half:=float(roof["aciklik_cm"])/200.
        var thickness:=float(data["tavan_kalinligi"])
        var cap:="tavan-"+str(roof["oda"])
        var panels:=[""] if half==0. else ["-bati","-dogu","-guney","-kuzey"]
        var probes:Array[Vector3]=[soffit]
        if half>0.:
            for direction in [Vector3.RIGHT,Vector3.LEFT,Vector3.FORWARD,Vector3.BACK]:
                probes.append(soffit+direction*(half-.009))
                probes.append(soffit+direction*(half+.009))
                probes.append(soffit+direction*1.72)
        for suffix in panels:
            if not ceiling_nodes.has(cap+suffix):
                fail("Onaylı tavanın düzenlenebilir levhası yok.");return
            var part:MeshInstance3D=ceiling_nodes[cap+suffix]
            var bound:=part.get_aabb()
            if absf(part.global_position.y+bound.position.y-soffit.y)>.001 or absf(bound.size.y-thickness)>.001:
                fail("Tavan kotu veya kalınlığı paketlenirken değişti.");return
            measured+=1
        for probe in probes:
            var sample:=ray(play,probe+Vector3.UP*(thickness+.12),probe-Vector3.UP*.075)
            var relative:Vector3=probe-soffit
            var open:bool=half>0. and maxf(absf(relative.x),absf(relative.z))<half
            if sample.is_empty()!=open or (not open and not str(sample.collider.get_meta("aura_level_solid","")).begins_with(cap)):
                fail("Gerçek tepe açıklığı veya kapalı tavan onaylı ölçüye uymuyor.");return
        ceilings+=1
    if ceiling_nodes.size()!=measured:
        fail("Yerleşim dışında ek tavan levhası bulundu.");return
    if ceilings>0:
        # Only hit the actual local keyboard action. Visibility changes must
        # not remove the same concave physics surfaces or other objects.
        play.player_input=true
        Input.action_press("aura_walk_tavan")
        for _i in 2:
            await physics_frame
        Input.action_release("aura_walk_tavan")
        await physics_frame
        if not play.roof_cutaway:
            fail("Yerel tavan kesit eylemi uygulanmadı.");return
        for panel in ceiling_nodes.values():
            if panel.visible or panel.find_children("*","CollisionShape3D",true,false).size()!=1:
                fail("Tavan kesiti çarpışma sınırını değiştirdi.");return
            var center:Vector3=panel.global_position
            var hidden_hit:=ray(play,center+Vector3.UP*.18,center-Vector3.UP*.18)
            if hidden_hit.is_empty() or hidden_hit.collider.get_parent()!=panel:
                fail("Gizlenen tavanın gerçek fizik yüzeyi korunmadı.");return
        Input.action_press("aura_walk_tavan")
        for _i in 2:
            await physics_frame
        Input.action_release("aura_walk_tavan")
        play.player_input=false
        if play.roof_cutaway:
            fail("Tavan görseli yerel tuşla geri gelmedi.");return

    var windows:=0
    var expected_panes:=0
    var normals:={"dogu":Vector3.RIGHT,"bati":Vector3.LEFT,"kuzey":Vector3.FORWARD,"guney":Vector3.BACK}
    for window in data.get("pencereler",[]):
        var room:Vector3=play.room_point(window["oda"])
        var axis:Vector3=normals[window["cephe"]]
        var flank:=Vector3(-axis.z,0,axis.x)
        var wall:=room+axis*2.
        var sill:=float(window["denizlik_cm"])/100.
        var head:=sill+float(window["yukseklik_cm"])/100.
        var half:=float(window["genislik_cm"])/200.
        var middle:=wall+Vector3.UP*(sill+head)*.5
        var token:=str(window["oda"])+"-"+str(window["cephe"])
        for suffix in ["-alt","-ust","-sol","-sag"]:
            if not seen_frames.has("pencere-cerceve-"+token+suffix):
                fail("Onaylanan pencerenin dört çerçeve parçası bulunamadı.");return
        if window["cam"]=="saydam":
            var key:="pencere-cam-"+token
            if not panes.has(key):
                fail("Onaylanan saydam pencere eksik.");return
            var glass:MeshInstance3D=panes[key]
            if glass.global_position.distance_to(middle)>.001:
                fail("Saydam cam onaylı açıklığın ortasına gelmedi.");return
            expected_panes+=1
        for direction in [-1,1]:
            var through:=middle+flank*float(direction)*(half-.009)
            var solid:=middle+flank*float(direction)*(half+.018)
            if not ray(play,through+axis*.11,through-axis*.10).is_empty() or ray(play,solid+axis*.11,solid-axis*.10).is_empty():
                fail("Gerçek pencere genişliği onaylı açıklıktan farklı.");return
        for height:float in [sill+.008,head-.008,sill-.018,head+.018]:
            var hit_at:=wall+Vector3.UP*height
            var empty:=ray(play,hit_at+axis*.11,hit_at-axis*.10).is_empty()
            if empty!=(height>sill and height<head):
                fail("Gerçek pencere yüksekliği veya denizlik uyuşmadı.");return
        if not await settle(play,room) or await slide_towards(play,room+axis*3.,76):
            fail("Karakter dış pencereyi yürüyüş geçidi olarak kullanabildi.");return
        var movement:=horizontal(play.walker.position-room).length()
        if movement<1.53 or movement>1.78:
            fail("Pencere altındaki katı dış duvar karakteri beklenen yerde durdurmadı.");return
        windows+=1
    if panes.size()!=expected_panes or seen_frames.size()!=4*windows:
        fail("Saydam cam veya çerçeve sayısı onaylı dış duvarlarla eşleşmiyor.");return

    var furniture:=0
    var corners:={"kuzeybati":Vector3(-1.215,0,-1.215),"kuzeydogu":Vector3(1.215,0,-1.215),
                  "guneybati":Vector3(-1.215,0,1.215),"guneydogu":Vector3(1.215,0,1.215)}
    for entry in adornment.get("esya",[]):
        var center:Vector3=play.room_point(entry["oda"])
        var target:Vector3=center+corners[entry["kose"]]
        var mesh:Dictionary=ray(play,target+Vector3.UP*2.30,target+Vector3.UP*.15)
        if mesh.is_empty() or not str(mesh["collider"].get_meta("aura_level_solid","")).begins_with("esya-"+str(entry["oda"])+"-"+str(entry["kose"])):
            fail("Döşeme köşesinde gerçek eşya yüzeyi bulunamadı.");return
        if furniture<4:
            if not await settle(play,center):
                fail("Döşeli oda yürüyüşe uygun değil.");return
            if await slide_towards(play,target,52):
                fail("Karakter fiziksel eşyanın içinden geçti.");return
            var walk:=horizontal(play.walker.position-center).length()
            if walk<.55 or walk>1.63:
                fail("Eşyanın duruş sınırı korunmadı.");return
        furniture+=1
    play.respawn()
    if not await settle(play,play.room_point(data["baslangic"])):
        fail("Onaylı rotanın ilk zemini eksik.");return
    # Exercise the real key-bound action path before the deterministic route
    # walk. This touches only the local, focused Godot simulation.
    play.player_input=true
    var before:Vector3=play.walker.position
    var direction:Vector3=(play.room_point(data["ornek_rota"][1])-play.room_point(data["baslangic"])).normalized()
    Input.action_press("aura_walk_ileri")
    for _step in 16:
        await physics_frame
    Input.action_release("aura_walk_ileri")
    play.player_input=false
    if horizontal(play.walker.position-before).dot(direction)<.65:
        fail("Yerel klavye yürüyüş eylemi doğru yöne ilerlemedi.");return
    for room_id in data["ornek_rota"].slice(1):
        if not await slide_towards(play,play.room_point(room_id),102):
            fail("Onaylı rota gerçek projede yürünemedi: "+str(room_id));return
    if swung!=data.get("kanatlar",{}).size():
        fail("Onaylı hareketli kapıların tümü gerçek hareketle sınanmadı.");return
    if climbed!=data.get("rampalar",{}).size():
        fail("Bütün yükselen geçitler test edilmedi.");return
    if not play.arrived:
        fail("Varış denetimi gerçek yürüyüşte tetiklenmedi.");return
    var lock_count:int=play.index.get("kilitler",{}).size()
    play.free()
    print("AURA_GODOT_OK · ",supports," zemin desteği, ",route_edges," fiziksel geçit, ",closed," kapalı ortak duvar; onaylı rota yüründü (",solids," katı yüzey).")
    print("AURA kot · ",climbed," geçitte iki yönlü fiziksel rampa yürüyüşü.")
    print("AURA kilit · ",lock_count," fiziksel duvar kumandası, gerçek kilitli rota ve oturum içi durum.")
    print("AURA kapı · ",swung," gerçek menteşe, iki kapalı temas ve açık geçiş, yerel tuşla.")
    print("AURA tavan · ",ceilings," tavan, ",measured," düzenlenebilir levha; tepe açıklıkları ve görsel kesit doğrulandı.")
    print("AURA pencere · ",windows," ölçülen açıklık, ",expected_panes," saydam cam, bütün dış pencere duvarları yürüyüşe kapalı.")
    print("AURA döşeme · ",furniture," özgün eşya; ",verified_lights," gerçek düzenlenebilir oda ışığı.")
    quit()
