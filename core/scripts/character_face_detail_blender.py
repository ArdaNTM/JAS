"""Original fitted stylized facial geometry, measured against the actual portrait loft."""
from __future__ import annotations

import math


def lerp(a,b,t):
    return a+(b-a)*t


def mix(a,b,t):
    return tuple(lerp(x,y,t) for x,y in zip(a,b,strict=True))


def outward(points,faces):
    volume=0.
    for face in faces:
        ax,ay,az=points[face[0]]
        for k in range(1,len(face)-1):
            bx,by,bz=points[face[k]]
            cx,cy,cz=points[face[k+1]]
            volume+=ax*(by*cz-bz*cy)+ay*(bz*cx-bx*cz)+az*(bx*cy-by*cx)
    return points,[tuple(reversed(f)) for f in faces] if volume<0. else faces


def grid_shell(rows, thickness):
    width, length=len(rows[0]),len(rows)
    points=[p for layer in rows for p in layer]
    n=len(points)
    faces=[]
    for row in range(length-1):
        for col in range(width-1):
            a=row*width+col
            f=(a,a+width,a+width+1,a+1)
            faces.extend((f,tuple(n+i for i in reversed(f))))
    boundary=(list(range(width-1,-1,-1))+[j*width for j in range(1,length)]+
              list(range((length-1)*width+1,length*width))+
              [j*width+width-1 for j in range(length-2,0,-1)])
    faces.extend((b,a,a+n,b+n) for a,b in zip(boundary,boundary[1:]+boundary[:1]))
    return outward(points+[(x,y+thickness,z) for x,y,z in points],faces)


def loft_shell(rings, low=None, high=None):
    points=[p for ring in rings for p in ring]
    width=len(rings[0]); n=len(points)
    faces=[]
    for j in range(len(rings)-1):
        for i in range(width):
            a=j*width+i; b=j*width+(i+1)%width
            faces.append((a,b,b+width,a+width))
    if low is not None and high is not None:
        points.extend((low,high))
        for i in range(width):
            j=(i+1)%width
            faces.extend(((n,j,i),(n+1,n-width+i,n-width+j)))
    else:
        faces.extend((tuple(reversed(range(width))),tuple(range(n-width,n))))
    return outward(points,faces)


def fitted_front(rows,height,origin):
    """Sample forehead and chin depths at each part; no floating flat fragments."""
    levels=[row[0][2]/height-origin for row in rows]
    sides=len(rows[0])
    sections=[[(row[i%sides][0]/height,row[i%sides][1]/height) for i in range(sides//2,sides+1)]
              for row in rows]

    def at(x,section):
        if x<=section[0][0]:return section[0][1]
        if x>=section[-1][0]:return section[-1][1]
        for (u,y),(v,z) in zip(section,section[1:]):
            if u<=x<=v:return lerp(y,z,(x-u)/max(v-u,1e-8))
        raise ValueError("Yüzün ön kesiti ölçülemedi.")

    def sample(x,z):
        z=max(levels[0],min(levels[-1],z))
        i=next(i for i in range(len(levels)-1) if levels[i]<=z<=levels[i+1])
        return lerp(at(x,sections[i]),at(x,sections[i+1]),(z-levels[i])/(levels[i+1]-levels[i]))
    return sample


NOSE_PROFILE="oyulmus-burun-1"
NOSE_FIELD="aura_nose_detail"
NOSE_SLICES=(-.0235,-.0205,-.0175,-.0115)


def nose_rings(base):
    """Add editable cross-sections around the lower nose, not duplicate surfaces."""
    rows=list(base)
    for z in NOSE_SLICES:
        left,right=next((x,y) for x,y in zip(base,base[1:]) if x[0]<z<y[0])
        t=(z-left[0])/(right[0]-left[0])
        rows.append((z,lerp(left[1],right[1],t),lerp(left[2],right[2],t)))
    return sorted(rows)


def nose_region(x,z):
    return math.exp(-((abs(x)-.0077)/.0041)**2-((z+.0205)/.0041)**2)


def nose_delta(x,z,front,bridge_trait):
    """Shape the root, tip, lower wings, paired hollows and soft columella.

    Local Blender -Y is forward. Recesses return positive depth and remain in
    the existing watertight skinned face, with no overlapping nostril decals.
    """
    if abs(x)>=.028 or z<=-.030 or z>=.040 or front<=0.:
        return 0.
    # Compact boundary taper: all neighbouring lip/lid seams retain the
    # original surface, and the profile stays smooth at the edited edges.
    fade=min(1.,(.028-abs(x))/.006,(z+.030)/.005,(.040-z)/.008)
    falloff=front**5*fade*fade*(3.-2.*fade)
    ridge=-.0032*math.exp(-(x/.010)**2-((z-.012)/.019)**2)
    tip=-(.0063+.0012*bridge_trait)*math.exp(-(x/.010)**2-((z+.008)/.0080)**2)
    wings=-.0084*math.exp(-((abs(x)-.0159)/.0046)**2-((z+.0164)/.0064)**2)
    hollows=.0174*nose_region(x,z)
    septum=-.0021*math.exp(-(x/.0039)**2-((z+.0214)/.0046)**2)
    return (ridge+tip+wings+hollows+septum)*falloff


def iris_disc(x,y,z,rx,rz,rise=.0010):
    theta=[math.tau*i/24 for i in range(24)]
    rings=[[(x+rx*f*math.cos(t),y+depth,z+rz*f*math.sin(t)) for t in theta]
           for f,depth in ((.25,rise*.05),(.65,rise*.40),(1.,rise),(.80,rise*1.65),(.30,rise*1.75))]
    return loft_shell(rings,(x,y-.0001,z),(x,y+rise*1.80,z))


def hair_shell(rows,height):
    """Real thick hairline: no planar bottom cap that crosses the forehead."""
    outer=[p for row in rows for p in row]
    width=len(rows[0]); n=len(outer)
    inner=[]
    for j,row in enumerate(rows):
        f=j/(len(rows)-1)
        cx=sum(p[0] for p in row)/width
        cy=sum(p[1] for p in row)/width
        for x,y,z in row:
            dx=x-cx;dy=y-cy
            radius=math.hypot(dx,dy)
            inward=min(radius*.36,height*(.0038+.0012*f))
            shrink=max(.2,1.-inward/max(radius,1e-8))
            inner.append((cx+dx*shrink,cy+dy*shrink,z-height*.0031*f))
    faces=[]
    for j in range(len(rows)-1):
        for i in range(width):
            a=width*j+i
            b=width*j+(i+1)%width
            f=(a,b,b+width,a+width)
            faces.extend((f,tuple(n+k for k in reversed(f))))
    for i in range(width):
        j=(i+1)%width
        faces.append((j,i,i+n,j+n))
    crown=tuple(range(n-width,n))
    faces.extend((crown,tuple(n+i for i in reversed(crown))))
    return outward(outer+inner,faces)


NECK_ROWS=(
        (.753,.078,.050,.003,(.97,.03,0.)),(.765,.067,.046,.004,(.94,.06,0.)),
        (.779,.050,.040,.005,(.82,.18,0.)),(.795,.037,.036,.004,(.56,.44,0.)),
        (.811,.031,.033,.003,(.25,.75,0.)),(.827,.028,.030,.001,(.08,.88,.04)),
        (.840,.028,.029,.000,(0.,.84,.16)),(.852,.031,.031,.000,(0.,.55,.45)),
        (.861,.032,.033,.001,(0.,.25,.75)),(.869,.028,.030,.003,(0.,.12,.88)),
)


def linked_neck(height, skin, create, *, craft_traits=None):
    rows=NECK_ROWS
    rings=[]
    for z,rx,ry,shift,_ in rows:
        layer=[]
        for i in range(32):
            a=math.tau*i/32
            s=math.sin(a);c=math.cos(a)
            throat=.0017*math.exp(-((z-.815)/.018)**2)*max(0.,-s)**6
            shoulder=.012*c*c if z<.776 else 0.
            layer.append((rx*c*height,(ry*s+shift-throat)*height,(z-shoulder)*height))
        rings.append(layer)
    if craft_traits is not None:
        from character_neck_craft import paint_neck, relief
        rings,forms=relief(rings,height,craft_traits)
    points,faces=loft_shell(rings,(0,0,.751*height),(0,.003*height,.868*height))
    neck=create("Boyun · boğaz ve omuz geçişi",points,faces,skin,"neck")
    head=neck.vertex_groups.get("bas")
    head.remove(list(range(len(points))))
    groups=[neck.vertex_groups.get(name) or neck.vertex_groups.new(name=name) for name in ("govde","boyun","bas")]
    for i,(_,_,_,_,weights) in enumerate(rows):
        for group,weight in zip(groups,weights,strict=True):
            if weight:group.add(list(range(i*32,(i+1)*32)),weight,"REPLACE")
    for group,lower,upper in zip(groups,rows[0][-1],rows[-1][-1],strict=True):
        if lower:group.add([len(points)-2],lower,"REPLACE")
        if upper:group.add([len(points)-1],upper,"REPLACE")
    if craft_traits is not None:
        paint_neck(neck,skin,forms)
    return neck


class Details:
    def __init__(self, build, sphere, unit, front, material, skin, hair, tone, traits, recipe=None, dialogue=False, iris_craft_id=None, eye_gaze=False, brow_expression=False, lid_expression=False, normalizer=None):
        self.build,self.sphere,self.unit,self.front=build,sphere,unit,front
        self.skin,self.tone,self.traits,self.recipe=skin,tone,traits,recipe
        self.dialogue=dialogue
        self.iris_craft_id=iris_craft_id
        self.eye_gaze=eye_gaze
        self.brow_expression=brow_expression
        self.lid_expression=lid_expression
        self.normalizer=normalizer
        clay=tuple(skin.diffuse_color);strand=tuple(hair.diffuse_color)
        def shade(label,color,rough):
            item=material(label,color)
            bsdf=item.node_tree.nodes["Principled BSDF"]
            bsdf.inputs["Roughness"].default_value=rough
            bsdf.inputs["Metallic"].default_value=0.
            return item
        self.lid=shade("Göz kapağı · ten",mix(clay,(.34,.12,.08,1.),.20),.74)
        self.lash=shade("Kirpik · gölge",mix(strand,(.017,.009,.008,1.),.48),.75)
        self.brow=shade("Kaş · ince lif",mix(strand,(.020,.010,.008,1.),.25),.78)
        self.eye=shade("Göz · doğal fildişi",(.78,.745,.68,1.),.44)
        pigment={"oval":(.079,.116,.065,1),"köşeli":(.038,.085,.133,1),"ince":(.153,.074,.044,1)}[tone]
        if recipe:
            from story_costume_plan import linear
            pigment=linear(recipe["iris_rengi"])
        self.iris_pigment=pigment
        self.iris=shade("İris · pigment",pigment,.42)
        self.edge=shade("İris · halka",mix(pigment,(.013,.012,.012,1.),.57),.47)
        self.pupil=shade("Göz bebeği",(.008,.010,.011,1.),.24)
        self.glint=shade("Göz · açık ışık noktası",(.87,.86,.81,1.),.29)
        self.lip_upper=shade("Üst dudak · ten tonu",mix(clay,(.30,.073,.060,1.),.54),.72)
        self.lip_lower=shade("Alt dudak · ten tonu",mix(clay,(.41,.11,.08,1.),.43),.67)
        self.lip_seam=shade("Dudak ayırımı",(.056,.016,.018,1.),.83)
        self.concha=shade("Kulak · kıkırdak",mix(clay,(.37,.11,.074,1.),.26),.77)

    def mesh(self,name,geometry,mat,part,side=None,morph=None,*,gaze_fit=None):
        points,faces=geometry
        item=self.build(name,[self.unit(*p) for p in points],faces,mat,part)
        if side:item["aura_face_side"]=side
        if morph:
            title,change=morph
            item.shape_key_add(name="Temel")
            layer=item.shape_key_add(name=title)
            for i,p in enumerate(points):layer.data[i].co=self.unit(*change(p))
        if self.eye_gaze and part in ("iris-edge","iris","pupil","eye-glint"):
            from story_character_gaze import GAZE_PROFILE, GAZE_TARGETS
            item["aura_eye_gaze"]=GAZE_PROFILE
            if gaze_fit is not None:
                from character_gaze_craft import PROFILE, TAG
                item[TAG]=PROFILE
            for title, direction in GAZE_TARGETS:
                layer=item.shape_key_add(name=title)
                for i,(x,y,z) in enumerate(points):
                    p=(x+.0032*direction,y,z) if gaze_fit is None else gaze_fit.position((x,y,z),direction)
                    layer.data[i].co=self.unit(*p)
        return item

    def eyes(self, side, sign, center, width, *, lid_craft=False,lid_front=None):
        z0=.011+.002*self.traits[4]
        tilt={"oval":.0023,"köşeli":.0013,"ince":.0033}[self.tone]
        top=.0065*(1.+.14*self.traits[0]);bottom=.0043*(1.+.11*self.traits[1])
        us=[i/12-1. for i in range(25)]
        depth=self.front(center,z0)-.0040
        def aperture(u,v):
            x=center+sign*width*u
            z=z0+tilt*u
            lens=max(0.,1-u*u)**.74
            y=lerp(self.front(x,z)-.0006,depth,lens)+.0013*abs(2*v-1)**2*lens
            return x,y,z+lerp(-bottom,top,v)*max(lens,.028)
        seal=None
        if lid_craft and self.lid_expression:
            from character_blink_craft import Blink, PROFILE as BLINK_PROFILE, TAG as BLINK_TAG
            seal=Blink(center,width,sign,tilt,z0)
        def blink(p):
            x,y,z=p
            u=max(-1.,min(1.,sign*(x-center)/width))
            return x,y,lerp(z,z0+tilt*u-.0007*max(0.,1-u*u),.88)
        def expression(obj,geometry,part):
            if not self.lid_expression:return
            from story_character_lids import LID_PROFILE, LID_TARGETS, aperture_motion
            obj["aura_lid_expression"]=LID_PROFILE
            obj["aura_lid_role"]=part
            for title in LID_TARGETS:
                shape=obj.shape_key_add(name=title)
                for i,(x,y,z) in enumerate(geometry[0]):
                    u=max(-1.,min(1.,sign*(x-center)/width))
                    low=aperture(u,0.)[2]
                    high=aperture(u,1.)[2]
                    dy,dz=aperture_motion(u,z,low,high,part,title)
                    shape.data[i].co=self.unit(x,y+dy,z+dz)
        face=[[aperture(u,v) for u in us] for v in (1.,.75,.50,.25,0.)]
        surface=grid_shell(face,.0011)
        sclera=self.mesh("Göz akı."+side,surface,self.eye,"eye",side,("Göz kapama",blink))
        expression(sclera,surface,"sclera")
        gaze_fit=None
        if lid_craft and self.eye_gaze:
            from character_gaze_craft import native_gaze
            gaze_fit=native_gaze(sclera,self.normalizer)
        for upper in (True,False):
            direction=1 if upper else -1
            near=1. if upper else 0.
            rows=[]
            for factor in (0.,.20,.61,1.):
                row=[]
                for u in us:
                    x,y,z=aperture(u,near)
                    lens=max(0.,1-u*u)**.74
                    z+=direction*(.006 if upper else .0045)*(.16+.84*lens)*factor
                    row.append((x,lerp(y-.00052,self.front(x,z)-.00035,factor),z))
                rows.append(row)
            if lid_craft:
                from character_lid_craft import OrbitalRoll, authored_rows, paint
                roll=OrbitalRoll.from_traits(upper,self.traits,sign)
                rows=authored_rows(roll,aperture,self.front)
                if lid_front is not None and self.lid_expression:
                    from character_lid_attachment import LidAttachment
                    from character_lid_craft import BANDS
                    rows=LidAttachment(lid_front).apply(rows,BANDS)
            def fold(p):
                if seal is not None:
                    return seal.lid(p,aperture,upper)
                x,y,z=p
                u=max(-1.,min(1.,sign*(x-center)/width))
                lens=max(0.,1-u*u)**.74
                edge=aperture(u,near)[2]
                thickness=(.006 if upper else .0045)*(.16+.84*lens)
                influence=max(0.,min(1.,1.-abs(z-edge)/(thickness+1e-8)))
                return x,y,z+(z0+tilt*u-.0007*lens-edge)*.89*influence
            shell=grid_shell(rows,.0012)
            lid=self.mesh(("Üst" if upper else "Alt")+" göz kapağı."+side,shell,
                          self.lid,"lid",side,("Göz kapama",fold))
            expression(lid,shell,"upper" if upper else "lower")
            if not upper and seal is not None and lid_front is not None:
                from character_lid_canthus import Canthus, PROFILE as CAN_PROFILE, TAG as CAN_TAG, RESULT, SUCCESS, RETAINED
                from story_character_lids import LID_TARGETS, aperture_motion
                points = shell[0]
                expression_layers = []
                for title in LID_TARGETS:
                    posed = []
                    for x,y,z in points:
                        u=max(-1.,min(1.,sign*(x-center)/width))
                        dy,dz=aperture_motion(u,z,aperture(u,0.)[2],aperture(u,1.)[2],"lower",title)
                        posed.append((x,y+dy,z+dz))
                    expression_layers.append(posed)
                fitted = Canthus(lid_front).fit((points,[fold(p) for p in points],*expression_layers))
                if fitted.adjusted:
                    for key,source in zip(lid.data.shape_keys.key_blocks,fitted.layers,strict=True):
                        for i, p in enumerate(source):
                            position=self.unit(*p)
                            key.data[i].co=position
                            if key.name == "Temel":
                                lid.data.vertices[i].co=position
                    lid[CAN_TAG]=CAN_PROFILE
                    lid[RESULT]=SUCCESS
                else:
                    lid[RESULT]=RETAINED
            if seal is not None:
                lid[BLINK_TAG]=BLINK_PROFILE
            if lid_craft:
                paint(lid,roll,tuple(self.skin.diffuse_color),self.lid)
                if lid_front is not None and self.lid_expression:
                    from character_lid_attachment import PROFILE,TAG
                    lid[TAG]=PROFILE
            if upper:
                fine=[[(x,y-.00075,z+delta) for x,y,z in (aperture(u,1.) for u in us[2:-2])]
                      for delta in (.00005,.00056)]
                lash_shell=grid_shell(fine,.00052)
                lash_blink=blink if seal is None else lambda point:seal.lashes(point,aperture)
                lashes=self.mesh("Üst kirpik çizgisi."+side,lash_shell,self.lash,"lash",side,("Göz kapama",lash_blink))
                expression(lashes,lash_shell,"lash")
                if seal is not None:
                    lashes[BLINK_TAG]=BLINK_PROFILE
        x,y,z=aperture(.06*self.traits[4],.49)
        r=.00435*(1.+.10*self.traits[2])
        pupil_fit=None
        iris_fit=None
        for kind,name,relative,surface,dy in (("iris-edge","İris çevresi",1.,self.edge,-.00126),
            ("iris","İris",.82,self.iris,-.00146),("pupil","Göz bebeği",.46,self.pupil,-.00165)):
            if kind=="iris" and self.iris_craft_id:
                from character_iris_detail_blender import iris_mesh,paint_iris,RADII,SLICES
                verts,faces,colors=iris_mesh((x,y+dy,z),r*.94*relative,r*relative,.0010,
                                            self.iris_craft_id,side,self.iris_pigment)
                if iris_fit is not None:
                    verts=iris_fit.apply(verts,SLICES,RADII)
                disc=self.mesh(name+"."+side,(verts,faces),surface,kind,side,("Göz kapama",blink),gaze_fit=gaze_fit)
                paint_iris(disc,colors)
                if iris_fit is not None:
                    from character_pupil_craft import native_pupil,IRIS_TAG,IRIS_PROFILE
                    pupil_fit=native_pupil(disc,self.normalizer)
                    disc[IRIS_TAG]=IRIS_PROFILE
            elif kind=="pupil" and pupil_fit is not None:
                from character_pupil_craft import PROFILE, TAG
                verts,faces=iris_disc(x,y+dy,z,r*.94*relative,r*relative)
                disc=self.mesh(name+"."+side,(pupil_fit.apply(verts),faces),surface,kind,side,
                               ("Göz kapama",blink),gaze_fit=gaze_fit)
                disc[TAG]=PROFILE
            else:
                disc=self.mesh(name+"."+side,iris_disc(x,y+dy,z,r*.94*relative,r*relative),surface,kind,side,
                               ("Göz kapama",blink),gaze_fit=gaze_fit)
                if kind=="iris-edge" and lid_craft and self.iris_craft_id:
                    from character_pupil_craft import IrisRingFit,native_front
                    iris_fit=IrisRingFit(native_front(disc,self.normalizer))
        reflection=(.00049,.00043,.00018) if self.iris_craft_id else (.00078,.00071,.00028)
        self.mesh("Göz ışığı."+side,iris_disc(x-.00115,y-.00199,z+.0012,*reflection),
                  self.glint,"eye-glint",side,("Göz kapama",blink),gaze_fit=gaze_fit)

    def eyebrows(self,side,sign,x0,width,*,sculpt_front=None):
        apex={"oval":.0038,"köşeli":.0020,"ince":.0044}[self.tone]+.0008*self.traits[2]
        slope={"oval":.0012,"köşeli":-.0013,"ince":.0022}[self.tone]
        level={"dogal":1.,"duz":.38,"kemerli":1.38}[self.recipe["kas"]] if self.recipe else 1.
        if sculpt_front is not None and self.brow_expression:
            from character_brow_craft import Brow, paint, raise_attached
            profile=Brow(x0,width*1.14,sign,level*apex,slope,self.traits)
            points,faces,fields=profile.geometry(sculpt_front)
            brow=self.mesh("Kaş."+side,(points,faces),self.brow,"brow",side,
                           ("Kaş kaldır",lambda p:raise_attached(p,sculpt_front)))
            paint(brow,self.brow,self.skin,fields)
        else:
            rows=[]
            for fraction in (0.,.37,.68,1.):
                row=[]
                for i in range(19):
                    t=i/18;u=2*t-1
                    x=x0+sign*width*1.14*u
                    thick=.0037*(.27+.73*math.sin(math.pi*t)**.52)*(1.+.15*self.traits[6])
                    z=.0245+level*apex*math.sin(math.pi*t*.95)+slope*u+thick*(fraction-.5)
                    row.append((x,self.front(x,z)-.00080-.00066*math.sin(math.pi*fraction),z))
                rows.append(row)
            points,faces=grid_shell(rows,.0009)
            brow=self.mesh("Kaş."+side,(points,faces),self.brow,"brow",side,("Kaş kaldır",lambda p:(p[0],p[1]-.0008,p[2]+.0048)))
        if self.brow_expression:
            from story_character_brows import BROW_PROFILE, BROW_TARGETS, brow_point
            brow["aura_brow_expression"]=BROW_PROFILE
            for title in BROW_TARGETS:
                shape=brow.shape_key_add(name=title)
                for i,point in enumerate(points):
                    shape.data[i].co=self.unit(*brow_point(point,x0,width*1.14,sign,title,sculpt_front or self.front))

    def lips(self):
        half=.0185*(1.+.10*self.traits[3])
        def outline(u):
            bell=max(0.,1-u*u)**.80
            seam=-.033+.0014*self.traits[2]+.0016*u*u+.0009*(math.exp(-((abs(u)-.32)/.22)**2)-.45)*bell
            return half*u,seam,bell
        def smile(p):
            x,y,z=p
            gain=min(1.,abs(x)/.0185)**1.27
            return x*(1.+.034*gain),y-.00176*gain,z+.0060*gain
        for direction,surface,name,kind in ((1,self.lip_upper,"Üst dudak","lip-upper"),(-1,self.lip_lower,"Alt dudak","lip-lower")):
            rows=[]
            for f in (0.,.37,.75,1.):
                row=[]
                for i in range(25):
                    x,z,bell=outline(i/12-1.)
                    z+=direction*(.0032 if direction>0 else .0044)*max(.036,bell)*f
                    row.append((x,self.front(x,z)-(.00110+.00205*math.sin(math.pi*f))*bell-.00021,z))
                rows.append(row)
            geometry=grid_shell(rows,.00112)
            lip=self.mesh(name,geometry,surface,kind,morph=("Gülümseme",smile))
            if self.dialogue:
                from character_dialogue_blender import fitted_lip_targets
                fitted_lip_targets(lip,geometry[0],self.unit,self.front,outline)
        rows=[]
        for f in (-1.,1.):
            row=[]
            for i in range(25):
                x,z,bell=outline(i/12-1.)
                z+=f*.00047*(.24+.76*bell)
                row.append((x,self.front(x,z)-.0018*bell-.00036,z))
            rows.append(row)
        geometry=grid_shell(rows,.0006)
        inner=self.mesh("Ağız ayırımı",geometry,self.lip_seam,"lip-seam",morph=("Gülümseme",smile))
        if self.dialogue:
            from character_dialogue_blender import fitted_lip_targets
            fitted_lip_targets(inner,geometry[0],self.unit,self.front,outline)

    def ears(self,side,sign,width,scale):
        x0=sign*width;y0=.0015;z0=-.014
        self.sphere("Kulak."+side,(x0,y0,z0),(.0102*scale,.0112*scale,.0193*scale),self.skin,"ear",side)
        self.sphere("Kulak çanağı."+side,(x0+sign*.0077*scale,y0-.0036,z0+.001),
                    (.0038*scale,.0066*scale,.0120*scale),self.concha,"concha",side)
        self.sphere("Kulak çıkıntısı."+side,(x0+sign*.0105*scale,y0-.0078*scale,z0-.0033),
                    (.0022*scale,.0031*scale,.0047*scale),self.skin,"tragus",side)
        rings=[]
        centerline=[]
        for i in range(23):
            arc=-1.24+(math.tau-.96)*i/22
            x=x0+sign*(.0080+.0012*math.cos(arc))*scale
            y=y0-.001+.0077*scale*math.cos(arc); z=z0+.0142*scale*math.sin(arc)
            centerline.append((x,y,z))
            r=.00152*scale*(.64+.36*math.sin(math.pi*i/22)**.35)
            rings.append([(x+r*math.cos(t),y+r*math.cos(arc)*math.sin(t),z+r*math.sin(arc)*math.sin(t))
                          for t in (math.tau*j/8 for j in range(8))])
        self.mesh("Kulak kıvrımı."+side,loft_shell(rings,centerline[0],centerline[-1]),self.skin,"helix",side)

    def add(self,breadth,eye_center,ear_scale,*,ear_craft=False,brow_front=None,smile_surface=None,lid_front=None):
        aperture={"oval":.0150,"köşeli":.0147,"ince":.0141}[self.tone]*(1.+.10*self.traits[0])
        for side,sign in (("L",-1),("R",1)):
            self.eyes(side,sign,sign*eye_center,aperture,lid_craft=ear_craft,lid_front=lid_front)
            self.eyebrows(side,sign,sign*eye_center,aperture,sculpt_front=brow_front)
            if ear_craft:
                from character_ear_craft import create
                create(self,side,sign,.058*breadth,ear_scale)
            else:
                self.ears(side,sign,.058*breadth,ear_scale)
        if ear_craft:
            from character_lip_craft import create
            create(self,smile_surface=smile_surface)
        else:
            self.lips()
