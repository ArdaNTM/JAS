"""Preserve local lip-to-skin separation as the real authored face smiles."""
from dataclasses import dataclass
import math

PROFILE = "yuzle-birlikte-gulumseme-1"
TAG = "aura_smile_attachment"
MAX_SHIFT = .009


@dataclass(frozen=True)
class SmileSurface:
    neutral:object
    expression:object

    def follow(self, point, horizontal, vertical):
        x,y,z=point
        xx=x+horizontal
        zz=z+vertical
        if not (all(math.isfinite(v) for v in (x,y,z,xx,zz)) and abs(x)<.04 and abs(xx)<.04
                and -.060<z<-.010 and -.060<zz<-.010 and -.14<y<-.008):
            raise ValueError("Gülümseme ağı güvenli yerel ağız kesitinin dışına çıktı.")
        base=self.neutral(x,z)
        posed=self.expression(xx,zz)
        dy=posed-base
        if not math.isfinite(dy) or abs(dy)>MAX_SHIFT:
            raise ValueError("Gülümseme cilt temasından güvenli sınırın dışında uzaklaştı.")
        return xx,y+dy,zz


def native_smile_surface(face,height,origin):
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    mesh=face.data
    basis=mesh.shape_keys.key_blocks[0]
    smile=mesh.shape_keys.key_blocks.get("Gülümseme")
    if not _mesh_ready(height,origin,basis,smile):
        raise ValueError("Ağız için özgün düzenlenebilir gülümseme yüzeyi gerekli.")
    mesh.calc_loop_triangles()
    faces=[tuple(tri.vertices) for tri in mesh.loop_triangles]
    fwd=Vector((0.,1.,0.))

    def sampler(key):
        provider=BVHTree.FromPolygons([v.co.copy() for v in key.data],faces,all_triangles=True)
        def intersection(x,z):
            anchor=Vector((x*height,-.16*height,(z+origin)*height))
            location,*_=provider.ray_cast(anchor,fwd,.31*height)
            if location is None:
                raise ValueError("Gülümseme için gerçek yüz derisinde ağız çapası bulunamadı.")
            return location.y/height
        return intersection

    return SmileSurface(sampler(basis),sampler(smile))


def _mesh_ready(height,origin,basis,smile):
    return (.8<=height<=2.4 and math.isfinite(origin) and smile is not None and
            len(basis.data)==len(smile.data) and 700<=len(basis.data)<=1200)
