"""A little girl stands on the bank of a pond in a meadow and watches a red balloon come down out of the air and land on the water."""
import numpy as np
from math import cos, pi, sin

DURATION, ASPECT = 7, "wide"
SMOOTH = 35                                            # meshes are shaded round where their faces meet at less than 35 degrees
WATER = -.28                                           # how high the pond stands, in metres
ROUND = .17                                            # the radius of the balloon
FALL = .6                                              # a balloon with breath comes down at about half a metre a second
START = 3.0                                            # the height of the knot at the start, in metres
LOW = 1.26*ROUND                                       # from the middle of the balloon down to its knot
TOUCH = (START-(WATER+LOW-.03))/FALL                   # the second in which it reaches the water


def balloon(r=ROUND):
    """A round body that narrows to a small knot."""
    a = np.linspace(.02, pi-.02, 48)
    b = np.linspace(0, 2*pi, 65)[:-1]
    out, up = np.sin(a)*(1+.10*np.cos(a))*r, np.cos(a)*1.14*r
    out[-3:], up[-3:] = [.013, .007, .011], [-1.17*r, -1.21*r, -1.26*r]
    p = np.stack([np.outer(out, np.cos(b)), np.outer(out, np.sin(b)), np.repeat(up[:, None], 64, 1)], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(47), np.arange(64), indexing="ij")
    k, l = (i*64+j).ravel(), (i*64+(j+1) % 64).ravel()
    return p, np.concatenate([np.stack([k, k+64, l+64], 1), np.stack([k, l+64, l], 1)])


BALLOON = balloon()
GIRL = (-3.6, -1.6)                          # where her feet stand on the bank
POND = (0., 1.2)                                       # the middle of the hollow the pond lies in


def build(s, t):
    s.world(hour=17.4, wind=(.9, .3), temperature=19)
    s.light(time=17.4, clouds=.25)
    s.camera((-1.2+.15*t, -6.0, 1.7), (-1.0+.1*t, .6, 1.0), 54, focus="balloon")
    s.land(dict(like="plain", scale=90, relief=.7, forms=[dict(at=list(POND), radius=3.6, level=-1.3)]), name="meadow")
    s.ground({"like": "grass", "detail": .5}, on="meadow")
    s.water("calm", z=WATER)                           # the pond lies in a hollow of the land, so it has a real shore
    for k, (x, y, h) in enumerate(((-7, 6, 7), (5, 9, 8))):
        s.plant("oak", pos=(x, y, 0), height=h, seed=k, name=f"tree {k+1}")
    s.person(name="girl", pos=(GIRL[0], GIRL[1], 0), heading=128, who=dict(age=7, sex=0), wear=["dress", "sandals"],
             hair="bob", do=["wait", "look at balloon", "wait"], ground="meadow")
    q = t-TOUCH
    if q < 0:                                          # it is held by the air and comes down at the same easy speed
        x, z = .25*t+.04*sin(2.1*t), START-FALL*t
    else:                                              # on the water it dips in, comes up again and drifts with the wind
        x, z = .25*TOUCH+.08*q, WATER+LOW-.03-.04*sin(7*q)*max(0., 1-q)
    s.mesh(*BALLOON, color="#c3202c", pos=(x, .05*sin(.9*t), z), rot=(5*sin(1.7*t), 8*sin(1.3*t+1), 20*t),
           roughness=.16, name="balloon")
    if q > .8: s.float("balloon", sink=.03)            # from now on the waves move it, and the rings come by themselves
