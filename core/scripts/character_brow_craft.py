"""One fitted sculpted brow shell per side, with original directional grain."""
from dataclasses import dataclass
import math

PROFILE = "yerlesik-kas-lifi-1"
TAG = "aura_brow_contour"
LAYER = "Kaş lif tonu"
COLUMNS = 37
ROWS = (0., .13, .30, .51, .72, .89, 1.)
THICKNESS = .00215
ROUGHNESS = .74
MAX_RISE = .00175


def clamp(a, lo=0., hi=1.):
    return min(hi, max(lo, a))


@dataclass(frozen=True)
class Surface:
    depth:float
    grain:float
    body:float
    fade:float


@dataclass(frozen=True)
class Brow:
    center:float
    width:float
    sign:int
    apex:float
    slope:float
    traits:tuple

    def __post_init__(self):
        if (not .011 <= abs(self.center) <= .045 or not .011 <= self.width <= .023
            or self.sign not in (-1,1) or self.center*self.sign<=0.
            or not .0003 <= self.apex <= .009 or not -.004 <= self.slope <= .004
            or len(self.traits)!=7 or any(not math.isfinite(x) or abs(x)>1 for x in self.traits)):
            raise ValueError("Kaş yüzeye yerleşmek için tanımlı portre oranlarında olmalı.")

    def section(self,t,f):
        jaw,skull,bridge,cheek,eye,ear,crown=self.traits
        envelope=math.sin(math.pi*t)
        fade=envelope**.6
        body=math.sin(math.pi*f)**.82
        # The medial tufts lift; lateral tufts sweep toward the tail. Gentle
        # pitch drift and asymmetric phases stop the ridges looking stamped.
        drift=(12.7 + .9*crown)*t + .34*t*t + .11*math.sin(math.tau*t)
        rake=(.51+.21*t+.08*eye)*(f-.50)
        phase=drift-rake+.19*self.sign*ear+.13*cheek
        grain=(.5+.5*math.cos(math.tau*phase))**3.25
        rise=.00022+body*(.00069+.00042*fade)+.00033*grain*body*fade
        return Surface(rise,grain,body,fade)

    def geometry(self,front):
        from character_face_detail_blender import grid_shell
        rows=[]
        fields=[]
        for f in ROWS:
            layer=[]
            for i in range(COLUMNS):
                t=i/(COLUMNS-1)
                u=2.*t-1.
                mantle=(.20+.80*math.sin(math.pi*t)**.64)*(1.+.14*self.traits[6])
                x=self.center+self.sign*self.width*u
                # A shallow taper that holds the authored straight/arched/standard profile.
                z=.0245+self.apex*math.sin(math.pi*t*.95)+self.slope*u+.0037*mantle*(f-.5+.13*t)
                sample=self.section(t,f)
                y=front(x,z)
                if not math.isfinite(y) or not -.11<y<-.008:
                    raise ValueError("Kaşın özgün alın çapası ölçülemedi.")
                layer.append((x,y-sample.depth,z))
                fields.append(sample)
            rows.append(layer)
        points,faces=grid_shell(rows,THICKNESS)
        return points,faces,(*fields,*fields)

    @staticmethod
    def pigment(base,skin,field):
        # Reflectance is embedded on the same closed, skinned model, not an
        # alpha billboard or a different shader for each strand. Exterior
        # edges borrow slight surrounding skin; mid strands retain hair hue.
        halo=.020+.092*(1.-field.body)*(.66+.34*field.fade)
        bristle=field.body*field.fade*(.013+.033*field.grain)
        return tuple(clamp((1.-halo)*b+halo*s+c*bristle,.006,.93)
                     for b,s,c in zip(base[:3],skin[:3],(1.,.72,.44),strict=True))+(1.,)


def native_forehead(obj,height,origin):
    """Sample the final authored neutral garment-free skin, not its loft estimate."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    mesh=obj.data
    points=[v.co.copy() for v in mesh.vertices]
    faces=[tuple(poly.vertices) for poly in mesh.polygons]
    tree=BVHTree.FromPolygons(points,faces)
    forward=Vector((0.,1.,0.))
    def sample(x,z):
        anchor=Vector((x*height,-.16*height,(z+origin)*height))
        location,*_=tree.ray_cast(anchor,forward,.25*height)
        if location is None:
            raise ValueError("Kaş işçiliği gerçek alın yüzeyinde bir temas noktası bulamadı.")
        return location.y/height
    return sample


def raise_attached(p,front):
    x,y,z=p
    zz=z+.0048
    return (x,y+front(x,zz)-front(x,z),zz)


def paint(obj,brow,skin,fields):
    paint=obj.data.color_attributes.new(name=LAYER,type="FLOAT_COLOR",domain="POINT")
    obj.data.color_attributes.active_color=paint
    for target,field in zip(paint.data,fields,strict=True):
        target.color=Brow.pigment(brow.diffuse_color,skin.diffuse_color,field)
    mat=brow.copy()
    mat.name="Kaş · biçimli lif ve kök tonu"
    obj.data.materials[0]=mat
    shader=mat.node_tree.nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value=ROUGHNESS
    shader.inputs["Metallic"].default_value=0.
    shader.inputs["Base Color"].default_value=(1.,1.,1.,1.)
    vertex=mat.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex.layer_name=LAYER
    vertex.label="Kaş teli ve alın geçişi"
    mat.node_tree.links.new(vertex.outputs["Color"],shader.inputs["Base Color"])
    obj[TAG]=PROFILE
