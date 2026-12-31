"""A grandmother and her grandson dance in the kitchen on a sunny morning. The kettle is on, the sun comes in through the window,
and they dance on the open floor, facing each other. Real bodies that dance by themselves, and the room really stands."""
from math import sin, cos

SMOOTH = 35
DURATION, ASPECT = 7, "wide"
HIGH, BACK, LEFT, RIGHT = 2.6, 1.9, -2.2, 2.3          # the ceiling and three walls. The fourth is where the camera stands
TOP = .75                                              # the height of the table
WALL, WHITE, WOOD, BLUE = "#e6dccb", "#f3efe6", "#b98a58", "#5d7f8c"


def window(s, x, y, z, wide, high):
    """An opening in the back wall: four pieces of wall round it and a frame in it. The daylight comes from outside."""
    a, b = x-wide/2, x+wide/2
    s.box(WALL, ((LEFT+a)/2, y+.1, 0), (a-LEFT, .2, HIGH), roughness=.95, grain=.15, name="wall.back.left")
    s.box(WALL, ((b+RIGHT)/2, y+.1, 0), (RIGHT-b, .2, HIGH), roughness=.95, grain=.15, name="wall.back.right")
    s.box(WALL, (x, y+.1, 0), (wide, .2, z), roughness=.95, grain=.15, name="wall.back.below")
    s.box(WALL, (x, y+.1, z+high), (wide, .2, HIGH-z-high), roughness=.95, grain=.15, name="wall.back.above")
    for k, (px, pz, w, h) in enumerate(((a+.025, z, .05, high), (b-.025, z, .05, high), (x, z, .05, high), (x, z, wide, .05), (x, z+high-.05, wide, .05), (x, z+high*.62, wide, .035))):
        s.box(WHITE, (px, y+.08, pz), (w, .06, h), roughness=.4, name=f"window.bar {k+1}")
    s.box(WHITE, (x, y-.02, z-.03), (wide+.16, .26, .035), roughness=.4, name="window.sill")


def cupboards(s, x, y, count, wide=.6, deep=.6):
    """Cupboards in a row on a dark foot, each with a door and a handle, and one worktop on all of them."""
    long = count*wide
    s.box("#2f2b28", (x, y-deep/2+.03, 0), (long, deep-.06, .1), name="cupboard.foot")
    s.box("#33474f", (x, y-deep/2, .1), (long, deep, .76), roughness=.7, name="cupboard.body")
    for k in range(count):
        at = x-long/2+(k+.5)*wide
        s.box(BLUE, (at, y-deep-.01, .12), (wide-.018, .02, .72), roughness=.42, name=f"cupboard.door {k+1}")
        s.box("#c8a35a", (at, y-deep-.035, .74), (.16, .015, .015), metallic=1, roughness=.3, name=f"cupboard.handle {k+1}")
    s.box("#d9d3c6", (x, y-deep/2-.015, .86), (long+.04, deep+.05, .04), made="marble", name="cupboard.worktop")


def table(s, x, y, wide=1.0, deep=.7):
    for i in (-1, 1):
        for j in (-1, 1): s.box(WOOD, (x+i*(wide/2-.06), y+j*(deep/2-.06), 0), (.055, .055, TOP-.035), made="oak", name=f"table.leg {i}{j}")
    s.box(WOOD, (x, y, TOP-.035), (wide, deep, .035), made="oak", name="table.top")
    s.box(WOOD, (x, y, TOP-.12), (wide-.16, deep-.16, .085), made="oak", name="table.apron")


def build(s, t):
    ease = .5-.5*cos(3.14159*s.u)
    s.light(direction=(.42, .78, .46), color=(1, .9, .74), power=7, ambient=1.05, horizon=(.8, .86, .94), zenith=(.5, .64, .86), wind=(.8, .3))
    s.camera((-1.55+.35*ease, -2.9+.2*ease, 1.45), (.05, .2, 1.0), 40, focus="grandma")

    s.floor("#c79a68", size=5.6, made="oak")
    s.box("#7d9a5c", (0, 32, -.45), (90, 60, .1), name="garden.lawn")          # what one sees through the window
    s.plant("oak", pos=(2.6, 11, -.35), height=5.5, seed=4, name="garden.tree")
    s.box(WALL, (LEFT-.1, -.6, 0), (.2, 5.2, HIGH), roughness=.95, grain=.15, name="wall.left")
    s.box(WALL, (RIGHT+.1, -.6, 0), (.2, 5.2, HIGH), roughness=.95, grain=.15, name="wall.right")
    s.box("#f5f1e8", (0, -.6, HIGH), (4.9, 5.4, .12), name="ceiling")
    s.box(WHITE, (0, BACK-.01, 0), (RIGHT-LEFT, .02, .09), name="wall.skirting")
    window(s, .75, BACK, 1.0, 1.3, 1.15)
    cupboards(s, -1.3, BACK, 3)

    # On the worktop and on the shelf above it
    s.cylinder("#c9d0d3", (-1.55, 1.55, .9), (.2, .2, .2), metallic=1, roughness=.28, name="kettle.body")
    s.cylinder("#2b2b2b", (-1.55, 1.55, 1.1), (.05, .05, .03), name="kettle.knob")
    s.box(WOOD, (-1.4, BACK-.1, 1.62), (1.5, .2, .03), made="oak", name="shelf.board")
    for k, x in enumerate((-1.75, -1.05)): s.box("#3a3632", (x, BACK-.08, 1.47), (.025, .16, .15), metallic=1, roughness=.5, name=f"shelf.bracket {k+1}")
    for k, (x, w, h, c) in enumerate(((-1.85, .13, .2, "#cfa46a"), (-1.67, .11, .15, "#7f9a78"), (-1.5, .12, .18, "#c2694a"), (-1.2, .22, .07, WHITE))):
        s.cylinder(c, (x, BACK-.1, 1.65), (w, w, h), made="ceramic", name=f"shelf.jar {k+1}")

    # The table on the right, with a cup of tea that steams, and a bowl of fruit
    table(s, 1.35, 1.0)
    s.add("mug", "#c2512f", (1.2, .9, TOP), .55, name="cup")
    s.volume("steam", (1.2, .9, TOP+.1), .16)
    s.sphere("#e08a2e", (1.6, 1.12, TOP+.055), .055, name="fruit.orange")          # a sphere's position is its middle: rest it on the top
    s.sphere("#e5c23a", (1.55, .85, TOP+.05), .05, name="fruit.lemon")

    # The lamp hangs on its cord from the ceiling, over the table
    s.cylinder("#222222", (1.35, 1.0, 1.72), (.008, .008, HIGH-1.72), name="lamp.cord")
    s.cylinder("#33524c", (1.35, 1.0, 1.6), (.3, .3, .13), roughness=.35, name="lamp.shade")

    # The two dance on the open floor, facing each other. Their feet stay on the floor, they do not move about
    s.person(name="grandma", pos=(-.35, .2, 0), heading=90, who=dict(age=72, sex=0), hair="bun",
             wear=[dict(like="skirt", color="#4a4f63"), dict(like="shirt", color="#d8b7a4"), dict(like="shoes", color="#3b2a22")],
             do=["dance"], smile=.6)
    s.person(name="boy", pos=(.45, .2, 0), heading=270, who=dict(age=7, sex=1),
             wear=[dict(like="shorts", color="#3f6f8f"), dict(like="tee", color="#e2c04a"), dict(like="trainers", color="#f2f2f2")],
             do=["dance"], smile=.8)
