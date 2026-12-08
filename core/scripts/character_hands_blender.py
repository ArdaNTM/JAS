"""Original, connected hand anatomy with an editable palm/finger skin."""
from __future__ import annotations


import bmesh
from mathutils import Vector

DIGITS = ("serce", "yuzuk", "orta", "isaret", "basparmak")


def hand_spec(wrist, side, height):
    """Fixed proportions in the existing rig's metre coordinate frame."""
    w = Vector(wrist)
    sign = 1 if side == "R" else -1

    def point(x, y, z):
        return w + height*Vector((sign*x, y, z))

    xs = (-.030, -.015, 0., .015, .030)
    rows = ((0., .59, .010), (-.015, .78, .012), (-.030, .96, .013),
            (-.045, 1., .011), (-.051, 1., .009))
    front = [[point(x*scale, depth, z) for x in xs] for z,scale,depth in rows]
    back = [[point(x*scale, -depth, z) for x in xs] for z,scale,depth in rows]
    profiles = (("serce", 3, .027, .011), ("yuzuk", 2, .035, .006),
                ("orta", 1, .040, -.001), ("isaret", 0, .036, -.007))
    digits = {}
    for name,i,length,flare in profiles:
        half = (xs[i]+xs[i+1])/2
        origin = point(half, 0, -.051)
        end = point(half+flare, -.004, -.051-length)
        digits[name] = (origin, origin.lerp(end,.53), end)
    origin = (front[1][0]+front[2][0]+back[1][0]+back[2][0])/4
    end = origin + height*Vector((-.029*sign, -.016, -.025))
    digits["basparmak"] = (origin, origin.lerp(end,.51), end)
    return front, back, digits


def bone_definitions(wrist, side, height):
    _, _, digits = hand_spec(wrist, side, height)
    definitions = []
    for name,(origin, joint, tip) in digits.items():
        one = f"{name}.1.{side}"
        definitions += [
            (one, f"el.{side}", origin, joint),
            (f"{name}.2.{side}", one, joint, tip),
        ]
    return definitions


def hand_mesh(bpy, binding, wrist, side, height, mat):
    front, back, digits = hand_spec(wrist, side, height)
    width, length = len(front[0]), len(front)
    n = width*length
    coords = [v for grid in (front, back) for row in grid for v in row]
    faces = []
    digits_out = []
    weights = []
    palm = f"el.{side}"
    forearm = f"onKol.{side}"

    def vertex(row, column, *, reverse=False):
        return (n if reverse else 0)+row*width+column

    for layer in (False, True):
        for row in range(length):
            mix = (.35,.12,0.,0.,0.)[row]
            weights.extend([{palm: 1.-mix, forearm: mix} for _ in range(width)])
        for row in range(length-1):
            for col in range(width-1):
                faces.append(tuple(vertex(a,b,reverse=layer) for a,b
                                   in ((row,col),(row,col+1),(row+1,col+1),(row+1,col))))
    for row in range(length-1):
        for col in (0,width-1):
            quad = (vertex(row,col), vertex(row+1,col), vertex(row+1,col,reverse=True),
                    vertex(row,col,reverse=True))
            if row == 1 and col == 0:
                digits_out.append(("basparmak", quad))
            else:
                faces.append(quad)
    for col,name in enumerate(("isaret", "orta", "yuzuk", "serce")):
        faces.append((vertex(0,col),vertex(0,col+1),vertex(0,col+1,reverse=True),
                      vertex(0,col,reverse=True)))
        row = length-1
        digits_out.append((name,(vertex(row,col),vertex(row,col+1),vertex(row,col+1,reverse=True),
                                 vertex(row,col,reverse=True))))
    for name,base in digits_out:
        origin,joint,tip = digits[name]
        direction = (tip-origin).normalized()
        first, second = f"{name}.1.{side}", f"{name}.2.{side}"
        corner_offsets = []
        for i in base:
            v = coords[i]-origin
            corner_offsets.append(v - v.dot(direction)*direction)
        prev = base
        for station,rad in ((.17,.82),(.32,.70),(.46,.79),(.55,.78),(.65,.67),(.79,.65),(.93,.54),(1.0,.37)):
            center = origin.lerp(tip,station)
            ring = []
            for v in corner_offsets:
                ring.append(len(coords))
                coords.append(center + rad*v)
                wrist_mix = max(0.,(.33-station)/.33)*.64
                distal = min(1.,max(0.,(station-.39)/.27))
                weights.append({palm: wrist_mix, first: (1.-wrist_mix)*(1.-distal),
                                second: (1.-wrist_mix)*distal})
            for i in range(4):
                j=(i+1)%4
                faces.append((prev[i],prev[j],ring[j],ring[i]))
            prev=tuple(ring)
        faces.append(prev)
    assert len(coords)==len(weights)
    label=f"Eklemli el.{side}"
    mesh = bpy.data.meshes.new(label)
    mesh.from_pydata(coords, [], faces)
    bm=bmesh.new()
    try:
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
    finally:
        bm.free()
    mesh.update()
    obj = binding(bpy.data.objects.new(label,mesh), weights, mat)
    obj["aura_hand_side"] = side
    obj["aura_digit_count"] = 5
    return obj


def grip_curves():
    still=(0.,0.,0.)
    eulers={}
    for i,name in enumerate(DIGITS):
        for level in (1,2):
            angle= (40. + 4*i if level==1 else 68. - 4*i) if i<4 else 34.
            eulers[f"{name}.{level}.R"]=(still,(angle,0.,0.),(angle,0.,0.),still)
    return eulers
