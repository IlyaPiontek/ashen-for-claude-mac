"""A boy drifts over a mountain lake in a wooden boat. The water carries the boat, the wind makes the ripples, the camera eases alongside."""
import numpy as np
from math import sin

DURATION, ASPECT = 6, "wide"
SMOOTH = 35                                            # round where faces meet at less than 35 degrees
SPEED = 1.1                                            # metres a second


def hull(long=3.4, wide=1.3, high=.55, thick=.035):
    """Skin of a wooden boat, inside and outside, pointed bow at +X, flat stern. Keel at z 0."""
    u, v = np.linspace(-1, 1, 97), np.linspace(-1, 1, 65)
    U, V = np.meshgrid(u, v, indexing="ij")

    def skin(off):
        beam = (wide/2-off)*np.where(U > 0, (1-np.abs(U)**2.6)**.75, 1-.62*np.abs(U)**3.2)
        rim = high*(1+.38*np.abs(U)**2.4)
        return np.stack([U*long/2+np.where(U > 0, .12*np.abs(V)*U, 0), beam*np.sign(V)*np.abs(V)**.62,
                         rim*np.abs(V)**2.1+off*(1-V**2)+.05*np.maximum(U, 0)**4], -1).reshape(-1, 3)
    n, m = len(u), len(v)
    g = np.arange(n*m).reshape(n, m)
    p = np.concatenate([skin(0.), skin(thick)])

    def two(q): return [q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
    q = np.stack([g[:-1, :-1], g[1:, :-1], g[1:, 1:], g[:-1, 1:]], -1).reshape(-1, 4)
    f = two(q[:, ::-1])+two(q+n*m)                     # every face looks outwards
    for e in (0, m-1):                                 # the rim closes the two skins
        r = np.stack([g[:-1, e], g[1:, e], g[1:, e]+n*m, g[:-1, e]+n*m], -1)
        f += two(r[:, ::-1] if e else r)
    f += [np.array([(g[0, k], g[0, k+1], g[0, m-1-k]) for k in range(m//2)]+[(g[0, k+1], g[0, m-2-k], g[0, m-1-k]) for k in range(m//2)])[:, ::-1]]
    f = np.concatenate(f)
    area = np.linalg.norm(np.cross(p[f[:, 1]]-p[f[:, 0]], p[f[:, 2]]-p[f[:, 0]]), axis=1)
    return p, f[area > 1e-9]


HULL = hull()                                          # worked out once, outside build()


def build(s, t):
    x = -1.6+SPEED*t
    s.world(hour=9.8, wind=(1.8, .7), temperature=14)  # the wind makes the ripples
    s.light(time=9.8, clouds=.3, haze=.25)
    glide = .5*(1-np.cos(np.pi*s.u))                   # the camera eases in and out of its move
    s.camera((x*.6+2.2+.7*glide, -4.6, 1.1), (x+.15, 0, .6), 36, focus="boat")
    s.land(dict(like="alps", center=[0, 900], detail=.2, forms=[dict(at=[0, 0], radius=640, level=-16)]), name="mountains")
    s.water("lake")
    with s.group(name="boat", pos=(x, 0, -.15)):       # keel 15 cm under the waterline
        s.mesh(*HULL, made="oak", name="boat.hull")
        for k, (at, wide) in enumerate(((-.98, .84), (.05, 1.0), (.98, .72))):
            s.box(made="oak", pos=(at, 0, .33), scale=(.26, wide, .035), name=f"boat.bench{k+1}")
        s.person(name="boy", pos=(-.05, 0, .06), heading=90, who=dict(age=9), wear=["jeans", "hoodie", "trainers"], do=["sitting"], pose=dict(head=[0, 0, 14*sin(.7*t)]))
    s.float("boat", sink=.15, velocity=(SPEED, 0))     # rides the waves, rolls a little, leaves a wake
