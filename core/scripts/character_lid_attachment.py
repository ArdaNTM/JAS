"""Softly bury the rim of a fitted eyelid in the actual neutral face."""
from dataclasses import dataclass
import math

PROFILE = "tene-oturan-kapak-1"
TAG = "aura_lid_attachment"
MAX_SHIFT = .0045
JOIN = .00022
FEATHER = -.00024


@dataclass(frozen=True)
class LidAttachment:
    """Only the fixed outer three rows move, never the active aperture."""
    front: object

    def apply(self, rows, bands):
        if len(rows) != len(bands) or len(rows) != 10 or any(len(row) != 25 for row in rows):
            raise ValueError("Göz kapağı ten birleşimi için düzenlenebilir kaynak ağ gerekli.")
        refined = []
        for row, band in zip(rows, bands, strict=True):
            if band <= .62:
                refined.append(list(row))
                continue
            revised = []
            for x, y, z in row:
                depth = self.front(x, z)
                if band == 1.:
                    target = depth + JOIN
                elif band == .87:
                    target = depth + FEATHER
                elif band == .74:
                    # Meet the existing roll without continuing its raised
                    # edge as far as the true skin boundary.
                    target = .57*y + .43*(depth-.00043)
                else:
                    raise ValueError("Göz kapağı ten birleşimi bilinmeyen kesit içeriyor.")
                if not all(map(math.isfinite, (x, y, z, depth, target))) or abs(target-y) > MAX_SHIFT:
                    raise ValueError("Göz kapağının gerçek cilt birleşimi yerel sınır dışında.")
                revised.append((x, target, z))
            refined.append(revised)
        return refined
