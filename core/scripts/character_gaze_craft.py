"""Preserve layered eye detail's depth while moving over fitted orbital skin."""
from dataclasses import dataclass
import bisect
import math

PROFILE="goz-akina-oturan-bakis-1"
TAG="aura_gaze_curvature"
TRAVEL=.0032
RAIL_INSET=.00006
MAX_CURVATURE=.006


@dataclass(frozen=True)
class EyeEnvelope:
    columns:tuple[float,...]
    rails:tuple[tuple[float,float],...]
    inset:float

    @classmethod
    def from_points(cls,points,*,inset=RAIL_INSET):
        bins={}
        for x,z in points:
            if not all(math.isfinite(v) for v in (x,z)):
                raise ValueError("Göz akı gerçek kesiti sonlu olmalı.")
            bins.setdefault(x,[]).append(z)
        columns=tuple(sorted(bins))
        rails=tuple((min(bins[x]),max(bins[x])) for x in columns)
        if len(columns)!=25 or not 0.<inset<.002 or any(hi-lo<inset*2. for lo,hi in rails):
            raise ValueError("Bakış için göz akında 25 gerçek kesit gerekli.")
        return cls(columns,rails,inset)

    def within(self,x,z):
        j=bisect.bisect_right(self.columns,x)
        if not math.isfinite(z) or not 1<=j<len(self.columns):
            raise ValueError("Bakış özgün göz akının yatay sınırını geçti.")
        a,b=self.columns[j-1:j+1]
        q=(x-a)/(b-a)
        (l,h),(r,s)=self.rails[j-1:j+1]
        bottom=l+(r-l)*q+self.inset
        top=h+(s-h)*q-self.inset
        return min(top,max(bottom,z))


@dataclass(frozen=True)
class CurvedGaze:
    rails:EyeEnvelope
    front:object

    def position(self,point,sign):
        if type(sign) is not int or sign not in (-1,1):
            raise ValueError("Bakış sağa veya sola olmalı.")
        x,y,z=point
        shifted=x+sign*TRAVEL
        a=self.front(x,self.rails.within(x,z))
        b=self.front(shifted,self.rails.within(shifted,z))
        dy=b-a
        if not all(math.isfinite(v) for v in (a,b,y,dy)) or abs(dy)>MAX_CURVATURE:
            raise ValueError("Bakış göz yüzeyinden yerel derinlik sınırını aştı.")
        return shifted,y+dy,z


def native_gaze(sclera,normalizer):
    """Sclera is the actual saved mesh. Use its triangulation for both eyes."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    mesh=sclera.data
    mesh.calc_loop_triangles()
    source=tuple(tuple(v.co) for v in mesh.vertices)
    model=[normalizer(v) for v in source]
    triangles=[tuple(p.vertices) for p in mesh.loop_triangles]
    rails=EyeEnvelope.from_points((x,z) for x,_,z in model)
    tree=BVHTree.FromPolygons(model,triangles,all_triangles=True)
    along=Vector((0.,1.,0.))

    def front(x,z):
        result,*_=tree.ray_cast(Vector((x,-.15,z)),along,.23)
        if result is None:
            raise ValueError("Bakış için gerçek göz akı yüzeyine ulaşılamadı.")
        return result.y

    return CurvedGaze(rails,front)
