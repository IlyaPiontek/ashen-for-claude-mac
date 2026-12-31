"""A paper boat carries a lantern across a pond at dusk. The scene of the first film: small, quick to draw, and everything in it has a name."""
import numpy as np
from math import sin, cos, pi, tau

DURATION, ASPECT = 6, "wide"
random = np.random.default_rng(11)


def folded():
    """The boat that everybody folds as a child: a hull with two high ends and a sail that is only a fold."""
    bow, stern, front, back = (-.66, 0, .37), (.66, 0, .37), (-.30, 0, .0), (.30, 0, .0)
    out, faces = [], []

    def sheet(*corners):                              # paper has two sides, a hair apart
        p = np.array(corners, float)
        n = np.cross(p[1]-p[0], p[2]-p[0]); n /= np.linalg.norm(n)
        for side in (1, -1):
            k = len(out)
            out.extend((p+n*.004*side)[::side].tolist())
            faces.extend((k, k+i, k+i+1) for i in range(1, len(p)-1))
    for s in (-1, 1):
        a, b, m = (-.24, s*.19, .015), (.24, s*.19, .015), (0, s*.285, .235)
        rim = [(-.33, s*.15, .275), (.33, s*.15, .275)]
        sheet(bow, a, rim[0]); sheet(a, m, rim[0]); sheet(a, b, m); sheet(b, rim[1], m); sheet(b, stern, rim[1])
        sheet(bow, front, a); sheet(front, back, b, a); sheet(back, stern, b)
        # the brim that is turned over
        sheet(bow, (-.33, s*.158, .215), (-.33, s*.162, .28)); sheet((-.33, s*.158, .215), (0, s*.296, .165), (0, s*.292, .24), (-.33, s*.162, .28))
        sheet((0, s*.296, .165), (.33, s*.158, .215), (.33, s*.162, .28), (0, s*.292, .24)); sheet((.33, s*.158, .215), stern, (.33, s*.162, .28))
    for s in (-1, 1): sheet((-.36, s*.012, .16), (.36, s*.012, .16), (0, s*.004, .62))
    return out, faces


def pad(notch=.42, sides=30):
    a = np.linspace(notch/2, tau-notch/2, sides)
    rim = np.column_stack((np.cos(a), np.sin(a), .035+.02*np.sin(a*5)))
    return [(0, 0, 0), *rim.tolist()], [(0, i+1, i+2) for i in range(sides-1)]


def hills(seed, high):
    x = np.linspace(-60, 60, 130); r = np.random.default_rng(seed)
    y = sum(np.sin(x*f+r.uniform(0, 6))*a for f, a in ((.05, 1.), (.13, .55), (.31, .22), (.9, .10), (2.1, .06)))
    z = high*(1+.33*y)
    p = [(float(a), 0., float(b)) for a, b in zip(x, z)]+[(float(a), 0., -1.) for a in x]
    n = len(x)
    return p, [f for i in range(n-1) for f in ((i, i+n, i+1), (i+1, i+n, i+n+1))]


BOAT, PAD, FAR, NEAR = folded(), pad(), hills(3, 3.0), hills(8, 1.5)
PADS = np.array([(-1.25, -.35, .20), (-1.62, .10, .15), (-.98, .62, .12), (1.02, -.62, .17), (1.42, -.18, .24), (1.95, .45, .19), (-2.15, .85, .22), (2.45, -.35, .14), (.55, 1.55, .16), (-.45, 2.3, .2)])
FLY = np.column_stack((random.uniform(-2.6, 2.6, 34), random.uniform(-.6, 4.2, 34), random.uniform(.12, 1.25, 34), random.uniform(0, tau, 34)))
SHIPS = np.array([(-2.3, 4.2, 0), (-1.0, 6.4, 1), (.7, 5.2, 2), (2.1, 7.6, 3), (3.1, 4.6, 4), (-3.6, 8.2, 5), (.1, 9.5, 6)])


def build(s, t):
    x, bob = -.42+.14*t, 0.                            # how it rides on the water comes from the water, see s.float below
    s.camera((-.16+.05*t, -3.05+.03*t, .62), (x*.55+.05, .1, .27), 33, near=.05, focus=3.05)
    s.light((-.27, .955, .118), power=1.7, color=(1, .56, .30), ambient=.46, fog=.017, horizon=(.96, .46, .27), zenith=(.10, .14, .36))
    s.world(hour=19.6, wind=(.7, .25), temperature=17)
    s.water("calm", color="#0c1a2b", waves=.5)
    s.mesh(*FAR, color="#4a3350", pos=(0, 46, 0), name="far hills", shadow=False)
    s.mesh(*NEAR, color="#171a30", pos=(0, 30, 0), name="hills", shadow=False)
    # the boat and its light
    boat = s.mesh(*BOAT, color="#e9e4d8", pos=(x, 0, bob-.035), rot=(0, 0, 7+3*sin(t*.8)), name="paper boat", roughness=.85)
    a = np.radians(7+3*sin(t*.8)); lamp = (x-.37*cos(a), -.37*sin(a), .185+bob)
    light = s.add("cylinder", "#ffb45e", lamp, (.062, .062, .15), name="lantern", emission=2.2+.25*sin(t*9), shadow=False)
    lid = s.add("cylinder", "#3a2a1c", (lamp[0], lamp[1], lamp[2]+.147), (.068, .068, .016), name="lantern lid", roughness=.6)
    s.float([o for o in (boat, light, lid)], sink=.035)
    s.lamp((lamp[0], lamp[1], lamp[2]+.09), "#ff9d45", 1.5+.10*sin(t*9), .06)
    # what lies on the water
    for k, (px, py, r) in enumerate(PADS):
        s.mesh(*PAD, color="#3f6b45" if k % 3 else "#557a3f", pos=(px, py, .004), scale=(r, r, r), rot=(0, 0, k*77), name=f"lily pad {k+1}", roughness=.5)
    for k in (0, 4):
        px, py, r = PADS[k]
        for j in range(12):
            b = j*tau/12+(.26 if j > 6 else 0); up = .55 if j > 6 else .28
            s.add("sphere", "#f2a6c0" if j <= 6 else "#ffd3e0", (px+.045*cos(b), py+.045*sin(b), .045+.030*up*1.6), (.034, .013, .011), rot=(0, -28-40*up, np.degrees(b)), name=f"water lily {1 if k else 2}.{j}", roughness=.6)
        s.add("sphere", "#ffcf4a", (px, py, .062), .013, name=f"water lily {1 if k else 2}.heart", emission=.25)
    s.add("reeds", "#24331f", (-2.75, .9, 0), (.8, 1.6, 1.25), name="reeds.left", count=150, seed=3)
    s.add("reeds", "#24331f", (2.95, 1.5, 0), (.7, 1.9, 1.35), name="reeds.right", count=150, seed=5)
    # others are on their way too
    drift = SHIPS+np.column_stack((.10*t+0*SHIPS[:, 2], 0*SHIPS[:, 2], .11+.01*np.sin(t*1.4+SHIPS[:, 2])-SHIPS[:, 2]))
    s.swarm("box", drift, scale=(.12, .12, .17), color="#ff9a48", name="floating lanterns", emission=1.35, shadow=False)
    on = np.clip(np.sin(t*1.7+FLY[:, 3]*3), 0, 1)**2
    p = FLY[:, :3]+.10*np.column_stack((np.sin(t*.9+FLY[:, 3]), np.cos(t*.7+FLY[:, 3]*2), .6*np.sin(t*1.1+FLY[:, 3]*3)))
    s.swarm("sphere", p, scale=.0065, color="#ffe28a", name="fireflies", emission=.3+7*on, shadow=False)
