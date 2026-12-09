"""Fit an editable pupil shell to the real, selected sculpted iris."""
from dataclasses import dataclass
import math

PROFILE = "irise-oturan-gozbebegi-1"
TAG = "aura_pupil_attachment"
IRIS_TAG = "aura_iris_ring_attachment"
IRIS_PROFILE = "cevreye-oturan-iris-1"
SLICES=24
RINGS=5
SURFACE_RINGS=3
MAX_SHIFT=.00085
CLEARANCE=(.00023,.00021,.00017)
CENTER_CLEARANCE=.00025
FRONT_RADIUS_BOUND=.010
MAX_IRIS_SHIFT=.00034


@dataclass(frozen=True)
class PupilFit:
    """Preserve the editable shell and exact elliptical silhouette.

    The inner cap follows the true artist mesh instead of using an
    intersecting convex lens. Stable clearance across local triangles
    avoids the stepped edge that is otherwise exposed by iris fibers.
    """
    iris_front: object

    def apply(self,source):
        if len(source)!=SLICES*RINGS+2:
            raise ValueError("Göz bebeğinin özgün düzenlenebilir kabuğu gerekli.")
        revised=list(source)
        center=SLICES*RINGS
        cap=(*range(SLICES*SURFACE_RINGS),center)
        for i in cap:
            x,y,z=source[i]
            if not all(map(math.isfinite,(x,y,z))) or max(abs(x-source[center][0]),abs(z-source[center][2]))>FRONT_RADIUS_BOUND:
                raise ValueError("Göz bebeğinin özgün yakın kesiti geçerli değil.")
            gap=CENTER_CLEARANCE if i==center else CLEARANCE[i//SLICES]
            contact=self.iris_front(x,z)
            new=contact-gap
            if not math.isfinite(new) or abs(new-y)>MAX_SHIFT:
                raise ValueError("Göz bebeği irisin güvenli temas sınırını geçti.")
            revised[i]=(x,new,z)
        return revised



@dataclass(frozen=True)
class IrisRingFit:
    """Keep the pigment-bearing fibres ahead of their real limbal shell.

    The noise is retained wherever both surfaces are already separated.
    Only bound front values travel; original ellipse, backside and all
    painted colors stay as the artist authored them.
    """
    rim_front:object

    def apply(self,source,slices,radii):
        front=slices*len(radii)
        core=front+3*slices
        if slices!=96 or len(radii)!=15 or len(source)!=core+2:
            raise ValueError("Ayrıntılı irisin özgün pigmentli kabuğu gerekli.")
        revised=list(source)
        for i in (*range(front),core):
            x,y,z=source[i]
            radius=0. if i==core else radii[i//slices]
            if not all(map(math.isfinite,(x,y,z,radius))) or not 0.<=radius<=1.:
                raise ValueError("İrisin özgün pigment kesiti geçerli değil.")
            # The sparse limbal ring and dense pigment shells sample the
            # curved gaze rail on different triangles. Reserve a small
            # anterior margin only near their shared outer circumference.
            gap=.00017-.00005*radius*radius+.000045*radius**4
            depth=self.rim_front(x,z)
            new=min(y,depth-gap)
            if not math.isfinite(depth) or y-new>MAX_IRIS_SHIFT:
                raise ValueError("İris lifleri güvenli dış halka temas sınırını geçti.")
            revised[i]=(x,new,z)
        return revised


def native_front(mesh_object,normalizer):
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    mesh=mesh_object.data
    mesh.calc_loop_triangles()
    source=tuple(normalizer(v.co) for v in mesh.vertices)
    topology=tuple(tuple(triangle.vertices) for triangle in mesh.loop_triangles)
    provider=BVHTree.FromPolygons(source,topology,all_triangles=True)
    along=Vector((0.,1.,0.))

    def front(x,z):
        hit,*_=provider.ray_cast(Vector((x,-.15,z)),along,.23)
        if hit is None:
            raise ValueError("Optik kabuk gerçek göz üçgen yüzeyine oturmadı.")
        return hit.y

    return front


def native_pupil(iris,normalizer):
    return PupilFit(native_front(iris,normalizer))
