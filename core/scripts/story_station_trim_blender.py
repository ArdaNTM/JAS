"""Source-controlled editable meshes; no provider, scripts from plans, or geometry imports."""
from story_station_trim_plan import FINISHES, ROLE, STAMP, parts

SURFACES=("Ana yüzey","Çerçeve","Kenar","Koyu girinti")


def build_trim(scene,collection,root,plan,digest):
    import bpy
    finish=FINISHES[plan["bitis"]]
    materials=[]
    for i,name in enumerate(SURFACES):
        material=bpy.data.materials.new(f"Peron {plan['bitis']} · {name}")
        material.diffuse_color=(*finish[i],1)
        material.use_nodes=True
        shader=material.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value=material.diffuse_color
        shader.inputs["Roughness"].default_value=finish[4]
        shader.inputs["Metallic"].default_value=finish[5]
        materials.append(material)
    for part in parts(plan):
        label=f"Peron · {part.label} · {part.id}"
        mesh=bpy.data.meshes.new(label)
        mesh.from_pydata(part.vertices,[],part.faces)
        mesh.update(calc_edges=True)
        obj=bpy.data.objects.new(label,mesh)
        collection.objects.link(obj)
        obj.parent=root
        obj.location=part.xyz
        obj[ROLE]=part.id
        obj[STAMP]=digest
        mesh.materials.append(materials[part.finish])
