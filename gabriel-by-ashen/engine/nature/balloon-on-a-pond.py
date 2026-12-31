"""A red balloon sinks down on a pond in a meadow, touches it, dips in a little and drifts off. The air holds what is light, and water answers."""
import numpy as np
from math import cos, exp, pi, sin

DURATION, ASPECT = 7, "wide"
SMOOTH = 35                                            # meshes are shaded round where their faces meet at less than 35 degrees
WATER = -.28                                           # how high the water stands, in metres
ROUND = .17                                            # the radius of the balloon
TOUCH = 2.2                                            # the second in which it touches the water


def balloon(r=ROUND):
    """A round body that narrows to a small knot."""
    a = np.linspace(.02, pi-.02, 48)
    b = np.linspace(0, 2*pi, 65)[:-1]
    out, up = np.sin(a)*(1+.10*np.cos(a))*r, np.cos(a)*1.14*r
    out[-3:], up[-3:] = [.013, .007, .011], [-1.17*r, -1.21*r, -1.26*r]
    p = np.stack([np.outer(out, np.cos(b)), np.outer(out, np.sin(b)), np.repeat(up[:, None], 64, 1)], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(47), np.arange(64), indexing="ij")
    k, l = (i*64+j).ravel(), (i*64+(j+1) % 64).ravel()  # the last column joins the first, so there is no seam
    return p, np.concatenate([np.stack([k, k+64, l+64], 1), np.stack([k, l+64, l], 1)])


BALLOON = balloon()
LOW = 1.26*ROUND                                       # from its middle down to the knot


def build(s, t):
    s.world(hour=17.4, wind=(.9, .3), temperature=19)
    s.light(time=17.4, clouds=.25)
    s.camera((-.5+.04*t, -3.3, .55), (.05, 0, WATER+.24), 38, focus="balloon")
    s.land(dict(like="plain", scale=90, relief=.7, forms=[dict(at=[0, 1.2], radius=5.6, level=-1.3)]), name="meadow")
    s.ground("meadow", on="meadow")
    s.water("calm", z=WATER)                           # the pond lies in a hollow of the land, so it has a real shore
    q = t-TOUCH
    if q < 0:                                          # a balloon does not fall faster and faster, the air holds it: half a metre a second, with some swaying
        x, z = .30*q+.05*sin(2.1*q), WATER+LOW-.03-.55*q
    else:                                              # it dips in, comes up again and drifts with the wind
        x, z = .10*q, WATER+LOW-.03-.05*exp(-2.4*q)*sin(8*q)
    s.mesh(*BALLOON, color="#c3202c", pos=(x, .05*sin(.9*q), z), rot=(5*sin(1.7*t), 8*sin(1.3*t+1), 20*t), roughness=.16, name="balloon")
    if q > 1.2: s.float("balloon", sink=.03)           # from now on the waves move it. The rings come by themselves
