"""Editable standing luminaires with visible metalwork, diffuser and actual local lights."""
from __future__ import annotations

import math

from story_practical_light_plan import PALETTE,bulb_origin


def surface(name, rgba, *, roughness, metallic=0., emission=None):
    import bpy
    material=bpy.data.materials.new(name)
    material.diffuse_color=rgba
    material.use_nodes=True
    shader=material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value=rgba
    shader.inputs["Roughness"].default_value=roughness
    shader.inputs["Metallic"].default_value=metallic
    if emission:
        shader.inputs["Emission Color"].default_value=(*emission,1.)
        shader.inputs["Emission Strength"].default_value=1.
    return material


def radial(collection,name,parent,role,rings,surface_material,*,center=(0.,0.),solid=True):
    """Editable, consistently wound part with a modest bevelled lathe contour."""
    import bpy
    count=20
    vertices=[(center[0]+radius*math.cos(math.tau*i/count),
               center[1]+radius*math.sin(math.tau*i/count),z)
              for z,radius in rings for i in range(count)]
    faces=[]
    for ring in range(len(rings)-1):
        for i in range(count):
            a=ring*count+i;b=ring*count+(i+1)%count
            faces.append((a,b,b+count,a+count))
    if solid:
        faces.extend((tuple(reversed(range(count))),tuple(range(len(vertices)-count,len(vertices)))))
    else:
        for i in range(count):
            j=(i+1)%count;last=len(vertices)-count
            faces.append((last+i,last+j,j,i))
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    mesh.materials.append(surface_material)
    obj=bpy.data.objects.new(name,mesh)
    obj.parent=parent
    obj["aura_practical_part"]=role
    collection.objects.link(obj)
    for polygon in mesh.polygons:
        polygon.use_smooth=len(polygon.vertices)==4
    return obj


def lamps(scene,collection,root,plan,sha,make_box):
    import bpy
    light_collection=bpy.data.collections.new("Yerel lamba ışıkları (GLB dışında)")
    scene.collection.children.link(light_collection)
    root["aura_light_plan_sha256"]=sha
    coat=surface("Lamba · emaye çelik",(.071,.115,.129,1.),roughness=.32,metallic=.39)
    basecoat=surface("Lamba · ağırlıklı taban",(.058,.063,.071,1.),roughness=.56,metallic=.17)
    metal=surface("Lamba · bağlantı pirinci",(.27,.179,.077,1.),roughness=.34,metallic=.52)
    for lamp in plan["lambalar"]:
        id=lamp["id"]
        color,_=PALETTE[lamp["renk"]]
        mark=bpy.data.objects.new("Lamba · "+id,None)
        mark.empty_display_type="SPHERE"
        mark.empty_display_size=.085
        mark.parent=root
        mark.location=bulb_origin(lamp)
        mark["aura_practical_light_id"]=id
        for key in ("renk","guc","menzil_cm"):
            mark["aura_light_"+key]=lamp[key]
        collection.objects.link(mark)
        ground=.1-mark.location.z
        radial(collection,"Lamba tabanı · "+id,mark,"base",
               [(ground,.15),(ground+.016,.168),(ground+.050,.168),(ground+.064,.14)],basecoat,center=(-.245,0.))
        radial(collection,"Lamba direği · "+id,mark,"stem",
               [(ground+.04,.047),(ground+.10,.044),(ground+.19,.027),(.046,.027),(.069,.057),(.096,.056)],
               coat,center=(-.245,0.))
        yoke=make_box(collection,"Lamba kolu · "+id,(-.119,0,.082),(.255,.055,.049),metal)
        yoke.parent=mark
        yoke["aura_practical_part"]="arm"
        radial(collection,"Lamba başlığı · "+id,mark,"shade",
               [(.027,.129),(.027,.151),(.042,.153),(.071,.143),(.137,.106),(.153,.073),
                (.147,.060),(.115,.087),(.061,.120)],coat,solid=False)
        emitter=surface("Lamba · ışık dağıtıcı "+id,(*color,1.),roughness=.32,emission=color)
        radial(collection,"Lamba difüzörü · "+id,mark,"diffuser",
               [(.013,.083),(.017,.107),(.031,.114),(.044,.109)],emitter)
        data=bpy.data.lights.new("Lamba ışığı · "+id,"POINT")
        data.color=color
        data.energy=float(lamp["guc"])
        data.shadow_soft_size=.078
        data.use_custom_distance=True
        data.cutoff_distance=lamp["menzil_cm"]/100.
        light=bpy.data.objects.new(data.name,data)
        light["aura_blender_practical_id"]=id
        light_collection.objects.link(light)
        light.location=mark.location
        relation=light.constraints.new("COPY_LOCATION")
        relation.target=mark
