"""Original left/right footwear with segmented geometry and editable ankle weights."""
from __future__ import annotations

import math

import bmesh

STYLES = ("yuruyus-botu", "atolye-ayakkabisi", "yagmur-cizmesi")
BY_WARDROBE = dict(zip(("saha-ceketi", "atolye-onlugu", "gozlem-pelerini"), STYLES, strict=True))
# Collar height, sole thickness, maximum sole width, outsole shape, PBR upper color.
DESIGN = {
    "yuruyus-botu": (.091, .019, 1.08, .95, (.102, .065, .030, 1.)),
    "atolye-ayakkabisi": (.069, .017, 1.16, 1.00, (.068, .083, .098, 1.)),
    "yagmur-cizmesi": (.132, .022, 1.00, .82, (.065, .109, .129, 1.)),
}
# Cuff opening (normalized character height): top, bottom, inside X/Y radii.
# These are shared by the separate trouser silhouette and shoe opening.
CUFF = {
    "yuruyus-botu": (.111, .049, .029, .028),
    "atolye-ayakkabisi": (.080, .047, .027, .027),
    "yagmur-cizmesi": (.154, .055, .030, .032),
}
STATIONS = ((.042,.016),(.035,.027),(.018,.032),(-.009,.030),(-.037,.032),
            (-.065,.038),(-.087,.039),(-.107,.031),(-.117,.017))
SIDES = 24


def material_set(material, style):
    _,_,_,_,color = DESIGN[style]
    upper = material("Saya · deri ve tekstil" if style != "yagmur-cizmesi" else "Saya · mat kauçuk", color)
    rubber = material("Taban · kauçuk", (.018,.020,.023,1.))
    trim = material("Biyeler · dikiş", (.42,.26,.092,1.) if style == "yuruyus-botu" else (.24,.37,.45,1.))
    toe = material("Burun · takviye", (.042,.046,.048,1.))
    for mat, rough in ((upper,.64 if style == "yuruyus-botu" else .70),(rubber,.86),(trim,.74),(toe,.76)):
        bsdf = mat.node_tree.nodes["Principled BSDF"]
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = 0.
    return upper,rubber,trim,toe


def loft(rows):
    n = len(rows[0])
    vertices = [v for row in rows for v in row]
    faces = []
    for r in range(len(rows)-1):
        for i in range(n):
            j = (i+1)%n
            faces.append((r*n+i,r*n+j,(r+1)*n+j,(r+1)*n+i))
    faces.extend((tuple(reversed(range(n))),tuple(range(len(vertices)-n,len(vertices)))))
    return vertices,faces


def combine(parts):
    vertices,faces = [],[]
    for points, polygons in parts:
        faces.extend(tuple(len(vertices)+i for i in face) for face in polygons)
        vertices.extend(points)
    return vertices,faces


def footwear(bpy, bind, height, center, side, style, materials):
    direction = 1 if side == "R" else -1
    collar,thick,width,tread,_ = DESIGN[style]
    upper,rubber,trim,toe = materials
    foot,shin = f"ayak.{side}", f"altBacak.{side}"

    def add(label, shape, mat, part, *, blended=False, fixed_to_shin=False):
        points,faces = shape
        vertices = [(center + direction*x*height, y*height, z*height) for x,y,z in points]
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata(vertices,[],faces)
        # Recompute after mirroring the left shoe's asymmetric outline.
        bm=bmesh.new()
        try:
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
            bm.to_mesh(mesh)
        finally:
            bm.free()
        mesh.update()
        weights=[]
        for _,y,z in points:
            amount = min(.91,max(0.,(z-.047)/max(.020,collar-.047)))*(.96 if y > -.034 else .27) if blended else 0.
            weights.append({shin:1.} if fixed_to_shin else {foot:1.-amount,shin:amount})
        obj=bind(bpy.data.objects.new(label,mesh),weights,mat)
        obj["aura_footwear"] = style
        obj["aura_boot_side"] = side
        obj["aura_boot_part"] = part
        return obj

    def shoe_width(y,w):
        return w*width*(1.06 if style=="yagmur-cizmesi" and y>=-.009 else 1.)

    def asym(y):
        return -.008*min(1.,max(0.,-y/.112))

    def rocker(y):
        return .006*max(0.,(-y-.070)/.047)**2 + .003*max(0.,(y-.020)/.022)**2

    angles=[i*math.tau/SIDES for i in range(SIDES)]
    sole=[]
    for y,w in STATIONS:
        z=.005+rocker(y)
        sole.append([(asym(y)+shoe_width(y,w)*math.copysign(abs(math.cos(a))**.45,math.cos(a)),
                      y,z+thick*(1.+math.copysign(abs(math.sin(a))**.30,math.sin(a)))/2)
                     for a in angles])
    add(f"Şekilli kauçuk taban.{side}",loft(sole),rubber,"sole")

    upper_rows=[]
    xhigh=(.060,collar*.87,collar,collar*.91,collar*.62,.049,.043,.035,.029)
    for (y,w),z in zip(STATIONS,xhigh,strict=True):
        base=.010+thick*.60+rocker(y)
        upper_rows.append([(asym(y)+shoe_width(y,w)*.93*math.cos(a),y,
                            base+(z-base)*((1.+math.sin(a))/2)**.80) for a in angles])
    add(f"Bileğe yumuşak geçişli saya.{side}",loft(upper_rows),upper,"upper",blended=True)

    # A true hollow collar, rather than a solid shoe cap cutting through the trousers.
    # It rides the trouser/shin frame and leaves the lower shoe free to pitch.
    top,bottom,rx,ry = CUFF[style]
    wall = .0045 if style == "yagmur-cizmesi" else .0035
    def tube(rings, label, mat, part):
        pts = [(r_x*math.cos(t), r_y*math.sin(t), z) for z,r_x,r_y in rings for t in angles]
        faces = [(a*SIDES+i,a*SIDES+(i+1)%SIDES,b*SIDES+(i+1)%SIDES,b*SIDES+i)
                 for a in range(len(rings)) for b in ((a+1)%len(rings),) for i in range(SIDES)]
        return add(f"{label}.{side}",(pts,faces),mat,part,fixed_to_shin=True)
    shaft = tube([(bottom,rx+wall*.7,ry+wall*.7),((bottom+top)/2,rx+wall,ry+wall),
                  (top,rx+wall,ry+wall),(top,rx,ry),(bottom,rx,ry)],
                 "Açık bilek koncu",upper,"shaft")
    shaft["aura_fit_top_m"] = top*height
    shaft["aura_fit_bottom_m"] = bottom*height
    shaft["aura_fit_rx_m"] = rx*height
    shaft["aura_fit_ry_m"] = ry*height
    shaft["aura_fit_center_m"] = center
    tube([(top-.006,rx+wall*1.14,ry+wall*1.14),(top+.002,rx+wall*1.24,ry+wall*1.24),
          (top+.002,rx+.001,ry+.001),(top-.006,rx+.001,ry+.001)],
         "Fitilli bilek ağzı",trim,"welt")

    def bar(x0,x1,y0,y1,z0,z1,skew=0.):
        return loft([[(x0,y0,z0),(x1,y0+skew,z0),(x1,y0+skew,z1),(x0,y0,z1)],
                     [(x0,y1,z0),(x1,y1+skew,z0),(x1,y1+skew,z1),(x0,y1,z1)]])

    pads=[]
    for j in range(7 if style=="yuruyus-botu" else 6):
        y=.026-.019*j
        for sign in (-1,1):
            x=asym(y)+sign*.018
            length=.013*tread
            z0=rocker(y)*.49
            pads.append(bar(x-.010*width,x+.010*width,y-length/2,y+length/2,z0,.009+z0,sign*.005*tread))
    add(f"Yivli dış taban.{side}",combine(pads),rubber,"tread")

    if style!="yagmur-cizmesi":
        def lace(y,z,index):
            rows=[]
            for i in range(13):
                t=i/12
                x=-.019+.038*t
                d=.004*(1. if index%2 else -1.)
                rows.append([(x,y+d*(2*t-1)+.002*math.cos(a),
                              z+.012*math.sin(math.pi*t)+.002*math.sin(a)) for a in angles[:24:3]])
            return loft(rows)
        elevations=(collar*.85,collar*.69,.046) if style=="yuruyus-botu" else (.057,.051,.041)
        add(f"Bağcık sıraları.{side}",combine(lace(y,z,i) for i,(y,z) in
            enumerate(zip((-.019,-.034,-.052),elevations,strict=True))),trim,"laces",blended=True)

    if style=="atolye-ayakkabisi":
        overlay=[]
        for (y,w),z in zip(STATIONS[-4:],(.050,.048,.042,.034),strict=True):
            z0=.021+rocker(y)
            overlay.append([(asym(y)+shoe_width(y,w)*.99*math.cos(a),y,
                             z0+(z-z0)*((1.+math.sin(a))/2)**.88) for a in angles])
        add(f"Aşınma burun takviyesi.{side}",loft(overlay),toe,"toe")


def pitch_tracks():
    # Component X follows the transverse bone axis; these are artistic toe-off poses, not IK.
    return {
        "ayak.R": ((0,0,0),(-18,0,0),(0,0,0),(11,0,0),(0,0,0)),
        "ayak.L": ((0,0,0),(11,0,0),(0,0,0),(-18,0,0),(0,0,0)),
    }
