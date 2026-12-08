"""Original editable station arcade, workshop window and rooftop canopy."""
from __future__ import annotations

import math


def extrude_y(detail,label,xz,depth,key):
    """Extrude a simple architectural profile along an authored depth interval."""
    near,far=depth
    if sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(xz,xz[1:]+xz[:1]))<0:
        xz=xz[::-1]
    n=len(xz)
    points=[(x,y,z) for y in (near,far) for x,z in xz]
    faces=[tuple(range(n)),tuple(reversed(range(n,2*n)))]
    for i in range(n):
        j=(i+1)%n
        faces.append((j,i,n+i,n+j))
    return detail.mesh(label,points,faces,key)


ARCH_X=3.98
ARCH_SPRING=1.72
ARCH_R=.70
ARCH_THICK=.17
WINDOW_MIN,WINDOW_MAX=(.69,1.94),(1.96,2.70)


def wall_replacement(kind,name):
    return (kind=="entry" and name=="Arka duvar") or (kind=="workshop" and name=="Arka panel")


def station(detail):
    cx,spring,r,thick=ARCH_X,ARCH_SPRING,ARCH_R,ARCH_THICK
    ro=r+thick
    y0,y1=2.79,3.01
    floor,ceiling=.10,3.10
    for label,lo,hi in (("Sol tuğla duvar",-5,cx-ro),("Sağ tuğla duvar",cx+ro,5)):
        detail.box(label,((lo+hi)/2,(y0+y1)/2,1.55),(hi-lo,y1-y0,3.1),"brick")
    for sign,side in ((-1,"sol"),(1,"sağ")):
        x=cx+sign*(r+thick*.50)
        detail.box(f"Kemer ayağı {side}",(x,2.89,(floor+spring)/2),(thick,.34,spring-floor),"stone")
        detail.box(f"Kemer başlığı {side}",(x,2.87,spring-.053),(thick+.039,.38,.106),"stone")
        detail.box(f"Kemer tabanı {side}",(x,2.86,.19),(thick+.045,.42,.18),"stone")

    def node(theta,rad):
        return (cx+rad*math.cos(theta),spring+rad*math.sin(theta))

    for i in range(13):
        a,b=i*math.pi/13,(i+1)*math.pi/13
        arc=(node(a,r),node(b,r),node(b,ro),node(a,ro))
        extrude_y(detail,f"Kemer taşı {i+1}",arc,(2.70,3.11),"stone")
        x,z=node(a,ro)
        xx,zz=node(b,ro)
        extrude_y(detail,f"Kemer üstü tuğla bölümü {i+1}",((x,z),(xx,zz),(xx,ceiling),(x,ceiling)),(y0,y1),"brick")
    # Short passage reveals wall thickness and breaks up the flat vertical silhouette.
    detail.box("Geçit taş eşiği",(cx,3.18,.047),(1.52,.90,.106),"stone",.75)
    for i,x in enumerate((cx-r-.07,cx+r+.07)):
        detail.box(f"Geçit iç yanak {i+1}",(x,3.25,.945),(.14,.49,1.69),"brick")
    for i,x in enumerate((cx-.42,cx,cx+.42)):
        detail.box(f"Geçit döşeme derzi {i+1}",(x,3.40,.102),(.021,.34,.011),"steel")


def workshop(detail):
    (x0,z0),(x1,z1)=WINDOW_MIN,WINDOW_MAX
    wall_y=2.4
    for name,xl,xh,zl,zh in (
        ("Atölye duvarı · sol",-3.75,x0,0.,2.90),
        ("Atölye duvarı · sağ",x1,3.75,0.,2.90),
        ("Pencere altı paneli",x0,x1,0.,z0),
        ("Pencere üstü lento",x0,x1,z1,2.90),
    ):
        detail.box(name,((xl+xh)/2,wall_y,(zl+zh)/2),(xh-xl,.20,zh-zl),"enamel")
    cx=(x0+x1)/2
    for z,label in ((z0+.045,"Pencere altlığı"),(z1-.027,"Pencere üstü pervazı")):
        detail.box(label,(cx,2.34,z),(x1-x0+.14,.37,.075),"timber")
    for i,x in enumerate((x0+.025,cx,x1-.025)):
        detail.box(f"Pencere dikmesi {i+1}",(x,2.35,(z0+z1)/2),(.054,.22,z1-z0),"steel")
    # Open casement geometry retains real rays through both panes. No opaque
    # backdrop or non-portable transmission dependency is exported.
    for i,x in enumerate((x0+.34,x1-.34)):
        detail.beam(f"Pencere yan desteği {i+1}",(x,2.31,z0+.05),(x,2.55,z0+.18),.026,"steel")


def roof(detail):
    x0,x1=-3.42,-.96
    y0,y1=1.91,3.09
    zfront,zback=2.34,2.13
    # Asymmetric canopy, front access clear for a shoulder-width character.
    for i,x in enumerate((x0+.08,x1-.08)):
        detail.box(f"Bakım gölgeliği ayağı {i+1}",(x,y1-.10,1.12),(.076,.09,2.04),"steel")
        detail.box(f"Bakım gölgeliği kaidesi {i+1}",(x,y1-.10,.17),(.21,.21,.14),"stone")
        detail.beam(f"Bakım gölgeliği çaprazı {i+1}",(x,y1-.12,1.55),(x,y0+.11,zfront-.05),.047,"steel")
    for i in range(8):
        left=x0+(x1-x0)*i/8
        right=x0+(x1-x0)*(i+1)/8
        points=[(x,y,z+dz) for dz in (0.,.056) for x,y,z in
                ((left,y0,zfront),(right,y0,zfront),(right,y1,zback),(left,y1,zback))]
        roof_mesh=detail.mesh(f"Eğimli yağmur paneli {i+1}",points,
                             [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],"enamel")
        roof_mesh["aura_rain_slope"]=(zfront-zback)/(y1-y0)
        detail.beam(f"Yağmur paneli keneti {i+1}",(left+.023,y0,zfront+.067),
                    (left+.023,y1,zback+.067),.022,"steel")
    detail.box("Gölgeliğin yağmur oluğu",((x0+x1)/2,y1+.045,zback+.003),(x1-x0+.16,.15,.097),"steel")
    detail.beam("Oluk iniş borusu",(x0+.04,y1+.049,zback-.028),(x0+.04,y1+.049,.37),.055,"steel")
    for i,x in enumerate((-3.10,-2.62,-2.14,-1.66)):
        detail.box(f"Bakım altlığının taş levhası {i+1}",(x,2.49,.129),(.45,.88,.056),"stone")


def add_architecture(detail,kind):
    {"entry":station,"workshop":workshop,"roof":roof}[kind](detail)
