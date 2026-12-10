extends RefCounted
## Matched portrait regions derived only from the already loaded approved mesh.
## This helper never opens a resource, renders a file, or owns the pose journal.
const SETS:Dictionary={
    "yuz":["eyeBlinkLeft","eyeBlinkRight","mouthSmileLeft","mouthSmileRight","cheekSquintLeft","cheekSquintRight"],
    "goz":["eyeBlinkLeft","eyeBlinkRight"],
    "agiz":["mouthSmileLeft","mouthSmileRight"],
}
const MIN_HEIGHT:Dictionary={"yuz":.30,"goz":.16,"agiz":.14}
const CENTRE_LIFT:Dictionary={"yuz":.016,"goz":0.,"agiz":0.}
const MAX_WEIGHT:=.45
const MARGIN:=1.22
const WIDTH_FLOOR:=.08
const CAP_SAMPLES:=15000
const APPRECIABLE_SQUARE:=.00000025

# Oral and eye framing has its own authored witnesses. A smile influences
# cheeks too, so selecting its entire vertex cloud alone can produce an
# "ağız" view at almost the same scale as the whole face.
func landmarks(actor:Node3D)->Dictionary:
    var allowed:=["_teeth_base","_tongue01","_high-poly"]
    var found:Dictionary={}
    for candidate in actor.find_children("*","MeshInstance3D",true,false):
        var mesh:=candidate as MeshInstance3D
        var name:=mesh.mesh.resource_name
        if allowed.has(name):
            if found.has(name):
                return {}
            found[name]=mesh.global_transform*mesh.get_aabb()
    if found.size()!=allowed.size():
        return {}
    var mouth:AABB=found["_teeth_base"].merge(found["_tongue01"])
    var eyes:AABB=found["_high-poly"]
    # The front of the oral hull is visible during this review; the model's
    # deep throat does not select a front-mouth shot. Teeth and tongue stay
    # part of the one rendered actor regardless of framing.
    var oral_front:=mouth.get_center().z+.006
    var lip_gate:=mouth.grow(.012)
    lip_gate.size.z=lip_gate.end.z-oral_front
    lip_gate.position.z=oral_front
    if lip_gate.size.length()>.16 or eyes.size.length()>.16:
        return {}
    return {"agiz":lip_gate,"goz":eyes.grow(.016)}

func prepare(body:MeshInstance3D,actor:Node3D,slots:Dictionary)->Dictionary:
    var output:Dictionary={}
    var mesh:=body.mesh as ArrayMesh
    if mesh==null or slots.size()!=7:
        return {}
    var frame:=body.global_transform
    var relative:=mesh.blend_shape_mode==Mesh.BLEND_SHAPE_MODE_RELATIVE
    var support:=landmarks(actor)
    if support.is_empty():
        return {}
    for zone in SETS:
        var name_set:Array=SETS[zone]
        var region:=AABB()
        var neutral:=AABB()
        var count:=0
        for surface in mesh.get_surface_count():
            var positions:PackedVector3Array=mesh.surface_get_arrays(surface)[Mesh.ARRAY_VERTEX]
            var shapes:Array=mesh.surface_get_blend_shape_arrays(surface)
            if shapes.size()!=slots.size() or positions.size()>CAP_SAMPLES:
                return {}
            var clouds:Array[PackedVector3Array]=[]
            for index in slots.size():
                var path:PackedVector3Array=shapes[index][Mesh.ARRAY_VERTEX]
                if path.size()!=positions.size():
                    return {}
                clouds.append(path)
            for i in positions.size():
                var local:=positions[i]
                var hit:=false
                for wanted in name_set:
                    if not slots.has(wanted):
                        return {}
                    var d:=clouds[slots[wanted]][i]
                    if not relative:
                        d-=local
                    if d.length_squared()>=APPRECIABLE_SQUARE:
                        hit=true
                if not hit:
                    continue
                var at:=frame*local
                if not at.is_finite():
                    return {}
                if support.has(zone) and not (support[zone] as AABB).has_point(at):
                    continue
                # Orthographic bounds cover all reviewed weights in 0..45%.
                # For each world axis sum only deltas that can extend that axis.
                # This encloses combinations, including antagonistic targets.
                var lo:=at
                var hi:=at
                for index in clouds.size():
                    var delta:=clouds[index][i]
                    if not relative:
                        delta-=local
                    delta=frame.basis*delta*MAX_WEIGHT
                    if not delta.is_finite():
                        return {}
                    lo+=Vector3(minf(delta.x,0.),minf(delta.y,0.),minf(delta.z,0.))
                    hi+=Vector3(maxf(delta.x,0.),maxf(delta.y,0.),maxf(delta.z,0.))
                neutral=neutral.expand(at) if count else AABB(at,Vector3.ZERO)
                region=region.expand(lo).expand(hi) if count else AABB(lo,hi-lo)
                count+=1
                if count>CAP_SAMPLES:
                    return {}
        if count<30 or region.size.x<.025 or region.size.y<.014 or region.size.length()>0.6:
            return {}
        output[zone]={"bolge":region,"notr_bolge":neutral,"referans_kose":count}
    if not valid_order(output):
        return {}
    return output

func valid_order(zones:Dictionary)->bool:
    if zones.size()!=3:
        return false
    var portrait:AABB=zones["yuz"]["notr_bolge"]
    var eyes:AABB=zones["goz"]["notr_bolge"]
    var mouth:AABB=zones["agiz"]["notr_bolge"]
    return eyes.get_center().y>mouth.get_center().y+.035 and portrait.encloses(eyes) and portrait.encloses(mouth)

func frame_pair(zone:String,zones:Dictionary,straight:Camera3D,quarter:Camera3D)->bool:
    if not zones.has(zone) or straight==quarter:
        return false
    var region:AABB=zones[zone]["bolge"]
    var center:=region.get_center()+Vector3(0.,CENTRE_LIFT[zone],0.)
    orient(straight,center,0.)
    orient(quarter,center,-36.)
    var scale:=maxf(required_height(region,center,straight),required_height(region,center,quarter))
    scale=maxf(scale*MARGIN,MIN_HEIGHT[zone])
    if not is_finite(scale) or scale>4.0:
        return false
    for lens in [straight,quarter]:
        lens.keep_aspect=Camera3D.KEEP_HEIGHT
        lens.size=scale
    return true

func orient(lens:Camera3D,center:Vector3,angle:float)->void:
    var heading:=deg_to_rad(angle)
    var incline:=deg_to_rad(6.)
    var vector:=Vector3(sin(heading)*cos(incline),sin(incline),cos(heading)*cos(incline))
    lens.position=center+vector*1.35
    lens.look_at(center)

func required_height(region:AABB,pivot:Vector3,lens:Camera3D)->float:
    var frame:=lens.global_transform.basis
    var size:=lens.get_viewport().get_visible_rect().size
    if size.y<=0. or size.x<=0.:
        return INF
    var ratio:=maxf(size.x/size.y,WIDTH_FLOOR)
    var requirement:=0.
    for index in 8:
        var delta:=region.get_endpoint(index)-pivot
        requirement=maxf(requirement,absf(delta.dot(frame.y))*2.)
        requirement=maxf(requirement,absf(delta.dot(frame.x))*2./ratio)
    return requirement

func projection(region:AABB,lens:Camera3D)->Array:
    var screen:Array=[]
    var size:=lens.get_viewport().get_visible_rect().size
    if size.y<=0. or size.x<=0.:
        return []
    for i in 8:
        var marker:=region.get_endpoint(i)
        if lens.is_position_behind(marker):
            return []
        var point:=lens.unproject_position(marker)/size
        if not point.is_finite() or point.x<=0. or point.y<=0. or point.x>=1. or point.y>=1.:
            return []
        screen.append([point.x,point.y])
    return screen
