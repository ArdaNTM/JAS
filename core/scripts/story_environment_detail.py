"""Opt-in local environment art pass for the reviewed story Blender layouts.

All dimensions, materials and UVs are generated from source-controlled recipes.
There is no image fetch, procedural shader dependency at runtime, or search path
for user-supplied scripts. Texture images are packed into the .blend and GLB.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
import random


@dataclass(frozen=True)
class Surface:
    label: str
    salt: int
    base: tuple[float, float, float]
    rough: float
    metal: float
    weave: str


SURFACES = {
    "stone": Surface("Yıpranmış taş", 37, (.24, .26, .27), .92, .0, "stone"),
    "brick": Surface("Tuğla ve harç", 51, (.28, .095, .052), .89, .0, "brick"),
    "timber": Surface("Ahşap damarları", 73, (.29, .14, .065), .75, .0, "timber"),
    "steel": Surface("Fırçalı metal", 89, (.17, .20, .22), .45, .68, "steel"),
    "earth": Surface("Saksı toprağı", 41, (.13, .072, .043), .97, .0, "stone"),
    "foliage": Surface("Yaprak damarları", 43, (.08, .23, .056), .78, .0, "leaf"),
    "signal": Surface("Sarı yol işareti", 67, (.58, .34, .051), .78, .0, "mark"),
    "enamel": Surface("Lacivert seramik", 23, (.035, .13, .21), .52, .12, "steel"),
    "paper": Surface("Dokulu kâğıt", 29, (.65, .49, .30), .88, .0, "stone"),
}

# Light is baked into the authoring view only; there are no runtime probes.
LIGHT_PROFILES = {
    "entry": ((.76, .86, 1.), (1., .78, .53)),
    "workshop": ((.81, .89, 1.), (1., .74, .49)),
    "roof": ((.68, .84, 1.), (1., .85, .67)),
}

# Twelve bricks per texture horizontally. Every recipe wraps at texture
# boundaries so ordinary glTF repeat sampling does not create a hard frame.
TEXTURE_EDGE = 96
MIN_TEXTURE_EDGE, MAX_TEXTURE_EDGE = 32, 256
MIN_UV_TILE_METRES = .25
MAX_ADDONS = 112


def clamp(value, lo=0.0, hi=1.0):
    return min(hi, max(lo, value))


def sigmoid_edge(distance, width):
    """Eases the narrow painted/physical edge without requiring a GPU shader."""
    scale = clamp(distance / width)
    return scale * scale * (3 - 2 * scale)


def surface_pixels(surface: Surface, edge: int = TEXTURE_EDGE):
    """Exact seeded float pixels in scene-linear values; no Python hash seed."""
    if type(edge) is not int or not MIN_TEXTURE_EDGE <= edge <= MAX_TEXTURE_EDGE:
        raise ValueError("Doku çözünürlüğü desteklenen sınırın dışında.")
    rng = random.Random(surface.salt)
    pixels = []
    tau = math.tau
    for iy in range(edge):
        y = (iy + .5) / edge
        for ix in range(edge):
            x = (ix + .5) / edge
            dust = rng.uniform(-.035, .035)
            wave = math.sin(tau * (4 * x + 3 * y)) * .015 + math.cos(tau * 11 * (x - y)) * .012
            color = surface.base
            if surface.weave == "brick":
                row = int(y * 8)
                across = (x * 12 + .5 * (row % 2)) % 1
                vertical = y * 8 % 1
                edge_distance = min(across, 1-across, vertical, 1-vertical)
                edge_blend = sigmoid_edge(edge_distance - .032, .040)
                variation = .88 + .18 * math.sin(tau * (int((x*12 + .5*(row % 2)) % 12) / 12 + row / 8))
                color = tuple(.21 * (1-edge_blend) + edge_blend * channel * variation for channel in color)
            elif surface.weave == "timber":
                grain = math.sin(tau * (17 * y + .24 * math.sin(tau * 3 * x)))
                grain += .48 * math.sin(tau * (39 * y + .35 * math.cos(tau * 2 * x)))
                color = tuple(channel * (.91 + grain * .10) for channel in color)
            elif surface.weave == "leaf":
                stem = 1 - sigmoid_edge(abs(y - .5), .035)
                veins = (1 - sigmoid_edge(abs(math.sin(tau*(5*x+3*abs(y-.5)))), .22)) * .45
                color = tuple(channel * (.79 + .50 * (stem + veins)) for channel in color)
            elif surface.weave == "steel":
                streak = math.sin(tau * 39 * y) * .064 + math.sin(tau * (5*x+13*y)) * .027
                color = tuple(channel * (.9 + streak) for channel in color)
            elif surface.weave == "mark":
                scratches = max(0., math.cos(tau * (19*x + 5*y))) ** 14
                color = tuple(channel * (1 - .27 * scratches) for channel in color)
            else:
                tile_x, tile_y = (x*5) % 1, (y*5) % 1
                gap = min(tile_x,1-tile_x,tile_y,1-tile_y)
                grout = 1 - sigmoid_edge(gap, .040)
                patch = .93 + .07 * math.sin(tau * (3*x+4*y))
                color = tuple(channel * patch * (1-.34*grout) for channel in color)
            pixels.extend([clamp(channel + (dust+wave) * (.6 + .4 * channel)) for channel in color])
            pixels.append(1.)
    return pixels


def make_packed_surface(spec: Surface):
    import bpy
    material = bpy.data.materials.new(spec.label)
    material.use_nodes = True
    material.diffuse_color = (*spec.base, 1.)
    material.roughness, material.metallic = spec.rough, spec.metal
    nodes = material.node_tree.nodes
    principled = nodes.get("Principled BSDF")
    principled.inputs["Roughness"].default_value = spec.rough
    principled.inputs["Metallic"].default_value = spec.metal
    image = bpy.data.images.new(spec.label + " · yerel doku", TEXTURE_EDGE, TEXTURE_EDGE, alpha=False)
    image.colorspace_settings.name = "sRGB"
    image.pixels.foreach_set(surface_pixels(spec))
    image.update()
    image.pack()
    texture = nodes.new("ShaderNodeTexImage")
    texture.name = "AURA Yerel Doku"
    texture.image = image
    texture.extension = "REPEAT"
    uv = nodes.new("ShaderNodeUVMap")
    uv.uv_map = "AURA UV"
    material.node_tree.links.new(uv.outputs["UV"], texture.inputs["Vector"])
    material.node_tree.links.new(texture.outputs["Color"], principled.inputs["Base Color"])
    material["aura_texture_origin"] = "yerel-deterministik-v1"
    return material


def add_metric_uv(obj, tile_metres: float = 1.):
    """Planar per face, UV units follow metres, and opposite sides tile."""
    if not math.isfinite(tile_metres) or tile_metres < MIN_UV_TILE_METRES:
        raise ValueError("Doku ölçeği güvenli aralığın dışında.")
    mesh = obj.data
    uv = mesh.uv_layers.get("AURA UV") or mesh.uv_layers.new(name="AURA UV")
    mesh.update()
    for face in mesh.polygons:
        axis = max(range(3), key=lambda n: abs(face.normal[n]))
        axes = [n for n in range(3) if n != axis]
        for loop_index in face.loop_indices:
            vertex = mesh.vertices[mesh.loops[loop_index].vertex_index]
            uv.data[loop_index].uv = (vertex.co[axes[0]] / tile_metres, vertex.co[axes[1]] / tile_metres)
    return uv


def _safe_point(point):
    if len(point) != 3 or any(not math.isfinite(n) or abs(n) > 24 for n in point):
        raise ValueError("Mekân detayı sınır dışı.")
    return point


def _mesh_label(group: str, i: int, n: int | None):
    return f"{group} {i + 1}" + (f".{n + 1}" if n is not None else "")


class Detail:
    def __init__(self, collection, parent, box_recipe):
        self.collection, self.parent, self.box_recipe = collection, parent, box_recipe
        self.materials = {}
        self.objects = []

    def surface(self, key: str):
        if key not in self.materials:
            self.materials[key] = make_packed_surface(SURFACES[key])
        return self.materials[key]

    def assign(self, obj, key: str, tile=1.):
        obj.data.materials.clear()
        obj.data.materials.append(self.surface(key))
        add_metric_uv(obj, tile)
        return obj

    def track(self, obj, key, tile=1.):
        if len(self.objects) >= MAX_ADDONS:
            raise ValueError("Mekân ayrıntı sınırı aşıldı.")
        obj.parent = self.parent
        obj["aura_detail_surface"] = key
        self.objects.append(self.assign(obj, key, tile))
        return obj

    def box(self, label, pt, dims, key, tile=1.):
        _safe_point(pt)
        if len(dims) != 3 or any(not math.isfinite(n) or not .009 <= n <= 14 for n in dims):
            raise ValueError("Mekân detayı ölçü sınırının dışında.")
        return self.track(self.box_recipe(self.collection, label, pt, dims, self.surface(key)), key, tile)

    def mesh(self, label, coordinates, faces, key, tile=1.):
        import bpy
        if not coordinates or not faces or len(coordinates) > 4096 or len(faces) > 4096:
            raise ValueError("Mekân ayrıntısı topoloji sınırı dışında.")
        for p in coordinates:
            _safe_point(p)
        geometry = bpy.data.meshes.new(label)
        geometry.from_pydata(coordinates, [], faces)
        geometry.update()
        obj = bpy.data.objects.new(label, geometry)
        self.collection.objects.link(obj)
        return self.track(obj, key, tile)

    def beam(self, label, start, end, size, key):
        from mathutils import Vector
        vector = Vector(end) - Vector(start)
        if vector.length < .02:
            raise ValueError("Ayak kirişi çok kısa.")
        item = self.box(label, (0,0,0), (size,size,vector.length), key)
        item.rotation_euler = vector.to_track_quat("Z", "Y").to_euler()
        item.location = (Vector(end) + Vector(start)) * .5
        return item


def detail_entry(detail: Detail):
    for i, x in enumerate((-3., 3.)):
        detail.box(_mesh_label("Sütun kaidesi",i,None), (x,-.75,.20), (.51,.54,.20), "stone")
        detail.box(_mesh_label("Sütun başlığı",i,None), (x,-.75,2.77), (.53,.56,.18), "steel")
    for i, x in enumerate((-3.9,-1.95,0.,1.95,3.9)):
        detail.box(_mesh_label("Saçak kirişi",i,None), (x,.62,2.92), (.12,3.76,.14), "steel")
        detail.box(_mesh_label("Saçak yuvası",i,None), (x,2.70,2.78), (.31,.19,.28), "stone")
    for i, y in enumerate((-.8,-.4,0.,.4,.8,1.2,1.6,2.,2.4)):
        detail.box(_mesh_label("Saçak kaplama",i,None), (0,y,3.05), (8.3,.39,.09), "enamel", 1.4)
    for i, y in enumerate((1.22,1.41,1.60)):
        detail.box(_mesh_label("Bank oturağı",i,None), (2.5,y,.614), (2.34,.15,.049), "timber")
    for i, x in enumerate((1.67,3.34)):
        detail.box(_mesh_label("Bank ayağı",i,None), (x,1.4,.27), (.09,.52,.33), "steel")
        detail.box(_mesh_label("Bank sırt desteği",i,None), (x,1.69,.75), (.07,.10,.39), "steel")
    detail.box("Bank arkalığı", (2.5,1.70,.895), (2.34,.09,.16), "timber")
    for i, x in enumerate((-1.70,-1.18,-.66,-.14)):
        detail.box(_mesh_label("Duyuru çerçevesi",i,None), (x,2.615,2.), (.42,.05,.63), "steel")
        detail.box(_mesh_label("Duyuru kâğıdı",i,None), (x,2.583,2.), (.34,.016,.53), "paper")
        for j in range(3):
            detail.box(_mesh_label("Duyuru satırı",i,j), (x,2.571,2.12 - j*.083), (.23-.03*j,.010,.018), "enamel")
    # Uneven raised tactile tiles outside the character starting strip.
    for i, x in enumerate((-4.34,-3.50,-2.66,-1.82,-.98,-.14,.70,1.54,2.38,3.22,4.06)):
        detail.box(_mesh_label("Hissedilebilir peron plakası",i,None), (x,-2.55,.147), (.71,.29,.035), "signal")


def detail_workshop(detail: Detail):
    detail.box("Sinyal tezgâhı ahşap üstü", (-1.4,.50,1.12), (2.03,1.02,.08), "timber")
    for i, x in enumerate((-2.29,-.51)):
        detail.box(_mesh_label("Atölye tezgâh ayağı",i,None), (x,.52,.46), (.085,.85,.85), "steel")
    for i, z in enumerate((.30,.76,1.22,1.69)):
        detail.box(_mesh_label("Bakım rafı tablası", i,None), (2.15,1.40,z), (1.66,.57,.062), "timber")
        for j, x in enumerate((1.59,2.14,2.69)):
            depth = .32 + .035*((i+j)%3)
            detail.box(_mesh_label("Malzeme kutusu",i,j), (x,1.37,z+.122), (.37,depth,.181), ("enamel","steel","paper")[(i+j)%3])
            detail.box(_mesh_label("Kutunun etiketi",i,j), (x,1.37-depth*.5-.006,z+.133), (.16,.012,.054), "paper")
    for i, x in enumerate((-2.42,-1.96,-1.50,-1.04,-.58)):
        detail.box(_mesh_label("Alet paneli dikmesi",i,None), (x,2.278,1.72), (.045,.034,.87), "steel")
        for j in range(2):
            detail.box(_mesh_label("Takım yuvası",i,j), (x,2.22,1.51+j*.39), (.24,.09,.07), "enamel")
    for i, x in enumerate((-1.61,-1.4,-1.19)):
        detail.box(_mesh_label("Test göstergesi ışığı", i,None), (x,.55,1.55), (.105,.04,.055), "signal")
    detail.box("Atölye tesisat hattı sol", (-1.47,2.26,2.54), (4.15,.064,.067), "enamel")
    detail.box("Atölye tesisat hattı sağ", (3.08,2.26,2.54), (.95,.064,.067), "enamel")
    for i, x in enumerate((-2.90,-1.45,0.,2.9,3.45)):
        detail.box(_mesh_label("Tesisat kelepçesi",i,None), (x,2.23,2.54), (.11,.075,.11), "steel")


def _leaf_mesh(detail, origin, degrees, reach, width, lift, label):
    x,y,z = origin
    q = math.radians(degrees)
    dx, dy = math.cos(q), math.sin(q)
    def p(u,v,h): return (x + dx*u - dy*v, y + dy*u + dx*v, z + h)
    # Bent midrib and rolled edges guarantee real geometry, not an alpha card.
    vertices = [p(0,0,0), p(reach*.36,-width*.50,lift*.5), p(reach*.4,0,lift*.82),
        p(reach*.36,width*.5,lift*.44), p(reach*.71,-width*.25,lift*.72),
        p(reach*.74,0,lift), p(reach*.71,width*.24,lift*.62), p(reach,0,lift*.79)]
    item = detail.mesh(label, vertices, [(0,1,2),(0,2,3),(1,4,5,2),(2,5,6,3),(4,7,5),(5,7,6)], "foliage", .38)
    # Add a two-sided leaf edge, then apply (GLB exports the resulting surface).
    import bpy
    bpy.context.view_layer.objects.active = item
    thickness = item.modifiers.new("Yaprak kalınlığı", "SOLIDIFY")
    thickness.thickness = .002
    bpy.ops.object.modifier_apply(modifier=thickness.name)


def detail_roof(detail: Detail):
    for i, x in enumerate((-2.1,2.1)):
        detail.box(_mesh_label("Bahçe toprağı", i,None), (x,.4,.77), (1.95,1.04,.05), "earth")
        for j, y in enumerate((-.164,.964)):
            detail.box(_mesh_label("Sera ahşap bordürü",i,j), (x,y,.806), (2.13,.14,.12), "timber")
        for j in range(6):
            ox = x + (j % 3 - 1)*.52
            oy = .20 + (j//3)*.43
            lift = .19 + .038*((i+j)%4)
            leaf_base = (ox,oy,.82+lift)
            detail.beam(_mesh_label("Bitki gövdesi",i,j),(ox,oy,.80),leaf_base,.022,"foliage")
            for k in range(3):
                _leaf_mesh(detail, leaf_base, 118*k + 29*j + 19*i,
                           .21+.029*((k+j)%4), .098+.018*((i+k)%3), .05+.018*k,
                           f"Bahçe yaprağı {i+1}.{j+1}.{k+1}")
    for i, x in enumerate((-3.48,-2.32,-1.16,0.,1.16,2.32,3.48)):
        detail.box(_mesh_label("Çatı korkuluğu dikmesi",i,None), (x,3.32,1.46), (.055,.055,.49),"steel")
    detail.box("Çatı korkuluğu tutacağı", (0,3.32,1.70), (7.60,.075,.066),"steel")
    for i, z in enumerate((1.34,1.49)):
        detail.box(_mesh_label("Çatı ara korkuluğu",i,None), (0,3.32,z), (7.60,.048,.045),"enamel")
    detail.box("Gözlem kutusu tabla", (-1.3,1.5,1.065), (.49,.43,.059),"steel")
    detail.box("Gözlem kutusu işareti", (-1.3,1.284,.746), (.24,.021,.12),"signal")


def art_direct_layout(scene, collection, parent, kind, base_objects, box_recipe):
    """Add hand-authored procedural detail. Spawn transforms are untouched."""
    import bpy
    from mathutils import Vector

    detail = Detail(collection,parent,box_recipe)
    from story_environment_architecture import add_architecture, wall_replacement
    apply_recipe = {"entry":detail_entry,"workshop":detail_workshop,"roof":detail_roof}
    if kind not in apply_recipe:
        raise ValueError("Ayrıntılı mekân türü desteklenmiyor.")
    for i,(obj,shade) in enumerate(base_objects):
        if wall_replacement(kind,obj.name):
            bpy.data.objects.remove(obj,do_unlink=True)
            continue
        key = ("stone" if i == 0 else ("brick" if kind != "workshop" else "enamel")) if shade == 0 else (
            "signal" if shade == 1 else ("timber" if "Bank" in obj.name else "steel")
        )
        detail.assign(obj,key,1.24 if i == 0 else .86)
    apply_recipe[kind](detail)
    add_architecture(detail,kind)

    preview = bpy.data.collections.new("Yerel önizleme (GLB dışında)")
    scene.collection.children.link(preview)
    look_at = Vector((0,.28,.90))
    camera_data = bpy.data.cameras.new("Ayrıntılı mekân kamerası")
    camera = bpy.data.objects.new(camera_data.name,camera_data)
    preview.objects.link(camera)
    camera.location = (7.7,-9.6,6.6) if kind == "entry" else (6.6,-8.7,5.9)
    camera.rotation_euler = (look_at-camera.location).to_track_quat("-Z","Y").to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 13.8 if kind == "entry" else 11.8
    scene.camera = camera
    key, accent = LIGHT_PROFILES[kind]
    for label, place, color, size, power in [
        ("Ana yumuşak ışık",(-3,-4.2,7.8),key,5.,1720),
        ("Yan dolgu",(5,-1.9,5.0),accent,4.4,1180),
        ("Arka yumuşak ışık",(-2,3.9,5.0),(.72,.86,1.),3.8,910),
    ]:
        data = bpy.data.lights.new(label,"AREA")
        light = bpy.data.objects.new(label,data)
        preview.objects.link(light)
        light.location = place
        light.rotation_euler = (look_at-light.location).to_track_quat("-Z","Y").to_euler()
        data.color,data.size,data.energy = color,size,power
    scene.world = bpy.data.worlds.new("Mekân yerel ışık ortamı")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (.08,.11,.15,1.)
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = False
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 720, 500, 100
    scene.render.image_settings.file_format = "PNG"
    parent["aura_detail_recipe"] = kind
    parent["aura_detail_meshes"] = len(detail.objects)
    return len(detail.objects)
