"""Fit selected stylized hair to its actual editable face and scalp triangles.

No imported mesh, texture, anatomy inference, global offsets or detached card
geometry. These bounded corrections operate only on the owner-selected v2
portrait; original unselected curls use their historical generation path.
"""
from __future__ import annotations

from dataclasses import dataclass
import math

PROFILE = "saca-yapisan-kilavuz-1"
TAG = "aura_haircraft_attachment"
STATUS = "aura_haircraft_attachment_status"
APPLIED = "uygulandi"
PRESERVED = "kaynak-korundu"
REASON = "aura_haircraft_attachment_reason"
GEOMETRY_LIMIT = "geometri-siniri"
RING_SECTIONS = 8
SKIN_TARGET = .00120
SKIN_MINIMUM = .00026
MAX_SCALP_PUSH = .016
CONTACT = .00008
PRESENT = .00022


class HairAttachmentLimit(ValueError):
    """The authored hairstyle has no accepted fit within its original budget."""


def _bounded(candidate, original, limit):
    move=candidate-original
    return original+move.normalized()*(limit-1.e-6) if move.length>limit else candidate


@dataclass(frozen=True)
class Measurement:
    point: object
    normal: object
    signed: float


class Surface:
    """Bounded local BVH from the same Blender mesh that is packaged."""
    def __init__(self, mesh):
        from mathutils.bvhtree import BVHTree
        from mathutils import Vector

        mesh.calc_loop_triangles()
        points=[v.co.copy() for v in mesh.vertices]
        triangles=[tuple(t.vertices) for t in mesh.loop_triangles]
        if not (32 <= len(points) <= 4000 and 30 <= len(triangles) <= 8000 and
                all(all(math.isfinite(x) and abs(x)<4.5 for x in point) for point in points)):
            raise ValueError("Portre yüzeyi yerel saç yerleşim bütçesi dışında.")
        self._tree=BVHTree.FromPolygons(points,triangles,all_triangles=True)
        self._vector=Vector

    def vector(self, point):
        return self._vector(point)

    def closest(self, point) -> Measurement:
        target=self._vector(point)
        surface,normal, _, distance=self._tree.find_nearest(target)
        if surface is None or normal is None or distance is None or not math.isfinite(distance):
            raise ValueError("Saç yüzeyinin yerel kesiti ölçülemedi.")
        return Measurement(surface,normal,(target-surface).dot(normal))

    def signed(self, point) -> float:
        return self.closest(point).signed


def _side_normal(vector, measurement, height):
    n=measurement.normal
    if abs(vector.x)>height*.034 and abs(vector.y-height*.0015)<height*.025 and vector.z<height*.937:
        # Keep the preauthored ear tuck: raising (not dropping) the lower
        # edge is acceptable, but never push its fitting over the cartilage.
        n=type(vector)((n.x,n.y,max(0.,n.z)))
        if n.length_squared>1.e-5:
            n.normalize()
        else:
            n=measurement.normal
    return n


def _cell_triangles(rows):
    # Check both possible diagonals of each quad, independent of external
    # tesselators' diagonal tie-breaking on high curvature temple sections.
    width=len(rows[0])
    for j in range(len(rows)-1):
        for i in range(width):
            k=(i+1)%width
            corners=((j,i),(j,k),(j+1,k),(j+1,i))
            for a,b,c in ((0,1,2),(0,2,3),(0,1,3),(1,2,3)):
                yield tuple(corners[n] for n in (a,b,c))


def _test_points(a,b,c):
    return ((a+b+c)/3.,(a+b)/2.,(a+c)/2.,(b+c)/2.)


def fit_outer_rows(rows, height:float, skin:Surface):
    """Fit the hair cap outside the real skull and protect its authored outline.

    Preserve input topology and most untouched silhouette samples. Only
    directions of measured clipping, and immediately neighboring smoothing
    samples, are corrected. Clip at hard bounds instead of replacing a cut.
    """
    if not (.8<=height<=2.4) or not (4<=len(rows)<=18 and len(rows[0]) in (32,36,48,64)
        and all(len(row)==len(rows[0]) for row in rows)):
        raise ValueError("Kapalı saç örtüsü veya karakter boyu geçersiz.")
    src=[[skin.vector(p) for p in row] for row in rows]
    fitted=[[p.copy() for p in row] for row in src]
    width=len(src[0])
    target=height*SKIN_TARGET
    capacity=height*MAX_SCALP_PUSH
    for j,row in enumerate(src):
        for i,point in enumerate(row):
            measurement=skin.closest(point)
            if measurement.signed < target:
                lift=_side_normal(point,measurement,height)*(target-measurement.signed)
                fitted[j][i]=_bounded(point+lift,point,capacity)
    # A single controlled local blend avoids a hard transition where an
    # otherwise successful neighboring sample did not need projection.
    zero=skin.vector((0.,0.,0.))
    differences=[[q-p for p,q in zip(a,b,strict=True)] for a,b in zip(src,fitted,strict=True)]
    for j in range(1,len(fitted)-1):
        for i in range(width):
            current=differences[j][i]
            near=sum((differences[k][l] for k,l in
                      ((j,(i-1)%width),(j,(i+1)%width),(j-1,i),(j+1,i))),zero)*.25
            delta=near-current
            if (delta.length>0. and near.length>current.length):
                delta=delta.normalized()*min(.00068*height,.35*delta.length)
                measured=skin.closest(fitted[j][i])
                if delta.dot(measured.normal)>0:
                    fitted[j][i]=_bounded(fitted[j][i]+delta,src[j][i],capacity)
    triangles=list(_cell_triangles(src))
    for _ in range(7):
        correction={}
        min_allowed=SKIN_MINIMUM*height
        for keys in triangles:
            corners=[fitted[j][i] for j,i in keys]
            for point in _test_points(*corners):
                nearest=skin.closest(point)
                if nearest.signed>=min_allowed:
                    continue
                need=min_allowed-nearest.signed
                for j,i in keys:
                    key=j,i
                    if key not in correction or correction[key].length<need:
                        correction[key]=_side_normal(fitted[j][i],nearest,height)*need
        if not correction:
            break
        for (j,i),change in correction.items():
            fitted[j][i]=_bounded(fitted[j][i]+change*1.14,src[j][i],capacity)
    if any((new-old).length>capacity for before,after in zip(src,fitted,strict=True)
           for old,new in zip(before,after,strict=True)):
        raise HairAttachmentLimit("Saç örtüsü mevcut başa düzenleme sınırında uydurulamadı.")
    if any(skin.signed(q)<-.00010*height for row in fitted for q in row):
        raise HairAttachmentLimit("Saç örtüsünde başa gömülü yüzey kaldı.")
    if any(skin.signed(q)<-.00014*height for tri in triangles
           for q in _test_points(*(fitted[j][i] for j,i in tri))):
        raise HairAttachmentLimit("Saç örtüsü kesitinde başla örtüşen yama kaldı.")
    return [[tuple(p) for p in row] for row in fitted]


def _cross_section(points, width, thickness, tangent_scale=1.):
    center,normal,lateral=points
    return [center+lateral*(width*tangent_scale*math.cos(phase))+normal*(thickness*math.sin(phase))
            for phase in (math.tau*i/RING_SECTIONS for i in range(RING_SECTIONS))]


def _translated(crossing, vector, distance):
    return [item+vector*distance for item in crossing]


def _placement(section,surface,skin,normal,height,*,anchor:bool,along):
    """Seat roots/tips and retain positive relief, never a floating filament.

    Use signed measurements on the actual triangulated watertight scalp;
    roots finish entirely inside the shell, so no transparent hovering cap
    is possible. Outside vertices must also remain outside the face mesh.
    """
    if anchor:
        # Rounded rims can be nearly tangent to one coordinate direction.
        # Search several inward axes and a bounded shoulder along the same
        # approved guide, using actual interior distances for every point.
        center=sum(section,normal*0.)/len(section)
        radial=type(normal)((-center.x,-center.y,0.))
        if radial.length_squared>1.e-10:
            radial.normalize()
        else:
            radial=-normal
        axes=(-normal,radial,(-normal+radial).normalized())
        for shoulder in (0.,.0004,.0008,.0012,.0018):
            start=_translated(section,along,shoulder*height)
            for inward in axes:
                for depth in (.00045,.00060,.00078,.00100,.00123,.00150,.00185,.00224,.00265,.00302):
                    candidate=_translated(start,inward,depth*height)
                    distances=[surface.signed(p) for p in candidate]
                    if max(distances)<-CONTACT*height and min(distances)>-.0034*height:
                        return candidate
        return None
    lift=0.
    bounds=(-.0047*height,.0025*height)
    for _ in range(8):
        distances=[surface.signed(p) for p in section]
        lowest,highest=min(distances),max(distances)
        if lowest<CONTACT*-height and highest>PRESENT*height:
            # The enclosing cap is the sole contact surface; no tip
            # is tucked behind an already visible skin patch.
            if all(skin.signed(q)>=-.00010*height for q,signed in zip(section,distances,strict=True)
                   if signed>PRESENT*.65*height):
                return section
        if lowest>-CONTACT*height:
            delta=-CONTACT*1.6*height-lowest
        elif highest<PRESENT*height:
            delta=PRESENT*1.2*height-highest
        else:
            delta=0.
        wanted=lift+delta
        if not bounds[0]<=wanted<=bounds[1] or abs(delta)<.000003*height:
            break
        section=_translated(section,normal,delta)
        lift=wanted
    return None



def attached_rings(surface:Surface,skin:Surface,samples,sections,height):
    """Tube rings supported on their actual cap; preserve path/phase and count."""
    points=[surface.closest(sample[0]) for sample in samples]
    if len(points)!=len(sections) or not 8<=len(points)<=24:
        raise ValueError("Saç kılavuzu kesit sayısı geçersiz.")
    result=[]
    previous=None
    for i,(current,(width,thickness)) in enumerate(zip(points,sections,strict=True)):
        center,normal=current.point,current.normal
        a=points[max(0,i-1)].point
        b=points[min(len(points)-1,i+1)].point
        tangent=b-a
        tangent-=normal*tangent.dot(normal)
        if tangent.length_squared<1.e-10:
            raise HairAttachmentLimit("Saç kılavuzu komşu üçgenlerde teğetini kaybetti.")
        tangent.normalize()
        lateral=normal.cross(tangent).normalized()
        if previous is not None and lateral.dot(previous)<0:
            lateral=-lateral
        previous=lateral
        end=i in (0,len(points)-1)
        toward=(b-center if i==0 else a-center).normalized()
        for factor in (1.,.80,.65,.52):
            ring=_cross_section((center,normal,lateral),width,thickness,factor)
            placement=_placement(ring,surface,skin,normal,height,anchor=end,along=toward)
            if placement is not None:
                result.append([tuple(x) for x in placement])
                break
        else:
            raise HairAttachmentLimit(f"Saç tutamının {i+1}. kesiti yerel örtüye güvenilir biçimde oturmadı.")
    return result
