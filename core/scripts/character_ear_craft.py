"""A continuous original cartilage shell for the selected stylized portrait.

Coordinates are local Blender proportions of standing height: X points away
from the head, -Y is forward, and Z is up. This is authored art, not a scan or
an anatomy/medical model. Each side is one solid editable mesh with every
cartilage feature formed by actual surface displacement, not overlay objects.
"""
from __future__ import annotations

from dataclasses import dataclass
import math
from collections import Counter

from character_face_detail_blender import outward

PROFILE = "kulak-kikirdak-1"
TAG = "aura_ear_sculpt"
ANCHORS = "aura_ear_profile_um"
LAYER = "Kulak · kıkırdak renkleri"
PARTS = {"ear", "concha", "tragus", "helix"}
SIDES = 36
FRONT = (.12,.24,.36,.48,.58,.67,.75,.81,.87,.93,.97,1.)
BACK = (.83,.64,.44,.24)
REGIONS = ("Kıvrım","Çanak","İç kavis","Çıkıntı","Kulak memesi","Baş bağlantısı")


def bell(value:float, center:float, radius:float) -> float:
    return math.exp(-((value-center)/radius)**2)


def bump(u: float, v: float, x: float, y: float, sx: float, sy: float) -> float:
    return bell(u,x,sx)*bell(v,y,sy)


def clamp(value: float, minimum: float, maximum: float) -> float:
    return max(minimum,min(maximum,value))


@dataclass(frozen=True)
class Profile:
    center_x: float
    scale: float
    flare: float
    rake: float

    @classmethod
    def from_portrait(cls, width:float, scale:float, traits:tuple, side:int) -> Profile:
        # Distinguish the two ears subtly, without copying a person or
        # pretending a pose rotates the skull. All parameters are bounded.
        return cls(*[round(x,6) for x in (
            width, scale*(1.+side*.019*traits[6]),
            1.+.14*traits[5]+side*.023*(1.+traits[2]),
            .15+.15*traits[1]+side*.033*(1.+traits[3]),
        )])

    def encoded(self) -> list[int]:
        return [round(x*1_000_000) for x in (self.center_x,self.scale,self.flare,self.rake)]

    @classmethod
    def from_setting(cls, value) -> Profile:
        if type(value) is not list or len(value)!=4 or any(type(x) is not int for x in value):
            raise ValueError("Kulak biçim ayarları geçersiz.")
        profile=cls(*(x/1_000_000 for x in value))
        if not (.045<=profile.center_x<=.068 and .84<=profile.scale<=1.17
                and .80<=profile.flare<=1.20 and -.10<=profile.rake<=.40):
            raise ValueError("Kulak biçim ölçüleri portre bütçesi dışında.")
        return profile


@dataclass(frozen=True)
class PartPoint:
    coord: tuple[float,float,float]
    region: tuple[float,float,float,float,float,float]
    pigment: tuple[float,float,float]


def _outer_plane(r:float,t:float) -> tuple[float,float]:
    u=r*math.cos(t); v=r*math.sin(t)
    # Pinch the bottom into a distinct, soft pendant lobule; upper cartilaginous
    # area is broader, and the superior pole curls toward the face.
    taper=1.+.12*v-.15*max(0.,-v)**2
    return .0127*u*taper-.0030*v+.0012*max(0.,-v)**3, .0220*v+.00145*u


def _surface_point(r:float,t:float,p:Profile,side:int,front:bool) -> PartPoint:
    u=r*math.cos(t); v=r*math.sin(t)
    y,z=_outer_plane(r,t)
    s=p.scale
    taper=max(0.,1.-r*r)
    # Cartilage differential is all on the same side of one disc. Interior
    # profiles are not separate patches and share the outer rim with the back.
    bell_r=bell(r,.85,.115)
    helix=bell_r*(.51+.49*clamp((v+.7)/.40,0.,1.))
    concha=bump(u,v,-.24,-.11,.36,.44)
    hinge=bump(u,v,-.60,-.18,.27,.39)
    fork_bell=bell(v,.33,.31)
    next_split=max(0.,v-.16)
    inner_a=bell(u,.19-.39*next_split,.145)
    inner_b=bell(u,.19+.56*next_split,.136)
    antihelix=max(inner_a,inner_b)*fork_bell*taper*1.23
    crus=bump(u,v,-.10,.30,.39,.100)
    tragus=bump(u,v,-.67,-.27,.20,.21)
    anti_tragus=bump(u,v,.09,-.42,.23,.17)
    lobe=bump(u,v,-.05,-.76,.54,.24)
    # Every amplitude joining the perimeter vanishes there; use a continuous
    # baseline and finite interior thickness instead of intersecting lobes.
    shared=.0027+(.0027*p.flare+.0023*p.rake)*u-.0007*v
    if front:
        relief=taper*(.00585+.0080*helix-.0074*concha+.0062*antihelix+
                       .0047*crus+.0085*tragus+.0034*anti_tragus+.0043*lobe)
        outward_x=shared+relief
        warm=.58*lobe+.39*helix+.45*antihelix
        cool=.74*concha+.17*hinge
        pigment=(.032*warm-.029*cool,-.025*warm-.031*cool,-.022*warm-.024*cool)
        regions=(helix,concha,max(antihelix,crus),tragus,lobe,0.)
    else:
        mount=taper*(.0102+.0029*hinge)
        outward_x=shared-mount
        pigment=(0.,-.003*hinge,-.005*hinge)
        regions=(0.,0.,0.,0.,0.,taper)
    return PartPoint((side*(p.center_x+s*outward_x),.0015+s*y,-.014+s*z),
        tuple(clamp(w,0.,1.) for w in regions),pigment)


def shell(profile:Profile, side:int) -> tuple[list[PartPoint],list[tuple[int,...]]]:
    if type(side) is not int or side not in (-1,1):
        raise ValueError("Kulak tarafı sol ya da sağ olmalı.")
    front=[_surface_point(r,math.tau*i/SIDES,profile,side,True) for r in FRONT for i in range(SIDES)]
    back=[_surface_point(r,math.tau*i/SIDES,profile,side,False) for r in BACK for i in range(SIDES)]
    points=[*front,*back,_surface_point(0.,0.,profile,side,True),_surface_point(0.,0.,profile,side,False)]
    faces=[]
    # Shared perimeter ring: no hidden detached helix, concha or tragus.
    for j in range(len(FRONT)+len(BACK)-1):
        for i in range(SIDES):
            k=(i+1)%SIDES
            faces.append((j*SIDES+i,j*SIDES+k,(j+1)*SIDES+k,(j+1)*SIDES+i))
    source=len(points)-2
    for i in range(SIDES):
        k=(i+1)%SIDES
        faces.extend(((source,k,i),(source+1,source-SIDES+i,source-SIDES+k)))
    _,faces=outward([p.coord for p in points],faces)
    return points,faces


def landmarks(profile:Profile, side:int) -> dict[str,tuple[float,float,float]]:
    """Named cross-section points from the same analytic field, not painted marks."""
    samples={
        "canak":(.24,21,True),"kivrim":(.87,8,True),"ic-kavis":(.48,6,True),
        "cikinti":(.75,20,True),"meme":(.81,27,True),"arka-bag":(.24,21,False),
    }
    return {key:_surface_point(r,math.tau*i/SIDES,profile,side,front).coord
            for key,(r,i,front) in samples.items()}


def topology(vertices:list[tuple], triangles:list[tuple[int,int,int]]) -> tuple[int,int,float]:
    """Independently verify one connected, closed oriented manifold after GLB welding."""
    if not vertices or not triangles:
        raise ValueError("Kulak ağı boş.")
    canonical={}
    mapping=[]
    points=[]
    for point in vertices:
        if len(point)!=3 or not all(math.isfinite(x) and abs(x)<3 for x in point):
            raise ValueError("Kulak ağı sonlu yerel konumlardan oluşmalı.")
        mark=tuple(round(x*1_000_000) for x in point)
        if mark not in canonical:
            canonical[mark]=len(points)
            points.append(point)
        mapping.append(canonical[mark])
    uses=Counter()
    directed=Counter()
    adjacent=[set() for _ in points]
    volume=0.
    unique_faces=set()
    for triangle in triangles:
        if len(triangle)!=3 or any(type(x) is not int or not 0<=x<len(vertices) for x in triangle):
            raise ValueError("Kulak GLB üçgeni ağ dışında.")
        indices=tuple(mapping[i] for i in triangle)
        signature=tuple(sorted(indices))
        if len(set(indices))!=3 or signature in unique_faces:
            raise ValueError("Kulak ağında üst üste veya çökmüş üçgen var.")
        unique_faces.add(signature)
        for a,b in zip(indices,(*indices[1:],indices[0])):
            uses[min(a,b),max(a,b)]+=1
            directed[a,b]+=1
            adjacent[a].add(b)
            adjacent[b].add(a)
        # Recenter for robust oriented volume, even around the crown.
        (a,b,c)=[[x-o for x,o in zip(points[i],points[0])] for i in indices]
        u=[p-q for p,q in zip(b,a,strict=True)]
        v=[p-q for p,q in zip(c,a,strict=True)]
        folded=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]]
        if sum(x*x for x in folded)<1.e-19:
            raise ValueError("Kulak ağında yüzeysiz üçgen var.")
        volume+=((a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+
                 a[2]*(b[0]*c[1]-b[1]*c[0]))/6.)
    if any(n!=2 or directed[a,b]!=1 or directed[b,a]!=1 for (a,b),n in uses.items()):
        raise ValueError("Kulak kabuğu kesik veya yüzey yönü bozuk.")
    if len(points)-len(uses)+len(triangles)!=2 or volume<=1e-8:
        raise ValueError("Kulak kabuğu tek pozitif hacim olmalı.")
    seen={0}
    pending=[0]
    while pending:
        for i in adjacent[pending.pop()]-seen:
            seen.add(i)
            pending.append(i)
    if len(seen)!=len(points):
        raise ValueError("Kulak kabuğunda ayrık bileşen var.")
    return len(points),len(triangles),volume


def ear_hair_clearance(point:tuple[float,float,float], scale:float) -> tuple[float,float,float]:
    """Tuck the approved high-detail cut around the physical helix opening.

    Redirect the closed scalp and its normal strand guides, not a cut-out or a
    detached shadow patch. All crown/forehead/neck sources remain untouched.
    y/z transitions are compact and continuous, and vertical atlas ordering
    stays monotonic because the gain is bounded strictly below 1.
    """
    x,y,z=point
    horizon=-.014+.027*scale
    if z>=horizon:
        return point
    def blend(edge0,edge1,value):
        k=clamp((value-edge0)/(edge1-edge0),0.,1.)
        return k*k*(3.-2.*k)
    band=1.-blend(.013*scale,.035*scale,abs(y-.0015))
    side=blend(.034,.048,abs(x))
    # lower parts of sideburns away from the aperture still follow the
    # original shape; no new hair recipe/material/strand is substituted.
    taper=blend(-.079,-.061,z)
    weight=.97*band*side*taper
    return (x,y,z+(horizon-z)*weight)


def color_at(pigment:tuple[float,float,float], base) -> tuple[float,float,float,float]:
    return tuple(clamp(a+b,.014,.96) for a,b in zip(base[:3],pigment,strict=True))+(1.,)


def create(details, side:str, sign:int, width:float, scale:float):
    profile=Profile.from_portrait(width,scale,details.traits,sign)
    points,faces=shell(profile,sign)
    obj=details.mesh("Kulak · biçimli kıkırdak."+side,([p.coord for p in points],faces),details.skin,"ear",side)
    obj[TAG]=PROFILE
    obj[ANCHORS]=profile.encoded()
    for k,name in enumerate(REGIONS):
        group=obj.vertex_groups.new(name=name)
        for n,sample in enumerate(points):
            if sample.region[k]>.05:
                group.add([n],sample.region[k],"REPLACE")
    paint=obj.data.color_attributes.new(name=LAYER,type="FLOAT_COLOR",domain="POINT")
    obj.data.color_attributes.active_color=paint
    for sample,entry in zip(points,paint.data,strict=True):
        entry.color=color_at(sample.pigment,details.skin.diffuse_color)
    finish=details.skin.copy()
    finish.name="Kulak · yerel kıkırdak tonu."+side
    obj.data.materials[0]=finish
    shader=finish.node_tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value=.67
    shader.inputs["Metallic"].default_value=0.
    shader.inputs["Base Color"].default_value=(1.,1.,1.,1.)
    vertex=finish.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex.layer_name=LAYER
    vertex.label="Kıvrım ve çanak · düzenlenebilir ten"
    finish.node_tree.links.new(vertex.outputs["Color"],shader.inputs["Base Color"])
    return obj
