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
    def __init__(self, mesh, *, exterior_vertices=None):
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
        self._exterior=None
        if exterior_vertices is not None:
            if type(exterior_vertices) is not int or len(points)!=2*exterior_vertices:
                raise ValueError("Saç yüzeyinin iç ve dış bölgeleri eşleşmiyor.")
            outer=[face for face in triangles if max(face)<exterior_vertices]
            if len(outer) < exterior_vertices:
                raise ValueError("Saç örtüsünün dış üçgenleri bulunamadı.")
            self._exterior=BVHTree.FromPolygons(points[:exterior_vertices],outer,all_triangles=True)

    def vector(self, point):
        return self._vector(point)

    def closest(self, point, *, exterior=False) -> Measurement:
        target=self._vector(point)
        tree=self._exterior if exterior and self._exterior is not None else self._tree
        surface,normal, _, distance=tree.find_nearest(target)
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



def _centroid(points):
    return sum(points,points[0]*0.)/len(points)


def _neighborhood(surface,skin,center,normal,lateral,previous,following,width,thickness,height,*,end,index):
    """Retry only a failed section on a nearby *real outer* facet.

    A short feather turn at a rim may be tangent to the only currently
    sampled facet. We re-anchor on a neighboring exterior triangle, not on
    the skirt or the skin, and still run the original interior/relief gates.
    Bound tangential displacement and maintain forward centerline ordering.
    """
    base_guide=following-previous
    if base_guide.length_squared<1.e-10:
        return None
    fore=base_guide.normalized()
    gap=(following-center).length if index==0 else (center-previous).length if end else min(
        (following-center).length,(center-previous).length)
    forward_budget=min(gap*(.76 if end else .48),height*.0026)
    if forward_budget<.00012*height:
        return None
    limit=height*(.0038 if end else .0032)
    if index==0:
        along_offsets=(0.,.26,.53,.78)
    elif end:
        along_offsets=(0.,-.26,-.53,-.78)
    else:
        along_offsets=(0.,.31,-.31,.59,-.59)
    for lateral_scale in (0.,.36,-.36,.68,-.68,1.,-1.):
        lateral_offset=height*lateral_scale*.0019
        for fore_scale in along_offsets:
            candidate=surface.closest(center+fore*(fore_scale*forward_budget)+lateral*lateral_offset,exterior=True)
            at=candidate.point
            if (at-center).length>limit or (at-center).dot(fore)>forward_budget or (center-at).dot(fore)>forward_budget:
                continue
            if candidate.normal.dot(normal)<-.30 and not end:
                # A body section cannot double back across a folded cap edge.
                continue
            axis=fore-candidate.normal*fore.dot(candidate.normal)
            if axis.length_squared<1.e-10:
                continue
            cross=candidate.normal.cross(axis).normalized()
            if cross.dot(lateral)<0:
                cross=-cross
            toward=(following-at if index==0 else previous-at).normalized()
            for factor in (1.,.80,.65,.52):
                ring=_cross_section((at,candidate.normal,cross),width,thickness,factor)
                placed=_placement(ring,surface,skin,candidate.normal,height,anchor=end,along=toward)
                if placed is None:
                    continue
                actual=_centroid(placed)
                if ((actual-center).length>limit or abs((actual-center).dot(fore))>forward_budget or
                    (index>0 and (actual-previous).dot(fore)<=.00006*height) or
                    (not (end and index>0) and (following-actual).dot(fore)<=.00006*height)):
                    continue
                return placed
    return None


@dataclass(frozen=True)
class AttachmentPath:
    rings:list
    recovered:bool


def _assemble_rings(surface:Surface,skin:Surface,samples,sections,height):
    """Tube rings supported on their actual cap; preserve path/phase and count."""
    points=[surface.closest(sample[0]) for sample in samples]
    if len(points)!=len(sections) or not 8<=len(points)<=24:
        raise ValueError("Saç kılavuzu kesit sayısı geçersiz.")
    result=[]
    previous=None
    reseated=False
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
            shifted=_neighborhood(surface,skin,center,normal,lateral,a,b,width,thickness,height,end=end,index=i)
            if shifted is None:
                reason=f"Saç tutamının {i+1}. kesiti yerel örtüye güvenilir biçimde oturmadı."
                if end and i>0:
                    raise _UnseatedTip(reason)
                raise HairAttachmentLimit(reason)
            result.append([tuple(x) for x in shifted])
            reseated=True
    return AttachmentPath(result,reseated)

class _UnseatedTip(HairAttachmentLimit):
    """The ordinary tube has a suitable body but its tapered end floats."""


def _trim_taper(surface:Surface,samples,height:float):
    """Resample the same final guide arc, not a shortcut across the skull.

    Keep the total and ordered stations. Only the six tail-side guide
    intervals can be shortened, when their real ending cannot be seated.
    """
    prefix=len(samples)-7
    if prefix<1:
        return
    line=[surface.vector(row[0]) for row in samples[prefix:]]
    distances=[0.]
    for a,b in zip(line,line[1:]):
        step=(b-a).length
        if not math.isfinite(step) or step<.00007*height:
            return
        distances.append(distances[-1]+step)
    original=distances[-1]
    for trim in (.0010,.0018,.0027,.0034,.0042,.0048):
        removal=height*trim
        if removal>.42*original:
            break
        factor=(original-removal)/original
        shortened=list(samples[:prefix])
        for item,position in enumerate(distances):
            target=position*factor
            edge=next((i for i in range(len(distances)-1) if distances[i]<=target<distances[i+1]),None)
            if edge is None:
                break
            alpha=(target-distances[edge])/(distances[edge+1]-distances[edge])
            pose=line[edge].lerp(line[edge+1],alpha)
            shortened.append((tuple(pose),*samples[prefix+item][1:]))
        if len(shortened)==len(samples):
            yield shortened


def attachment_path(surface:Surface,skin:Surface,samples,sections,height) -> AttachmentPath:
    """Seat the normal guide first; retire any tail edit that cannot prove contact."""
    try:
        return _assemble_rings(surface,skin,samples,sections,height)
    except _UnseatedTip as original:
        for shortened in _trim_taper(surface,samples,height):
            try:
                accepted=_assemble_rings(surface,skin,shortened,sections,height)
                return AttachmentPath(accepted.rings,True)
            except HairAttachmentLimit:
                # The shortened path is never committed partially.
                continue
        raise original


def attached_rings(surface:Surface,skin:Surface,samples,sections,height):
    return attachment_path(surface,skin,samples,sections,height).rings


def _segment_hits(first,other):
    from mathutils.geometry import intersect_ray_tri

    for a,b in zip(first,first[1:]+first[:1]):
        path=b-a
        if path.length<1.e-7:
            continue
        direction=path.normalized()
        hit=intersect_ray_tri(*other,direction,a,True)
        if hit is not None and 1.e-7<(hit-a).dot(direction)<path.length-1.e-7:
            yield hit


def visible_overlap(mesh,rings_count,cap,skin,height,*,triangles=None):
    """Count witnessed crossings of separated tube sections above both surfaces.

    Overlapping axis-aligned boxes, connected neighbors, and intentional
    hidden contacts inside the cap are not counted as visible fold artifacts.
    Triangles from a caller's native mesh allow an independent check.
    """
    from mathutils.bvhtree import BVHTree

    points,faces=mesh
    if len(points)!=rings_count*RING_SECTIONS:
        raise ValueError("Saç kesitleri görünür kırışma eşiğiyle eşleşmiyor.")
    points=[cap.vector(row) for row in points]
    if triangles is None:
        triangles=[(face[0],face[i],face[i+1]) for face in faces for i in range(1,len(face)-1)]
    tree=BVHTree.FromPolygons(points,triangles,all_triangles=True)
    station=[sum(i//RING_SECTIONS for i in tri)/3. for tri in triangles]
    count=0
    for a,b in tree.overlap(tree):
        if a>=b or abs(station[a]-station[b])<=1.1 or set(triangles[a]).intersection(triangles[b]):
            continue
        first=[points[i] for i in triangles[a]]
        other=[points[i] for i in triangles[b]]
        hits=(*_segment_hits(first,other),*_segment_hits(other,first))
        if any(cap.signed(q)>height*.00016 and skin.signed(q)>height*.000025 for q in hits):
            count+=1
    return count


def refine_recovered_tube(surface,skin,samples,sections,height,ordinary,form):
    """Prefer a cleaner narrow cross-section only with proven equal contact.

    This refinement is explicitly applied only to a haircut whose prior route
    needed recovery. The original compatible 20 hairstyles are untouched.
    """
    best=ordinary
    baseline=visible_overlap(form(best.rings),len(best.rings),surface,skin,height)
    if baseline==0:
        return best
    for lateral_scale in (.89,.79,.69):
        narrow=[(width*lateral_scale,thickness) for width,thickness in sections]
        try:
            candidate=attachment_path(surface,skin,samples,narrow,height)
        except HairAttachmentLimit:
            continue
        crossing=visible_overlap(form(candidate.rings),len(candidate.rings),surface,skin,height)
        if crossing<baseline:
            best,baseline=candidate,crossing
            if crossing==0:
                break
    return best
