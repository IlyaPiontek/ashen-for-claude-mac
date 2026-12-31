"""A girl walks over a meadow with her dog, and a ball hops along in front of them. Real bodies that walk by themselves, and a ball that really falls."""
from math import pi

DURATION, ASPECT = 6, "wide"
G = 9.81


def hops(t, height, keeps=.62, first=0.):
    """How high a ball is that was let go from `height`: it falls faster and faster, and every hop is lower than the one before."""
    t -= first
    if t < 0: return height
    down = (2*height/G)**.5
    if t < down: return height-G*t*t/2
    t, up = t-down, (2*G*height)**.5*keeps
    while up > .25:
        if t < 2*up/G: return up*t-G*t*t/2
        t, up = t-2*up/G, up*keeps
    return 0.


def build(s, t):
    s.world(hour=16.6, wind=(1.6, .5), temperature=18)
    s.light(time=16.6, clouds=.3)
    s.camera((1.4+.55*t, -5.2, 1.15), (.4+.8*t, .3, .72), 38, focus="girl")
    s.land(dict(like="hills", relief=5, scale=260, forms=[dict(at=[0, 0], radius=30, level=0)]), name="meadow")
    s.ground("grass", on="meadow")
    for k, (x, y, h) in enumerate(((-9, 17, 9), (6, 24, 11), (15, 15, 8))): s.plant("oak", pos=(x, y, 0), height=h, seed=k, name=f"tree {k+1}")
    s.person(name="girl", pos=(-.6, 0, 0), heading=90, who=dict(age=8, sex=0), wear=[dict(like="dress", color="#c4523a"), "sandals"], hair="bob", do=["walk 7 m"], ground="meadow")
    s.person(name="dog", rig=dict(like="dog", kg=14, belly="#edd6ac"), pos=(.2, .95, 0), heading=90, do=["trot 8 m"], ground="meadow")
    x = 1.0+1.15*t*(1-.05*t)
    z = .09+hops(t, .8)
    s.add("sphere", "#c8402c", (x, -.5, z), .09, rot=(0, x/.09*180/pi, 0), roughness=.45, name="ball")
