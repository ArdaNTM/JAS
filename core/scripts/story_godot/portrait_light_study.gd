extends Node3D
## A short-lived, face-only rig. Ordinary scene lights, built meshes, materials,
## current morph weights, other actors and saved resources remain unchanged.
const REVIEW_LAYER := 19
const REVIEW_MASK := 1 << REVIEW_LAYER
const PARTS := ["face","lip-seam","lip-upper","lip-lower","ear","iris","brow","eye","eyelid","lid","neck","hair-lock","hair","hairline"]

const PROFILES := [
    {"name":"Sahnenin ışığı", "offsets":[], "energy":[], "colors":[]},
    {"name":"Yumuşak stüdyo",
        "offsets":[Vector3(-1.85,1.30,2.1),Vector3(1.05,.11,1.67),Vector3(.32,1.10,-1.62)],
        "energy":[1.10,.66,.48],"colors":[Color("#fff0dc"),Color("#e8f0ff"),Color("#dce8f9")]},
    {"name":"Sol yandan ışık",
        "offsets":[Vector3(-2.33,.81,1.1),Vector3(1.27,.18,.89),Vector3(.23,1.14,-1.47)],
        "energy":[1.38,.22,.40],"colors":[Color("#ffead1"),Color("#e4edff"),Color("#ecf5ff")]},
    {"name":"Sağ yandan ışık",
        "offsets":[Vector3(2.33,.81,1.1),Vector3(-1.27,.18,.89),Vector3(-.23,1.14,-1.47)],
        "energy":[1.38,.22,.40],"colors":[Color("#ffead1"),Color("#e4edff"),Color("#ecf5ff")]},
    {"name":"Kenar ve siluet",
        "offsets":[Vector3(-.30,1.01,1.09),Vector3(.98,.37,.53),Vector3(.78,1.35,-1.83)],
        "energy":[.25,.18,1.49],"colors":[Color("#faffff"),Color("#d6e5ff"),Color("#ffe4c5")]},
]
var _selected: Dictionary = {}
var _sources: Array[OmniLight3D] = []
var _face_position := Vector3.ZERO
var _face_scale := .18
var _profile := 0
var _strength := 1.
var _neutral := false
var _face: MeshInstance3D
var _baseline_material: Material
var _surface_mode := 0

static func profiles() -> Array[String]:
    var result: Array[String] = []
    for mode in PROFILES:
        result.append(mode["name"])
    return result

func _enter_tree() -> void:
    name = "GeciciPortreIsiklari"

func _exit_tree() -> void:
    restore_surface()
    _restore_masks()

func _restore_masks() -> void:
    for pointer in _selected.values():
        var mesh: MeshInstance3D = pointer.get_ref()
        if is_instance_valid(mesh):
            mesh.layers = mesh.layers & ~REVIEW_MASK
    _selected.clear()

func detach() -> void:
    restore_surface()
    _restore_masks()
    for lamp in _sources:
        lamp.visible=false
        lamp.light_energy=0.
    if get_parent():
        get_parent().remove_child(self)
    # Removing the node runs its exit callbacks immediately; Godot may still
    # hold a lock on the object while this signal chain returns.
    queue_free()

static func _portrait_mesh(node: MeshInstance3D) -> bool:
    if node.mesh == null:
        return false
    var extra = node.get_meta("extras",{})
    if not extra is Dictionary:
        return false
    return (extra.get("aura_portrait_part") in PARTS or extra.has("aura_dialogue_part")
        or (extra.has("aura_face_side") and extra.get("aura_portrait_part","")!=""))

static func _mask_is_reserved(root_node: Node) -> bool:
    for item in root_node.find_children("*","VisualInstance3D",true,false):
        var shape := item as VisualInstance3D
        if shape and (shape.layers & REVIEW_MASK) != 0:
            return true
    return false

func bind(actor: Node3D, face: MeshInstance3D) -> bool:
    if (get_parent()!=null or not is_instance_valid(actor) or not is_instance_valid(face)
        or not actor.is_inside_tree() or not actor.is_ancestor_of(face)):
        return false
    var scene := actor.get_tree().root
    if _mask_is_reserved(scene):
        return false
    var bounds := actor.global_transform.affine_inverse() * (face.global_transform * face.get_aabb())
    if not bounds.has_volume() or not bounds.get_center().is_finite() or not bounds.size.is_finite():
        return false
    _face_position=bounds.get_center()
    _face=face
    _baseline_material=face.material_override
    _face_scale=clampf(maxf(bounds.size.x, bounds.size.y), .13, .32)
    var selected: Array[MeshInstance3D] = []
    for node in actor.find_children("*","MeshInstance3D",true,false):
        var mesh := node as MeshInstance3D
        if _portrait_mesh(mesh):
            selected.append(mesh)
    if not selected.has(face):
        return false
    actor.add_child(self)
    for mesh in selected:
        _selected[mesh.get_instance_id()]=weakref(mesh)
        mesh.layers=mesh.layers | REVIEW_MASK
    for label in ["Ana ışık","Dolgu ışığı","Kenar ışığı"]:
        var lamp := OmniLight3D.new()
        lamp.name=label
        # The close-up camera filters VisualInstance layers independently
        # of the affectable-mesh cull mask on each artist light.
        lamp.layers=REVIEW_MASK
        lamp.light_cull_mask=REVIEW_MASK
        lamp.shadow_enabled=false
        lamp.omni_range=_face_scale*5.
        lamp.omni_attenuation=1.18
        add_child(lamp)
        _sources.append(lamp)
    refresh()
    return true

func focus_mesh(target: MeshInstance3D, close_profile: bool) -> bool:
    var actor:=get_parent() as Node3D
    if not is_instance_valid(target) or not is_instance_valid(actor) or not _selected.has(target.get_instance_id()):
        return false
    var bounds:=actor.global_transform.affine_inverse() * (target.global_transform * target.get_aabb())
    if not bounds.has_volume() or not bounds.get_center().is_finite() or not bounds.size.is_finite():
        return false
    if target!=_face:
        # An inspection mode can follow the framing, but the prior artist
        # material must be restored before it leaves the previous mesh.
        var observed:=_surface_mode
        restore_surface()
        _face=target
        _baseline_material=target.material_override
        if not set_surface(observed):
            set_surface(0)
    _face_position=bounds.get_center()
    var extent:=maxf(bounds.size.x,bounds.size.y)
    _face_scale=clampf(extent,.055,.16) if close_profile else clampf(extent,.13,.32)
    for lamp in _sources:
        lamp.omni_range=_face_scale*5.
    refresh()
    return true

func configure(profile:int,strength:float,neutral:bool) -> bool:
    if profile<0 or profile>=PROFILES.size() or not is_finite(strength) or _sources.size()!=3:
        return false
    _profile=profile
    _strength=clampf(strength,0.,1.4)
    _neutral=neutral
    refresh()
    return true

func refresh() -> void:
    if _sources.size()!=3:
        return
    var item:Dictionary=PROFILES[_profile]
    var active:=_profile>0 and _strength>.0 and not _neutral
    for j in _sources.size():
        var lamp:=_sources[j]
        lamp.visible=active
        lamp.light_energy=0.
        if active:
            lamp.position=_face_position+item["offsets"][j]*_face_scale
            lamp.light_color=item["colors"][j]
            lamp.light_energy=float(item["energy"][j])*_strength

func camera_layer(actor:Node3D) -> int:
    if (get_parent()!=actor or not is_instance_valid(_face)
        or not (actor.is_ancestor_of(_face)) or not _selected.has(_face.get_instance_id())
        or (_face.layers & REVIEW_MASK)==0):
        return 0
    return REVIEW_MASK

func has_paint() -> bool:
    if not is_instance_valid(_face) or _face.mesh==null or _face.mesh.get_surface_count()==0:
        return false
    var colors: Variant=_face.mesh.surface_get_arrays(0)[Mesh.ARRAY_COLOR]
    return colors is PackedColorArray and not colors.is_empty()

func restore_surface() -> void:
    if _surface_mode>0 and is_instance_valid(_face):
        _face.material_override=_baseline_material
    _surface_mode=0

func set_surface(mode: int) -> bool:
    if mode<0 or mode>2 or not is_instance_valid(_face) or (mode==2 and not has_paint()):
        return false
    if mode==0:
        restore_surface()
        return true
    if _surface_mode==mode:
        return true
    # Surface overrides are fresh local resources: no authored material,
    # texture, skin binding, or geometry is modified or reused for editing.
    var display:=StandardMaterial3D.new()
    if mode==1:
        display.albedo_color=Color("#b8c0cc")
        display.roughness=.82
    else:
        display.albedo_color=Color.WHITE
        display.vertex_color_use_as_albedo=true
        display.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED
    _face.material_override=display
    _surface_mode=mode
    return true

func state() -> Dictionary:
    return {"profil":_profile,"guc":_strength,"nötr":_neutral,"ağlar":_selected.size(),"kaynaklar":_sources.size(),"yüzey":_surface_mode}
