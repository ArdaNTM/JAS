"""Original, editable game ledger. Only called by the closed local art producer."""
import json
from math import radians
from pathlib import Path
import re
import sys

import bpy
from mathutils import Vector

PALETTES={
    "ceviz":((.28,.13,.073),(.055,.105,.14),(.52,.30,.095)),
    "mese":((.46,.31,.16),(.27,.12,.072),(.49,.29,.12)),
    "petrol":((.084,.18,.19),(.036,.16,.18),(.37,.33,.15)),
}


def material(name,rgb,rough=.72,metal=0):
    mat=bpy.data.materials.new(name)
    mat.diffuse_color=(*rgb,1)
    mat.use_nodes=True
    shader=mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value=(*rgb,1)
    shader.inputs["Roughness"].default_value=rough
    shader.inputs["Metallic"].default_value=metal
    return mat


def parented(obj,name,parent,at):
    obj.name=name
    obj.parent=parent
    obj.location=Vector(at)
    return obj


def box(name,parent,at,size,mat,radius=.005):
    bpy.ops.mesh.primitive_cube_add(size=1)
    obj=parented(bpy.context.object,name,parent,at)
    obj.scale=Vector(size)
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    obj.data.materials.append(mat)
    if radius:
        bevel=obj.modifiers.new("Kenar yuvarlama","BEVEL")
        bevel.width=radius
        bevel.segments=2
        bpy.ops.object.modifier_apply(modifier=bevel.name)
    return obj


def turn(name,parent,at,rad,depth,mat,*,barrel=False):
    bpy.ops.mesh.primitive_cylinder_add(vertices=16,radius=rad,depth=depth)
    obj=parented(bpy.context.object,name,parent,at)
    if barrel:obj.rotation_euler.x=radians(90)
    obj.data.materials.append(mat)
    for poly in obj.data.polygons:poly.use_smooth=len(poly.vertices)==4
    return obj


def pivot(name,parent,at):
    obj=bpy.data.objects.new(name,None)
    bpy.context.scene.collection.objects.link(obj)
    obj.empty_display_type="PLAIN_AXES"
    obj.empty_display_size=.035
    return parented(obj,name,parent,at)


def build(finish,angle,output,token):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system="METRIC"
    scene.render.fps=30
    scene.frame_start=1
    scene.frame_end=20
    wood,binding,accent=PALETTES[finish]
    timber=material("Damar yönlü ahşap",wood,.78)
    cloth=material("Cilt kumaşı",binding,.85)
    brass=material("Eskitilmiş pirinç",accent,.37,.73)
    paper=material("Krem iç kâğıt",(.76,.67,.48),.88)
    paper_edge=material("Kesilmiş yaprak kenarı",(.54,.44,.28),.92)
    ink=material("Koyu çizgi mürekkebi",(.13,.25,.28),.8)
    seal=material("Balmumu işareti",(.47,.08,.05),.64)
    dark=material("Cilt dikişi",(.040,.045,.041),.88)
    root=pivot("GozlemDefteri",None,(0,0,0))
    root["aura_kaplama"]=finish
    root["aura_kapak_derece"]=angle
    shelf=pivot("DefterSehpasi",root,(0,0,0))
    # A two-rail stand keeps the profile open below the cabinet and puts the
    # page at the same origin as the original authored observation.
    for sign,side in ((-1,"Sol"),(1,"Sag")):
        x=sign*.135
        box(side+"Ayak",shelf,(x,0,.026),(.067,.277,.052),timber,.010)
        box(side+"Dikme",shelf,(x,.014,.181),(.047,.048,.282),timber,.006)
        brace=box(side+"Destek",shelf,(x,.052,.252),(.027,.026,.148),timber,.004)
        brace.rotation_euler.x=radians(-28)
        box(side+"UstDenge",shelf,(x,.025,.324),(.065,.18,.027),timber,.006)
        for end,z in (("Alt",.052),("Ust",.318)):
            turn(side+end+"Perçin",shelf,(x,-.011,z),.010,.012,brass,barrel=True)
    for n,z in enumerate((.143,.292),1):
        box(f"YatayKusak{n}",shelf,(0,.022,z),(.277,.036,.034),timber,.005)
    box("SehpaUstTabla",shelf,(0,0,.349),(.365,.273,.046),timber,.011)
    case=pivot("DefterAltGövde",root,(0,0,.379))
    box("AltDefterKapagi",case,(0,0,.01),(.274,.196,.019),cloth,.009)
    box("DikişOmurgasi",case,(-.13,0,.037),(.029,.194,.036),dark,.008)
    for n in range(7):
        y=-.074+.025*n
        thread=turn(f"OmurgaDikis{n+1}",case,(-.142,y,.051),.0035,.012,brass)
        thread.rotation_euler.y=radians(90)
    box("SayfaBloğu",case,(.014,0,.036),(.234,.177,.041),paper_edge,.005)
    for n in range(1,6):
        box(f"AyrikYaprakKati{n}",case,(.124,0,.023+n*.0055),(.015,.174,.0016),paper,.0005)
    page=pivot("GorunenDefterSayfalari",case,(0,0,.059))
    box("SolSayfa",page,(-.049,0,0),(.108,.177,.006),paper,.003)
    box("SagSayfa",page,(.069,0,0),(.114,.177,.006),paper,.003)
    box("DefterOrtaOluk",page,(.007,0,.001),(.009,.17,.004),paper_edge,.001)
    for side,x in (("Sol",-.055),("Sag",.066)):
        for n in range(6):
            box(f"{side}SayfaÇizgisi{n+1}",page,(x,-.060+n*.020,.0036),(.080,.0014,.0008),ink,0)
    box("IkinciSayfaIsaretSurgu",page,(.112,.065,.005),(.029,.024,.0025),seal,.002)
    turn("MumDamgasi",page,(-.068,.060,.005),.014,.0035,seal)
    lid=pivot("DefterKapagi",root,(-.121,0,.451))
    box("UstKapak",lid,(.128,0,.010),(.279,.204,.023),cloth,.009)
    for sign,side in ((-1,"On"),(1,"Arka")):
        box(side+"KapakIcKenari",lid,(.128,sign*.096,-.003),(.265,.011,.008),brass,.003)
        turn(side+"Menteşe",root,(-.124,sign*.071,.451),.010,.030,brass,barrel=True)
    for i,x in enumerate((.012,.238),1):
        for j,y in enumerate((-.082,.082),1):
            box(f"KapakKose{i}{j}",lid,(x,y,.024),(.031,.027,.008),brass,.004)
    plate=box("KapakBaşlığı",lid,(.124,-.018,.027),(.105,.053,.008),brass,.004)
    plate["aura_editable_title"]="Yerel gözlem defteri"
    box("MandarKanadi",lid,(.269,0,-.013),(.029,.048,.008),brass,.004)
    turn("MandarVida",lid,(.275,0,.002),.007,.006,dark)
    lid.rotation_mode="XYZ"
    lid.rotation_euler.y=0
    lid.keyframe_insert(data_path="rotation_euler",frame=1,index=1)
    lid.rotation_euler.y=-radians(angle)
    lid.keyframe_insert(data_path="rotation_euler",frame=20,index=1)
    lid.animation_data.action.name="OnayliKapakAcilisi"
    scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=str(output/(token+".blend")),compress=False)
    bpy.ops.export_scene.gltf(filepath=str(output/(token+".glb")),export_format="GLB",
                              export_animations=False,export_extras=False)


def main():
    source,out=sys.argv[sys.argv.index("--")+1:]
    job=json.loads(Path(source).read_bytes())
    folder=Path(out)
    assert folder.is_absolute() and folder.is_dir()
    entries=job["defterler"]
    assert isinstance(entries,list) and 1<=len(entries)<=6
    for i,item in enumerate(entries,1):
        token=item["kimlik"]
        assert re.fullmatch(r"defter-0[1-6]",token) and token==f"defter-{i:02d}"
        assert item["kaplama"] in PALETTES and type(item["kapak_derece"]) is int and 35<=item["kapak_derece"]<=80
        build(item["kaplama"],item["kapak_derece"],folder,token)
    print("AURA_GOZLEM_DEFTERI_BLEND_OK:",len(entries))


if __name__=="__main__":
    main()
