"""Original stylized profile geometry for the generated humanoid rig."""
from __future__ import annotations

import hashlib
import math

import bmesh
import bpy
from mathutils import Vector

# radius of the lower jaw, overall skull width, anterior depth, and tuft style.
PROFILES = {
    "oval": (.72, 1.00, 1.00, "yan"),
    "köşeli": (.99, 1.06, .94, "kısa"),
    "ince": (.62, .90, 1.13, "katlı"),
}
PALETTE_PROFILE = {"turkuaz": "oval", "mavi": "köşeli", "kil": "ince"}
HEAD_RINGS = [
    (-.073, .16, .15), (-.069, .39, .38), (-.061, .68, .64),
    (-.050, .84, .83), (-.038, .92, .92), (-.026, .97, .97),
    (-.015, 1., 1.), (-.006, 1., 1.02), (.003, 1.01, 1.),
    (.013, 1., .99), (.024, .97, .97), (.040, .90, .90),
    (.055, .79, .78), (.065, .62, .63), (.073, .37, .39), (.076, .16, .18),
]
SIDES = 48


def gauss(x, width):
    return math.exp(-((x / width) ** 2))


def make_mesh(label, points, faces, collection, rig, mat, *, part):
    mesh = bpy.data.meshes.new(label)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(label, mesh)
    collection.objects.link(obj)
    obj.parent = rig
    armature = obj.modifiers.new("Baş kemiği", "ARMATURE")
    armature.object = rig
    obj.vertex_groups.new(name="bas").add(list(range(len(points))), 1., "REPLACE")
    obj.data.materials.append(mat)
    for polygon in mesh.polygons:
        polygon.use_smooth = len(polygon.vertices) <= 4
    obj["aura_role"] = "character-mesh"
    obj["aura_portrait_part"] = part
    return obj


def loft(rows):
    points = [point for row in rows for point in row]
    faces = []
    for row in range(len(rows) - 1):
        a = row * SIDES
        for i in range(SIDES):
            nxt = (i + 1) % SIDES
            faces.append((a+i, a+nxt, a+SIDES+nxt, a+SIDES+i))
    faces.append(tuple(reversed(range(SIDES))))
    faces.append(tuple(range(len(points)-SIDES, len(points))))
    return points, faces


def sphere(label, centre, scale, collection, rig, mat, *, part):
    mesh = bmesh.new()
    try:
        bmesh.ops.create_uvsphere(mesh, u_segments=16, v_segments=12, radius=1)
        mesh.verts.index_update()
        points = [tuple(x + s*y for x, s, y in zip(centre, scale, vert.co)) for vert in mesh.verts]
        faces = [tuple(v.index for v in face.verts) for face in mesh.faces]
    finally:
        mesh.free()
    return make_mesh(label, points, faces, collection, rig, mat, part=part)


def portrait_traits(asset_id):
    """Stable independent bounded shape traits; no appearance inference from names."""
    if asset_id is None:
        return (0.,) * 7
    digest = hashlib.sha256(("aura-portrait-v1:" + asset_id).encode("utf-8")).digest()
    return tuple((byte / 127.5) - 1. for byte in digest[:7])


def add_portrait(collection, rig, height, profile, *, asset_id=None, recipe=None, recipe_sha=None, dialogue=False, iris_craft=False, eye_gaze=False, brow_expression=False, lid_expression=False, face_craft=False):
    from create_deformable_character_blender import material

    from character_face_detail_blender import (Details, fitted_front, hair_shell, linked_neck,
        NOSE_FIELD, NOSE_PROFILE, nose_delta, nose_rings)
    if recipe:
        from story_portrait_plan import FACES, HAIR, linear
        profile=FACES[recipe["yuz"]]
    jaw, breadth, depth, cut = PROFILES[profile]
    if recipe:cut=HAIR[recipe["sac"]]
    traits=portrait_traits(asset_id)
    jaw_trait, skull_trait, bridge_trait, cheek_trait, eye_trait, ear_trait, crown_trait = traits
    jaw *= 1. + .11 * jaw_trait
    breadth *= 1. + .055 * skull_trait
    depth *= 1. + .055 * bridge_trait
    cheeks = .008 * (1. + .30 * cheek_trait)
    eye_spacing = .024 * breadth * (1. + .085 * eye_trait)
    ears = 1. + .12 * ear_trait
    face_old = next(obj for obj in collection.objects if obj.name == "Yüz")
    skin = face_old.data.materials[0]
    for obj in list(collection.objects):
        if obj.name in {"Yüz", "Göz.L", "Göz.R", "Boyun"}:
            mesh = obj.data
            bpy.data.objects.remove(obj, do_unlink=True)
            if mesh.users == 0:
                bpy.data.meshes.remove(mesh)
    hair_color = {"yan": (.080, .036, .020, 1), "kısa": (.035, .031, .028, 1),
                  "katlı": (.14, .061, .030, 1)}[cut]
    hair = material("Saç · mat lif",linear(recipe["sac_rengi"]) if recipe else hair_color)
    shader = hair.node_tree.nodes["Principled BSDF"]
    shader.inputs["Metallic"].default_value = 0.
    shader.inputs["Roughness"].default_value = .73
    z0 = .922
    angles = [i * math.tau / SIDES for i in range(SIDES)]

    def metre(x, y, z):
        return (x*height, y*height, (z+z0)*height)

    rows = []
    for z, rx, ry in (nose_rings(HEAD_RINGS) if face_craft else HEAD_RINGS):
        lower = gauss(z+.055, .026)
        row = []
        for t in angles:
            x = .061 * breadth * rx * (1.-(1.-jaw)*lower) * math.cos(t)
            front = max(0., -math.sin(t))
            y = .054 * depth * ry * math.sin(t)
            cheek = gauss(abs(x)-.038, .017) * gauss(z+.013, .021) * front**3
            eye = gauss(abs(x)-eye_spacing, .017) * gauss(z-.009, .013) * front**4
            nose = gauss(x, .014) * gauss(z+.004, .022) * front**7
            y += -cheeks*cheek + .006*eye - (.025 + .006 * bridge_trait)*nose
            if face_craft:
                y+=nose_delta(x,z,front,bridge_trait)
            row.append(metre(x, y, z))
        rows.append(row)
    points, faces = loft(rows)
    face_anchors=points
    skin_work=None
    if face_craft:
        from character_lower_face_craft import sculpt
        # The established face rows remain the exact fitting reference for
        # the authored mouth, lids and independent ears. These shallow bands
        # stay outside their physical regions on the editable skin itself.
        points,profile_data,form_samples=sculpt(points,height,z0,traits)
        # Blender stores mesh coordinates as float32. Match the exact
        # historical pigment/expression inputs outside the local edit.
        skin_work=(profile_data,form_samples,tuple(tuple(Vector(p)) for p in face_anchors))
    face = make_mesh("Yüz · çene, yanak ve burun", points, faces, collection, rig, skin, part="face")
    face.shape_key_add(name="Temel")
    smile = face.shape_key_add(name="Gülümseme")
    for idx, (x, y, z) in enumerate(face_anchors):
        u, v, w = x/height, y/height, z/height-z0
        if v < -.029 and abs(u) < .045 and abs(w+.032) < .029:
            influence = gauss(abs(u)-.022, .012) * gauss(w+.032, .014)
            smile.data[idx].co.z += .007 * height * influence
            smile.data[idx].co.y -= .004 * height * influence

    if face_craft:
        from story_character_face_craft import add_face_craft
        add_face_craft(face,rig,height,z0,skin,skin_work=skin_work)
        face[NOSE_FIELD]=NOSE_PROFILE

    # Hair starts with a swept forehead/back hairline, then closed upper loft rings.
    craft=recipe if recipe and "sac_dokusu" in recipe else None
    if craft:
        from character_haircraft_blender import MATERIAL_PROFILES, haircraft, sculpt_scalp
    if face_craft:
        from character_ear_craft import ear_hair_clearance
    hair_rows = []
    for row in range(10):
        f = row/9
        ring = []
        for t in angles:
            front = max(0., -math.sin(t))
            mx = math.sin(2*t)
            edge = -.029 + .087 * front**1.8
            if cut == "yan":
                edge += .012 * math.cos(t) * front
                crown, side = .087, .016
            elif cut == "katlı":
                edge -= .021 * abs(math.cos(t)) + .005 * (1.+mx)
                crown, side = .105, -.014
            else:
                edge += .008
                crown, side = .079, 0.
            edge += .004 * crown_trait * math.cos(t) * front
            crown += .009 * crown_trait
            latitude = f * 1.43
            r = math.cos(latitude) * (1. + .085 * math.sin(math.pi*f))
            swept = side * math.sin(math.pi*f/2)
            p=(swept+.064*breadth*r*math.cos(t),.058*depth*r*math.sin(t),edge+(crown-edge)*math.sin(latitude))
            if craft:p=sculpt_scalp(f,t,edge,crown,side,r,breadth,depth,craft)
            if face_craft:p=ear_hair_clearance(p,ears)
            ring.append(metre(*p))
        hair_rows.append(ring)
    attached=False
    styled_locks=None
    if face_craft:
        from character_hair_attachment import (
            APPLIED, PRESERVED, GEOMETRY_LIMIT, REASON, PROFILE as HAIR_ATTACHMENT, STATUS, TAG as HAIR_ATTACHMENT_TAG,
            HairAttachmentLimit, Surface, fit_outer_rows,
        )
        actual_skin=Surface(face.data)
        try:
            candidate=fit_outer_rows(hair_rows,height,actual_skin)
            # Finish all fit validation on a temporary actual Blender mesh:
            # do not commit a partly fitted cap if any strand cannot seat.
            sampled=bpy.data.meshes.new("Geçici saç yerleşimi")
            try:
                points,faces=hair_shell(candidate,height)
                sampled.from_pydata(points,[],faces)
                sampled.update()
                styled_locks=haircraft(candidate,height,craft,fitted=(Surface(sampled,exterior_vertices=len(points)//2),actual_skin))
            finally:
                bpy.data.meshes.remove(sampled)
            hair_rows=candidate
            attached=True
        except HairAttachmentLimit as reason:
            rig[REASON]=GEOMETRY_LIMIT
            print(f"Saç yerleşimi ({asset_id}): Onaylı kaynak saç korundu. {reason}")
        rig[STATUS]=APPLIED if attached else PRESERVED
    hair_obj = make_mesh("Saç · şekillendirilmiş katman", *hair_shell(hair_rows,height), collection, rig, hair, part="hair")
    hair_obj["aura_hair_style"] = cut
    if attached:
        hair_obj[HAIR_ATTACHMENT_TAG]=rig[HAIR_ATTACHMENT_TAG]=HAIR_ATTACHMENT
    if craft:
        root=tuple(hair.diffuse_color)
        tones=[]
        for tag,rough,mult in MATERIAL_PROFILES:
            pigment=tuple(min(1.,c*mult) for c in root[:3])+(1.,)
            sample=material("Saç tutamı · "+tag,pigment)
            shader=sample.node_tree.nodes["Principled BSDF"]
            shader.inputs["Metallic"].default_value=0.
            shader.inputs["Roughness"].default_value=rough
            tones.append(sample)
        if styled_locks is None:styled_locks=haircraft(hair_rows,height,craft)
        for zone,tone,points,faces,count in styled_locks:
            tuft=make_mesh(f"Saç tutamları · {zone} · {tone+1}",points,faces,collection,rig,tones[tone],part="hair-lock")
            tuft["aura_haircraft_zone"]=zone
            tuft["aura_haircraft_tone"]=tone
            tuft["aura_haircraft_count"]=count
            if attached:
                tuft[HAIR_ATTACHMENT_TAG]=HAIR_ATTACHMENT
        rig["aura_haircraft_texture"]=craft["sac_dokusu"]
        rig["aura_haircraft_part"]=craft["sac_ayrimi"]
        rig["aura_haircraft_volume"]=craft["sac_hacmi"]


    def part_mesh(label, points, faces, mat, kind):
        return make_mesh(label,points,faces,collection,rig,mat,part=kind)
    def anatomy_sphere(label, center, radii, mat, kind, side):
        obj=sphere(label,metre(*center),tuple(r*height for r in radii),collection,rig,mat,part=kind)
        obj["aura_face_side"]=side
        return obj
    def normalized(co):
        return co[0]/height,co[1]/height,co[2]/height-z0
    details=Details(part_mesh,anatomy_sphere,metre,fitted_front(rows,height,z0),material,skin,hair,profile,traits,recipe,dialogue,asset_id if iris_craft else None,eye_gaze,brow_expression,lid_expression,normalizer=normalized)
    brow_front=None
    if face_craft and brow_expression:
        from character_brow_craft import native_forehead
        brow_front=native_forehead(face,height,z0)
    smile_surface=None
    lid_front=None
    if face_craft:
        from character_smile_attachment import native_smile_surface
        smile_surface=native_smile_surface(face,height,z0)
        if lid_expression:lid_front=smile_surface.neutral
    details.add(breadth,eye_spacing,ears,ear_craft=face_craft,brow_front=brow_front,smile_surface=smile_surface,lid_front=lid_front)
    if face_craft:
        from character_ear_craft import PROFILE, TAG
        rig[TAG]=PROFILE
    linked_neck(height,skin,part_mesh,craft_traits=traits if face_craft else None)
    rig["aura_portrait_topology"]="fitted-face-2"
    if iris_craft:rig["aura_iris_detail"]="radial-pigment-1"
    if eye_gaze:
        from story_character_gaze import GAZE_PROFILE
        rig["aura_eye_gaze"]=GAZE_PROFILE
    if brow_expression:
        from story_character_brows import BROW_PROFILE
        rig["aura_brow_expression"]=BROW_PROFILE
    if lid_expression:
        from story_character_lids import LID_PROFILE
        rig["aura_lid_expression"]=LID_PROFILE
    if recipe:
        rig["aura_authored_portrait_sha256"]=recipe_sha
        rig["aura_authored_portrait_face"]=recipe["yuz"]
        rig["aura_authored_portrait_hair"]=recipe["sac"]
        rig["aura_authored_portrait_brow"]=recipe["kas"]
    rig["aura_portrait_profile"] = profile
    # Actual geometry carries the variation; these are the editable provenance values.
    if asset_id is not None:
        rig["aura_portrait_traits_v1"] = list(portrait_traits(asset_id))

    # The render camera remains editable; portrait changes do not affect game exports.
    camera = bpy.context.scene.camera
    if camera:
        camera.location = (height*.81, -height*2.35, height*1.02)
        camera.rotation_euler = (Vector((0, 0, height*.58)) - camera.location).to_track_quat("-Z", "Y").to_euler()
