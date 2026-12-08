"""Original skinned work trousers: sewn panels, knee pattern and calf shapes.

The angular sew line is part of the continuous mesh, not a second floating
shell. Cloth radii below the top of the boot are inherited exactly.
"""
from __future__ import annotations

import math

STYLES = {
    # thigh width/depth, knee width/depth, calf width/depth, fold relief,
    # panel front cutoff and knee length relative to leg length
    "yuruyus-botu": ("Saha pantolonu", (1.07,1.05), (.86,1.12), (.79,.93), .042, .55, .094),
    "atolye-ayakkabisi": ("Atölye pantolonu", (1.10,1.04), (.95,1.02), (.86,1.00), .065, .61, .069),
    "yagmur-cizmesi": ("Yağmur pantolonu", (1.02,1.06), (.78,1.08), (.73,.87), .033, .52, .080),
}

# Dense but bounded ring sampling creates actual cloth folds and short panel
# boundaries while preserving the previous boot-fit region.
STATIONS = (0., .028, .055, .09, .14, .21, .29, .36, .405, .43, .452, .47, .489, .515,
            .536, .558, .579, .611, .66, .72, .78, .85, .92, .97, 1.)
# Distinct seam shoulders and a thin valley at both mirrored side lines.
SEAM_SAMPLES = (-.078,-.050,-.027,0.,.027,.050,.078)


def stations(top, pivot, taper, cuff_rings):
    """Do not move any ring that defines fit against the boot opening."""
    values={*cuff_rings}
    for t in STATIONS:
        # Put t=.5 exactly on the anatomical knee, independent of limb proportions.
        z=(top+(pivot-top)*(2*t)) if t<=.5 else pivot+(taper-pivot)*(2*t-1)
        if z>taper+1e-8:
            values.add(z)
    values.add(pivot)
    ordered=sorted(values,reverse=True)
    # A sampled fold station can be unusually close to existing taper points.
    return tuple(z for i,z in enumerate(ordered) if i==0 or ordered[i-1]-z>1e-7)


def ring_angles():
    angles=[i*math.tau/32 for i in range(32)]
    for center in (0.,math.pi):
        angles.extend((center+offset)%math.tau for offset in SEAM_SAMPLES if offset)
    return tuple(sorted(angles))


def seam_distance(theta):
    return abs((theta+math.pi*.5)%math.pi-math.pi*.5)


def blend(a,b,t):
    t=min(1.,max(0.,t))
    q=t*t*(3.-2.*t)
    return a+(b-a)*q


def taper_scale(style):
    return .66+.11*STYLES[style][3][0]


def shape_ring(style, *, radius, angle, z, top, knee, taper, h):
    """Asymmetric textile surface in the rest pose, with mirrored seam lines."""
    _,thigh,knee_dims,calf,wrinkle,_,_=STYLES[style]
    t=((top-z)/(top-knee))*.5 if z>knee else .5+((knee-z)/(knee-taper))*.5
    t=max(0.,min(1.,t))
    x,y=math.cos(angle),math.sin(angle)
    x_scale,y_scale=(
        tuple(blend(.91,width,t/.12) for width in thigh) if t<.12 else
        tuple(blend(a,b,(t-.12)/.38) for a,b in zip(thigh,knee_dims)) if t<=.5 else
        tuple(blend(a,b,(t-.50)/.22) for a,b in zip(knee_dims,calf)) if t<=.72 else
        tuple(blend(a,b,(t-.72)/.28) for a,b in zip(calf,(taper_scale(style),.91*taper_scale(style))))
    )
    front=max(0.,-y); back=max(0.,y)
    fade=min(1.,t/.10,(1.-t)/.12)
    # Hip shaping, forward patella volume, posterior calf and beveled stitches.
    patella=math.exp(-((t-.495)/.062)**2)
    calf_full=math.exp(-((t-.675)/.14)**2)
    distance=seam_distance(angle)
    seam=(.025*math.exp(-((distance-.052)/.018)**2)-.026*math.exp(-(distance/.028)**2))*fade
    folds=wrinkle*math.sin(116.*t+2.7*x)*(
        .44*front*math.exp(-((t-.46)/.11)**2)+.70*back*math.exp(-((t-.56)/.09)**2))
    folded=1.+fade*folds+seam
    dy=.007*h*fade*(-front*patella+.55*back*calf_full)
    return radius*x*x_scale*folded, radius*y*y_scale*folded+dy


def region(style, angle, z, top, knee, taper):
    _,_,_,_,_,cut,extent=STYLES[style]
    if z<=taper:
        return 0
    span=top-taper
    distance=seam_distance(angle)
    # One dark welt follows each sewn side seam; the knee reinforcement and
    # interior base fabric are on the same connected panel.
    if distance<.029 and z<top-.018*span:
        return 2
    front=-math.sin(angle)
    if front>cut and abs(z-knee)<extent*span*(.58+.42*front):
        return 1
    return 0


def materials(make, outer, style):
    name=STYLES[style][0]
    # Pocket/reinforcement and welt tones stay in the actor's existing palette.
    tint={
        "yuruyus-botu":(.052,.083,.061), "atolye-ayakkabisi":(.056,.067,.088),
        "yagmur-cizmesi":(.041,.082,.100),
    }[style]
    body=tuple(min(.42, .36*c+.64*t) for c,t in zip(outer[:3],tint))
    panel=tuple(min(.44,c*1.19+.006) for c in body)
    seam=tuple(c*.46 for c in body)
    result=[]
    for title,color,rough in (("Dokuma",body,.82),("Diz takviyesi",panel,.72),("Yan dikiş",seam,.93)):
        mat=make(name+" · "+title,(*color,1.))
        shader=mat.node_tree.nodes["Principled BSDF"]
        shader.inputs["Metallic"].default_value=0.
        shader.inputs["Roughness"].default_value=rough
        result.append(mat)
    return tuple(result)
