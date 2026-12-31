"""A wooden boat slides down a ramp, hits the lake and throws the water up. What falls into water splashes, dives in and comes up again."""
import numpy as np
from math import cos, exp, radians, sin

DURATION, ASPECT = 6, "wide"
SMOOTH = 35                                            # meshes are shaded round where their faces meet at less than 35 degrees
LEAN = 17                                              # degrees of the ramp
END = 1.35                                             # the second in which the bow reaches the water


def hull(long=3.4, wide=1.3, high=.55, thick=.035):
    """The skin of a wooden boat, inside and outside, with a pointed bow and a flat stern. Its keel is at z 0 and its bow at +X."""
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
    f = two(q[:, ::-1])+two(q+n*m)                     # every face looks outwards: its corners run against the clock
    for e in (0, m-1):                                 # the rim closes the two skins
        r = np.stack([g[:-1, e], g[1:, e], g[1:, e]+n*m, g[:-1, e]+n*m], -1)
        f += two(r[:, ::-1] if e else r)
    f += [np.array([(g[0, k], g[0, k+1], g[0, m-1-k]) for k in range(m//2)]+[(g[0, k+1], g[0, m-2-k], g[0, m-1-k]) for k in range(m//2)])[:, ::-1]]
    f = np.concatenate(f)
    area = np.linalg.norm(np.cross(p[f[:, 1]]-p[f[:, 0]], p[f[:, 2]]-p[f[:, 0]]), axis=1)
    return p, f[area > 1e-9]


HULL = hull()                                          # worked out once, outside build()


def build(s, t):
    s.world(hour=10.2, wind=(1.4, .5), temperature=15)
    s.light(time=10.2, clouds=.3, haze=.25)
    s.camera((2.6+.12*t, -6.4, 1.5), (.9+.12*t, 0, .35), 38, focus=False)
    s.land(dict(like="alps", center=[0, 900], forms=[dict(at=[0, 0], radius=640, level=-16)]), name="mountains")
    s.water("lake")
    a = radians(LEAN)
    s.box(made="oak", pos=(-4.05, 0, .70), rot=(0, LEAN, 0), scale=(7.4, 1.5, .12), name="ramp.planks")
    for k, x in enumerate((-6.6, -3.6, -1.2)): s.box(made="oak", pos=(x, 0, -3), scale=(.18, 1.3, 3+.70-(x+4.05)*sin(a)/cos(a)), name=f"ramp.post {k+1}")
    q = t-END
    if q < 0:                                          # down the ramp it gets faster and faster: 9.81 times the sine of the slope, less the friction
        far = -.5*(9.81*sin(a)*.72)*((t+.35)**2-(END+.35)**2)
        x, z, tilt = -1.75-far*cos(a), .33+far*sin(a), LEAN
    else:                                              # the water takes its speed, the bow comes up, and it rocks until it lies still
        v = 9.81*sin(a)*.72*(END+.35)*cos(a)
        x = -1.75+v*(1-exp(-.55*q))/.55
        tilt = LEAN*exp(-1.9*q)*cos(4.2*q)
        z = -.15+.48*exp(-2.6*q)*cos(4.6*q)
    with s.group(name="boat", pos=(x, 0, z), rot=(0, tilt, 0)):
        s.mesh(*HULL, made="oak", name="boat.hull")
        for k, (at, wide) in enumerate(((-.98, .84), (.05, 1.0), (.98, .72))): s.box(made="oak", pos=(at, 0, .33), scale=(.26, wide, .035), name=f"boat.bench {k+1}")
    if q > .9: s.float("boat", sink=-z, velocity=(v*exp(-.55*q), 0))     # from now on the waves carry it
