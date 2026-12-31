"""A grandmother dances with her grandson in the kitchen. Real bodies that hold each other and move by themselves, a morning window, a pendant lamp over the table."""
from math import pi

DURATION, ASPECT = 8, "wide"
MEET = (0, .75, 1.05)                                  # where their hands meet, in metres


def build(s, t):
    u = t/DURATION
    s.light(direction=(.4, .85, .55), color=(1, .93, .8), power=2.6, ambient=.4, horizon=(.5, .5, .48), zenith=(.35, .4, .5))
    s.camera((-1.0+.3*u, -2.4+.3*u, 1.45), (.05, .9, 1.0), 40, focus="grandma")

    # the room: plaster walls, a window in the back wall, oak floor
    s.floor("#b58a5a", made="oak")
    s.box("#e9dcc4", (-2.6, .0, 1.3), (.2, 5.2, 2.6), made="plaster", name="wall.left")
    s.box("#e9dcc4", (2.6, .0, 1.3), (.2, 5.2, 2.6), made="plaster", name="wall.right")
    s.box("#e9dcc4", (0, 2.25, .45), (5.2, .2, .9), made="plaster", name="wall.back.low")
    s.box("#e9dcc4", (0, 2.25, 2.35), (5.2, .2, .5), made="plaster", name="wall.back.high")
    s.box("#e9dcc4", (-1.3, 2.25, 1.5), (2.6, .2, 1.2), made="plaster", name="wall.back.left")
    s.box("#e9dcc4", (2.0, 2.25, 1.5), (1.2, .2, 1.2), made="plaster", name="wall.back.right")
    s.box("#e9dcc4", (0, 0, 2.6), (5.2, 5.2, .2), made="plaster", name="ceiling")
    s.box("#b9d3dc", (.7, 2.2, 1.5), (1.4, .04, 1.2), emission=.45, name="window.pane")

    # the kitchen: counter, cupboards, fridge
    s.box("#c9a577", (-1.6, 2.0, .45), (1.8, .6, .9), made="oak", name="counter.base")
    s.box("#d8c8a8", (-1.6, 2.0, .93), (1.84, .64, .06), made="granite", name="counter.top")
    s.box("#dfe4e8", (-2.05, 1.6, 1.0), (.7, .7, 2.0), made="steel", name="fridge")

    # the table with two cups and a pendant lamp hung from the ceiling
    s.cylinder("#9c6b3f", (-1.05, .95, .735), (.42, .42, .03), made="oak", name="table.top")
    s.cylinder("#7c5330", (-1.05, .95, .36), (.07, .07, .72), made="oak", name="table.stand")
    s.add("mug", "#e8aa57", (-1.2, .8, .77), 1.0, name="table.cup 1")
    s.add("mug", "#dcc89b", (-.9, 1.1, .77), 1.0, name="table.cup 2")
    s.cylinder("#2b2b2b", (-1.05, .95, 2.3), (.006, .006, .6), name="lamp.cord")
    s.cylinder("#f1e6d0", (-1.05, .95, 1.96), (.17, .17, .14), made="plaster", name="lamp.shade")
    s.lamp((-1.05, .95, 1.86), "#ffcf8a", 3, .07, show=True, name="lamp.pendant")

    # the window frame: a white frame with a cross bar
    s.box("#f2efe8", (.7, 2.16, 2.1), (1.5, .08, .06), made="plaster", name="window.frame.top")
    s.box("#f2efe8", (.7, 2.16, .9), (1.5, .08, .06), made="plaster", name="window.frame.sill")
    s.box("#f2efe8", (-.04, 2.16, 1.5), (.06, .08, 1.3), made="plaster", name="window.frame.left")
    s.box("#f2efe8", (1.44, 2.16, 1.5), (.06, .08, 1.3), made="plaster", name="window.frame.right")
    s.box("#f2efe8", (.7, 2.16, 1.5), (.05, .08, 1.2), made="plaster", name="window.bar.upright")
    s.box("#f2efe8", (.7, 2.16, 1.5), (1.4, .08, .05), made="plaster", name="window.bar.across")

    # the grandmother and grandson dance in hold, facing each other
    s.person(name="grandma", pos=(.2, .75, 0), heading=270, who=dict(age=72, sex=0),
             wear=["dress", "shoes"], hair="bun", do=[dict(like="dance in hold", meet=MEET)])
    s.person(name="grandson", pos=(-.2, .75, 0), heading=90, who=dict(age=7, sex=1),
             wear=["tee", "shorts", "trainers"], hair="bob", do=[dict(like="dance in hold", meet=MEET)])
