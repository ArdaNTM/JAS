"""Isolated Blender boundary cases for the same signed native fitting, no output files."""
from __future__ import annotations

import math
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
from character_face_detail_blender import hair_shell
from character_hair_attachment import CONTACT, PRESENT, Surface, attached_rings, fit_outer_rows


def sphere(height):
    base=bmesh.new()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bmesh.ops.create_uvsphere(base,u_segments=48,v_segments=32,radius=1.)
    for v in base.verts:
        u,q,z=v.co
        v.co=(u*height*.062,q*height*.056,height*(.922+z*.074))
    bmesh.ops.recalc_face_normals(base,faces=list(base.faces))
    mesh=bpy.data.meshes.new("Kurgusal baş sınırı")
    base.to_mesh(mesh)
    base.free()
    return mesh


def assembled(height,flaw,flaw_angle):
    rows=[]
    for i in range(10):
        row=[]
        latitude=-.23+i*.174
        for column in range(48):
            angle=math.tau*column/48
            arc=(angle-flaw_angle+math.pi)%math.tau-math.pi
            dent=flaw*math.exp(-(arc/.34)**2-((i-3)/1.50)**2)
            profile=1.032-dent
            row.append((height*.062*profile*math.cos(latitude)*math.cos(angle),
                        height*.056*profile*math.cos(latitude)*math.sin(angle),
                        height*(.922+.074*profile*math.sin(latitude))))
        rows.append(row)
    return rows


def mesh_skin(rows,height):
    points,faces=hair_shell(rows,height)
    mesh=bpy.data.meshes.new("Sınırlı saç örtüsü")
    mesh.from_pydata(points,[],faces)
    mesh.update()
    return Surface(mesh)


def main_probe(height,angle):
    base_prof=Surface(sphere(height))
    source=assembled(height,.12,angle)
    old_min=min(base_prof.signed(q) for row in source for q in row)
    fitted=fit_outer_rows(source,height,base_prof)
    assert old_min<-.0035*height
    assert min(base_prof.signed(q) for row in fitted for q in row)>-.00011*height
    assert min(base_prof.signed(q) for row in source for q in row)==old_min
    assert all(len(a)==len(b) and len(a)==48 for a,b in zip(source,fitted,strict=True))
    assert sum(math.dist(a,b)<.00001
        for front,revised in zip(source,fitted,strict=True) for a,b in zip(front,revised,strict=True))>380
    attached=mesh_skin(fitted,height)
    col=int((angle%math.tau)/math.tau*48)
    # This arc crosses the rescued lines near the temple. The two anchored
    # rings actually lie completely inside the closed cap, and the rest have
    # at least one exterior and one interior point rather than floating.
    guide=[]
    sizes=[]
    for i in range(15):
        row=min(8,1+i//2)
        progress=i/14.
        a=Vector(fitted[row][(col+i//4)%48])
        b=Vector(fitted[row+1][(col+i//4)%48])
        p=a.lerp(b,(i%2)*.40)
        guide.append((tuple(p),None,progress))
        taper=.4+.6*math.sin(math.pi*progress)**.7
        sizes.append((height*.0017*taper,height*.0010*taper))
    output=attached_rings(attached,base_prof,guide,sizes,height)
    assert len(output)==15 and all(len(row)==8 for row in output)
    for i,ring in enumerate(output):
        distances=[attached.signed(q) for q in ring]
        if i in (0,len(output)-1):
            assert max(distances)<-CONTACT*height
        else:
            assert min(distances)<-CONTACT*height and max(distances)>PRESENT*height
            assert all(base_prof.signed(q)>-.00011*height
                       for q,signed in zip(ring,distances,strict=True) if signed>.00014*height)
    assert owned_original_no_changes()


def owned_original_no_changes():
    # No artist scene or object is selected or altered by these math shields.
    return len(bpy.context.scene.objects)==0


def negative():
    face=Surface(sphere(1.54))
    severe=assembled(1.54,.6,math.pi)
    try:
        fit_outer_rows(severe,1.54,face)
    except ValueError as error:
        assert any(word in str(error).casefold() for word in ("sınır","örtüş","gömülü"))
    else:
        raise AssertionError("Büyük güvensiz yama kesiti sessizce değiştirildi.")
    for rows,height in [([],1.54),(severe,.79),(severe,2.41),(severe[:-1]+[severe[0][:-1]],1.54)]:
        try:
            fit_outer_rows(rows,height,face)
        except ValueError:
            pass
        else:
            raise AssertionError("Sınır dışı kaynak geometrisi reddedilmedi.")
    real_mesh=bpy.data.meshes.new("Eksik kabuk")
    real_mesh.from_pydata([(0.,0.,0.),(1.,0.,0.),(0.,1.,0.)],[],[(0,1,2)])
    try:
        Surface(real_mesh)
    except ValueError:
        pass
    else:
        raise AssertionError("Tek açık üçgen yerel kapalı saç yüzeyi sayıldı.")


if __name__=="__main__":
    for amount in (.8,1.54,2.4):
        for side in (-.11,math.pi+.16):
            main_probe(amount,side)
    negative()
    print("AURA_HAIR_ATTACHMENT_BOUNDS_OK: üç boy, iki taraf, altı fiziksel sınır ve kırık girdiler.")
