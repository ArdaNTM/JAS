"""Local apparel meshes with editable normalized skeleton weights."""
from __future__ import annotations

import math

import bpy

STYLES = ("saha-ceketi", "atolye-onlugu", "gozlem-pelerini")
LAYOUT_WARDROBE = dict(zip(("entry", "workshop", "roof"), STYLES, strict=True))
COLORS = {
    "saha-ceketi": ((.041, .11, .073, 1.), (.53, .34, .095, 1.)),
    "atolye-onlugu": ((.31, .092, .053, 1.), (.61, .32, .13, 1.)),
    "gozlem-pelerini": ((.052, .085, .21, 1.), (.26, .47, .61, 1.)),
}


def interpolated(x, x0, x1):
    t = min(1., max(0., (x-x0)/(x1-x0)))
    return t*t*(3.-2.*t)


def fabric_weights(x, z, *, shoulder=False):
    hip = 1. - interpolated(z, .475, .620)
    thigh = hip * (1.-interpolated(z, .365, .485)) * .72
    shoulder_weight = ((1.-hip) * interpolated(abs(x), .092, .206) *
                       interpolated(z, .621, .756) * .63 if shoulder else 0.)
    side = "R" if x >= 0 else "L"
    # Cross-fade both thighs near the center so the garment has no weight seam.
    right = interpolated(x, -.065, .065)
    return {"govde": 1.-hip-shoulder_weight, "kok": hip-thigh,
            "ustBacak.R": thigh*right, "ustBacak.L": thigh*(1.-right),
            f"ustKol.{side}": shoulder_weight}


def fabric_material(name, color, roughness, *, metal=0.):
    from create_deformable_character_blender import material
    item = material(name, color)
    shader = item.node_tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    return item


class Wardrobe:
    def __init__(self, collection, rig, height, shoulders, style, costume=None):
        self.collection, self.rig, self.h, self.style = collection, rig, height, style
        self.width = shoulders / 2
        primary, edge = COLORS[style]
        if costume is None:
            self.primary = fabric_material(f"Kumaş · {style}", primary, .85)
            self.edge = fabric_material(f"Dikiş ve astar · {style}", edge, .69)
        else:
            from character_costume_blender import fabrics
            self.primary,self.edge=fabrics(fabric_material,costume)
        self.metal = fabric_material("Bağlantı · mat pirinç", (.38,.26,.10,1.), .34, metal=.62)

    def shell(self, label, rows, *, mat=None, thickness=.004, shoulder=False, direction="radial"):
        """Close a cloth panel with inner skin and boundary faces, no modifiers needed for thickness."""
        n, m = len(rows), len(rows[0])
        outer = [p for row in rows for p in row]
        inner = []
        for x, y, z in outer:
            if direction == "front":
                inner.append((x, y+thickness, z))
            else:
                length = math.hypot(x, y)
                inner.append((x*(1-thickness/length), y*(1-thickness/length), z))
        count = len(outer)
        faces = []
        for r in range(n-1):
            for c in range(m-1):
                a = r*m+c
                face = (a, a+m, a+m+1, a+1)
                faces.extend((face, tuple(count+i for i in reversed(face))))
        # Outer rows run top-to-bottom, columns run left-to-right or positive angle.
        path = (list(range(m-1, -1, -1)) + [r*m for r in range(1,n)] +
                list(range((n-1)*m+1,n*m)) + [r*m+m-1 for r in range(n-2,0,-1)])
        for a,b in zip(path, path[1:]+path[:1]):
            faces.append((b,a,a+count,b+count))
        return self.mesh(label, outer+inner, faces, mat or self.primary, shoulder=shoulder)

    def mesh(self, label, vertices, faces, mat, *, shoulder=False):
        import bmesh
        mesh = bpy.data.meshes.new(label)
        mesh.from_pydata([tuple(a*self.h for a in v) for v in vertices], [], faces)
        # Recalculate coherent outward normals across the finite-thickness shell.
        bm = bmesh.new()
        try:
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
            bm.to_mesh(mesh)
        finally:
            bm.free()
        mesh.update()
        obj = bpy.data.objects.new(label, mesh)
        self.collection.objects.link(obj)
        obj.parent = self.rig
        mod = obj.modifiers.new("Kumaş · iskelet ağırlıkları", "ARMATURE")
        mod.object = self.rig
        groups = {}
        for index, (x, _, z) in enumerate(vertices):
            for name, weight in fabric_weights(x, z, shoulder=shoulder).items():
                if weight < 1e-8:
                    continue
                if name not in groups:
                    groups[name] = obj.vertex_groups.new(name=name)
                groups[name].add([index], weight, "REPLACE")
        obj.data.materials.append(mat)
        for poly in mesh.polygons:
            poly.use_smooth = True
        obj["aura_garment"] = self.style
        return obj

    def front_rectangle(self, label, z_hi, z_lo, half_width, y, *, mat, offset=0.):
        rows = [[(offset+half_width*(2*i/8-1), y+.014*(i/8-.5)**2, z)
                 for i in range(9)] for z in (z_hi, (z_hi+z_lo)/2, z_lo)]
        return self.shell(label, rows, mat=mat, direction="front")

    def coat(self):
        sections = ((.776,.60,.060),(.743,.91,.071),(.707,1.04,.082),(.664,1.08,.085),
                    (.622,1.06,.084),(.582,1.03,.080),(.544,1.09,.078),(.498,1.17,.085),
                    (.440,1.20,.093),(.422,1.12,.093))
        rows = []
        for j,(z,x,y) in enumerate(sections):
            opening = .16 + .34*interpolated(j, 5, 9)
            polar = [-math.pi/2+opening + i*(math.tau-2*opening)/48 for i in range(49)]
            rows.append([(max(.090,self.width*x)*math.cos(t), y*math.sin(t),
                          z+.012*math.cos(3*t)*interpolated(j, 7, 9)) for t in polar])
        main = self.shell("Saha ceketi · açık etek", rows, shoulder=True)
        for sign in (-1,1):
            self.front_rectangle("Ceket cep kapağı", .597, .574, .031, -.087,
                                 mat=self.edge, offset=sign*.064)
        main["aura_garment_primary"] = True

    def apron(self):
        rows = []
        for z, width, sag in ((.727,.063,.078),(.695,.071,.089),(.656,.078,.090),
                              (.613,.099,.085),(.563,.127,.080),(.514,.133,.084),
                              (.457,.133,.102),(.413,.128,.120),(.394,.113,.124)):
            rows.append([(width*(i/9-1), -sag+.019*(i/9-1)**2,
                          z+.008*math.cos((i/9-1)*math.pi)) for i in range(19)])
        main = self.shell("Atölye önlüğü · kumaş ön yüz", rows, direction="front", thickness=.007)
        main["aura_garment_primary"] = True
        for sign in (-1, 1):
            strap = []
            for t in range(17):
                theta = -math.pi/2 + t*math.pi/16
                strap.append([(sign*.050+dx, .081*math.sin(theta), .728+.053*math.cos(theta))
                              for dx in (-.009, -.003, .003, .009)])
            self.shell("Önlük omuz askısı", strap, mat=self.edge, shoulder=True)
        self.front_rectangle("Önlük · dikişli ön cep", .553, .499, .079, -.094, mat=self.edge)
        self.front_rectangle("Önlük · cep ayırıcı dikiş", .553, .503, .003, -.100, mat=self.primary)

    def cape(self):
        sections = ((.802,.047,.044),(.777,.069,.056),(.749,self.width*1.04,.079),
                    (.723,self.width*1.37,.092),(.690,self.width*1.56,.102),
                    (.654,self.width*1.66,.111))
        rows = []
        for j, (z,x,y) in enumerate(sections):
            slit = .14+.23*(j/5)**2
            polar = [-math.pi/2+slit + i*(math.tau-2*slit)/56 for i in range(57)]
            rows.append([(x*math.cos(t), y*math.sin(t),
                          z-(.036*max(0., math.sin(t))+.008*math.cos(7*t))*(j/5)**2) for t in polar])
        main = self.shell("Gözlem pelerini · dalgalı omuz", rows, shoulder=True, thickness=.006)
        main["aura_garment_primary"] = True
        cuff = [[(x*1.002,y*1.014,z+offset) for x,y,z in rows[-1]] for offset in (.016,.006)]
        self.shell("Pelerin · dokuma etek şeridi", cuff, mat=self.edge, shoulder=True)
        self.front_rectangle("Pelerin · toka", .765, .739, .023, -.081, mat=self.metal)


def add_wardrobe(collection, rig, height, shoulders, style, *, costume=None, costume_sha=None):
    wardrobe = Wardrobe(collection, rig, height, shoulders, style, costume)
    dict(zip(STYLES, (wardrobe.coat, wardrobe.apron, wardrobe.cape), strict=True))[style]()
    rig["aura_wardrobe"] = style
    if costume is not None:
        from character_costume_blender import tagged
        tagged(wardrobe,costume,costume_sha)
