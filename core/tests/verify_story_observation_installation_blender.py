"""Reopen the delivered Blender file and prove its actual movable art."""
from pathlib import Path
from math import degrees
import sys
import bpy
from mathutils import Vector

def pose(obj):
    bpy.context.view_layer.update()
    return obj.matrix_world.to_translation().copy()

def render_preview(out,angle,finish):
    scene=bpy.context.scene
    bpy.ops.mesh.primitive_plane_add(size=10,location=(0,0,-.002))
    floor=bpy.context.object
    floor.name="YalnizOnizlemeZemini"
    charcoal=bpy.data.materials.new("Önizleme zemini")
    charcoal.diffuse_color=(.055,.071,.085,1)
    floor.data.materials.append(charcoal)
    bpy.ops.object.camera_add(location=(1.34,-1.59,1.43))
    camera=bpy.context.object
    camera.rotation_euler=(Vector((0,0,.33))-camera.location).to_track_quat("-Z","Y").to_euler()
    camera.data.type="ORTHO"
    camera.data.ortho_scale=.89
    scene.camera=camera
    scene.render.engine="BLENDER_WORKBENCH"
    scene.render.resolution_x=540
    scene.render.resolution_y=480
    scene.render.resolution_percentage=100
    scene.display.shading.light="STUDIO"
    scene.display.shading.color_type="MATERIAL"
    scene.display.shading.show_cavity=True
    scene.display.shading.cavity_type="BOTH"
    scene.display.shading.show_shadows=True
    scene.display.shading.background_type="WORLD"
    scene.world=bpy.data.worlds.new("Yerel defter önizleme zemini")
    scene.world.color=(0.10,0.12,0.15)
    for frame,phase in ((1,"kapali"),(20,"acik")):
        scene.frame_set(frame)
        scene.render.filepath=str(out/f"{finish}-{angle}-{phase}.png")
        bpy.ops.render.render(write_still=True)

def main():
    args=sys.argv[sys.argv.index("--")+1:]
    angle=float(args[0]);finish=args[1]
    model=bpy.data.objects
    root=model["GozlemDefteri"]
    lid=model["DefterKapagi"]
    cover=model["UstKapak"]
    pages=model["GorunenDefterSayfalari"]
    shelf=model["DefterSehpasi"]
    assert root["aura_kaplama"]==finish and root["aura_kapak_derece"]==angle
    assert cover.parent is lid and lid.parent is root
    assert pages.parent.parent is root and shelf.parent is root
    assert sum(obj.type=="MESH" for obj in model)>43
    assert len({slot.material.name for obj in model if obj.type=="MESH" for slot in obj.material_slots})>=7
    assert lid.animation_data and lid.animation_data.action.name=="OnayliKapakAcilisi"
    scene=bpy.context.scene
    scene.frame_set(1)
    down=pose(cover)
    unshifted=pose(pages)
    assert abs(degrees(lid.rotation_euler.y))<1e-4
    scene.frame_set(20)
    up=pose(cover)
    assert abs(degrees(lid.rotation_euler.y)+angle)<.01
    assert abs(up.z-down.z)>.065 and (pose(pages)-unshifted).length<1e-6
    assert len([item for item in pages.children if item.type=="MESH"])>=12
    scene.frame_set(13)
    assert 0<abs(degrees(lid.rotation_euler.y))<angle
    print("AURA_EDITABLE_LEDGER_OK:",finish,int(angle),"real keyframes, independent cover and fixed pages")
    if len(args)==3:render_preview(Path(args[2]),int(angle),finish)

if __name__=="__main__":
    main()
