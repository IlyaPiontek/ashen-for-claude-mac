"""A rat comes along the wall of a cellar, laps at a puddle, turns, looks straight into the camera for a while and runs off.

What it shows: s.animal. The animal gets its places and seconds, what it looks at and when its nose is down. The rest it does by itself: it sets
its feet, bends along the way, turns its body when it has to look behind itself, sniffs, breathes and drags its tail along."""
from math import sin

DURATION, ASPECT = 8, "wide"
EYE = (-.12, -.74, .115)                                 # the camera lies on the floor
HOME = (.17, .03)                                        # where the rat stands while it drinks: its nose is 17 cm in front of it


def build(s, t):
    s.light(direction=(-.55, -.25, .6), color=(.62, .72, .9), power=.5, ambient=.16, horizon=(.05, .06, .08), zenith=(.03, .04, .06), fog=.1)
    s.lamp((.62, .5, .85), "#ffc27a", 1.5+.08*sin(23*t)+.05*sin(41*t), .035, name="lamp")
    s.camera(EYE, (.09, .02, .05), 34, focus="rat")
    s.floor("#6a655c", made="concrete", size=8)
    s.box("#7a5a48", (0, .82, 0), (6, .3, 2.2), made="brick", name="wall")
    s.box("#5a4632", (-.95, .46, 0), (.42, .3, .3), (0, 0, 8), made="oak", name="crate")
    s.cylinder("#7d8285", (.72, .52, 0), (.06, .06, 2.2), metallic=1, roughness=.5, name="pipe")
    s.cylinder("#1b2023", (-.02, 0, 0), (.42, .24, .0035), roughness=.02, reflection=.9, name="puddle")
    s.animal("rat", name="rat",
             way=[(0, 1.15, .5), (1.5, *HOME), (6.3, *HOME), (7.4, -1.15, .42)],      # it stays where the same place stands twice
             down=[(0, 0), (1.55, 1), (3.3, 0)], lick=(1.8, 3.2),                     # the nose down, and the tongue out
             look=[(0, None), (3.7, EYE), (6.2, None)])                               # a point it looks at, and None for straight on
