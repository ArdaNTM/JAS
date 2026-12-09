"""Fair the moving lower eyelid's nasal union on the actual authored head.

Only depth moves. Matching front/rear translations preserve shell thickness
and the exported aperture, painter's layer, topology and bind data. Work on
complete key sets before committing any position to the mesh.
"""
from dataclasses import dataclass
import math

PROFILE = "alt-kapak-ic-birlesim-1"
TAG = "aura_lid_canthus"
RESULT = "aura_lid_canthus_result"
SUCCESS = "uyduruldu"
RETAINED = "kaynak-korundu"

COLUMNS = 25
ROWS = 10
FRONT_COUNT = COLUMNS * ROWS
QUANTITIES = FRONT_COUNT * 2
LIMIT = .0045
# The projected skin union travels inward as the lower lid closes.
# Millimetre-proportional values describe the contour, not an actor ID.
OPEN_CONTACT_COLUMN = 7.44
CLOSED_CONTACT_COLUMN = 3.98
CONTACT_SLOPE = .00177
CONTACT_BIAS = -.00032
BAND_LEAD = -.15
PROJECTION_LIMIT = .0020
ROW_WEIGHT = (1., 1., 1., 1., 1., .88, .82, 0., 0., 0.)
COLUMN_WEIGHT = (1., 1., 1., 1., 1., 1., 1., .96, .75, .40) + (0.,) * 15
# Weight interior samples more since the physical shutter spends its visible
# interval there. Closing remains measured as an independent guard.
SAMPLES = ((0., 1.), (.20, 1.), (.43, 2.), (.63, 2.), (.82, 1.), (1., 1.))


def mix(a, b, t):
    return a + (b-a)*t


def bounded(value):
    return max(-LIMIT, min(LIMIT, value))


def contact_depth(row, column, phase):
    """Signed target depth; positive is inside the existing skinned face.

    Parallel contours have a common moving brow-facing front instead of
    independently crossing a stationary depth target. A narrow taper from
    the medial tip to the first outward vertex preserves the open aperture.
    """
    if not (0 <= row <= 6 and 0 <= column <= 9 and 0. <= phase <= 1.):
        raise ValueError("Alt kapağın hareketli iç çizgisi örnek sınırları dışında.")
    center = mix(OPEN_CONTACT_COLUMN, CLOSED_CONTACT_COLUMN, phase) + BAND_LEAD*row/6.
    depth = (center-column)*CONTACT_SLOPE+CONTACT_BIAS
    if column == 0:
        depth = .002
    elif column == 1:
        depth = max(.00024,depth)
    return max(-PROJECTION_LIMIT,min(PROJECTION_LIMIT,depth))


@dataclass(frozen=True)
class Result:
    layers: tuple
    clipped: int
    adjusted: int


@dataclass(frozen=True)
class Canthus:
    front: object

    def depth(self, x, z):
        value = self.front(x, z)
        if not math.isfinite(value):
            raise ValueError("Alt kapağın iç birleşimi için fiziksel ten noktası bulunamadı.")
        return value

    def transition(self, origin, target, row, column, *, preserve_close=False):
        """Least-squares projection onto the existing two-key interpolation.

        Fit opposed endpoint offsets across actual neutral head triangle
        samples. The linear shape-key path is immutable, including Z motion;
        a fit restricted to endpoints can create a visible middle-frame spur.
        """
        xx = xy = yy = fx = fy = 0.
        for t, weight in SAMPLES:
            a = 1.-t
            dx, dy, dz = (mix(a_, b_, t) for a_, b_ in zip(origin,target,strict=True))
            target_depth = self.depth(dx, dz) + contact_depth(row,column,t) - dy
            xx += weight*a*a
            xy += weight*a*t
            yy += weight*t*t
            fx += weight*a*target_depth
            fy += weight*t*target_depth
        if preserve_close:
            return fx/xx, 0.
        det = xx*yy-xy*xy
        return (fx*yy-fy*xy)/det, (fy*xx-fx*xy)/det

    def fit(self, layers):
        if len(layers) != 4 or any(len(layer) != QUANTITIES for layer in layers):
            raise ValueError("Alt kapağın iç birleşimi dört özgün mimik ağı gerektirir.")
        if any(len(p) != 3 or not all(map(math.isfinite,p)) for layer in layers for p in layer):
            raise ValueError("Alt kapağın düzenlenebilir kaynak ağ koordinatları geçersiz.")
        fitted = [list(layer) for layer in layers]
        clipped = adjusted = 0
        base = layers[0]
        for row, row_weight in enumerate(ROW_WEIGHT):
            if row_weight == 0.:
                continue
            for col, col_weight in enumerate(COLUMN_WEIGHT):
                if col_weight == 0.:
                    continue
                i = row*COLUMNS+col
                # Keep the true shut lip co-located with the untouched upper
                # key. Preserve the existing widened/squinted cowl motion;
                # those layers move by the same increment as the neutral.
                neutral, close = self.transition(base[i],layers[1][i],row,col,preserve_close=row == 0)
                strength = row_weight*col_weight
                neutral *= strength
                close *= strength
                clipped += abs(neutral)>LIMIT
                clipped += abs(close)>LIMIT
                neutral, close = bounded(neutral), bounded(close)
                forward = max(0.,base[i][1]-layers[1][i][1])
                if row == 0:
                    # At the shared aperture, the closed key is identical.
                    # Never invert the original physical forward blink.
                    neutral = max(neutral, -.98*forward)
                else:
                    close = min(close, neutral+.98*forward)
                offsets = [neutral, close, neutral, neutral]
                adjusted += any(abs(v) > 1.e-7 for v in offsets)
                for k, actual in enumerate(offsets):
                    for index in (i, i+FRONT_COUNT):
                        x,y,z = layers[k][index]
                        fitted[k][index] = x,y+actual,z
        return Result(tuple(tuple(layer) for layer in fitted), clipped, adjusted)
