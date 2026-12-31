"""Morning in a small kitchen. An old woman sits at the table and has her coffee, the sun comes in through the window.

What it shows: a room whose walls, furniture and lamp really stand and hang. A box and a cylinder stand ON their position, so whatever is on the
floor has z=0, and what is on the table has the height of the table top."""
from math import sin, cos, radians

DURATION, ASPECT = 6, "wide"
HIGH, BACK, LEFT, RIGHT = 2.6, 1.9, -2.2, 2.3          # the ceiling and three walls. The fourth is where the camera stands
TOP = .75                                              # the height of the table
WALL, WHITE, WOOD, BLUE = "#e6dccb", "#f3efe6", "#b98a58", "#5d7f8c"


def window(s, x, y, z, wide, high):
    """An opening in the back wall: four pieces of wall round it, and a frame in it. The daylight comes from outside, not from a white plate."""
    a, b = x-wide/2, x+wide/2
    s.box(WALL, ((LEFT+a)/2, y+.1, 0), (a-LEFT, .2, HIGH), roughness=.95, grain=.15, name="wall.back.left")
    s.box(WALL, ((b+RIGHT)/2, y+.1, 0), (RIGHT-b, .2, HIGH), roughness=.95, grain=.15, name="wall.back.right")
    s.box(WALL, (x, y+.1, 0), (wide, .2, z), roughness=.95, grain=.15, name="wall.back.below")
    s.box(WALL, (x, y+.1, z+high), (wide, .2, HIGH-z-high), roughness=.95, grain=.15, name="wall.back.above")
    for k, (px, pz, w, h) in enumerate(((a+.025, z, .05, high), (b-.025, z, .05, high), (x, z, .05, high), (x, z, wide, .05), (x, z+high-.05, wide, .05), (x, z+high*.62, wide, .035))):
        s.box(WHITE, (px, y+.08, pz), (w, .06, h), roughness=.4, name=f"window.bar {k+1}")
    s.box(WHITE, (x, y-.02, z-.03), (wide+.16, .26, .035), roughness=.4, name="window.sill")


def cupboards(s, x, y, count, wide=.6, deep=.6):
    """Cupboards in a row on a dark foot, each with a door and a handle, and one worktop on all of them that juts out a little."""
    long = count*wide
    s.box("#2f2b28", (x, y-deep/2+.03, 0), (long, deep-.06, .1), name="cupboard.foot")
    s.box("#33474f", (x, y-deep/2, .1), (long, deep, .76), roughness=.7, name="cupboard.body")
    for k in range(count):
        at = x-long/2+(k+.5)*wide
        s.box(BLUE, (at, y-deep-.01, .12), (wide-.018, .02, .72), roughness=.42, name=f"cupboard.door {k+1}")
        s.box("#c8a35a", (at, y-deep-.035, .74), (.16, .015, .015), metallic=1, roughness=.3, name=f"cupboard.handle {k+1}")
    s.box("#d9d3c6", (x, y-deep/2-.015, .86), (long+.04, deep+.05, .04), made="marble", name="cupboard.worktop")


def table(s, x, y, wide=1.15, deep=.75):
    for i in (-1, 1):
        for j in (-1, 1): s.box(WOOD, (x+i*(wide/2-.06), y+j*(deep/2-.06), 0), (.055, .055, TOP-.035), made="oak", name=f"table.leg {i}{j}")
    s.box(WOOD, (x, y, TOP-.035), (wide, deep, .035), made="oak", name="table.top")
    s.box(WOOD, (x, y, TOP-.12), (wide-.16, deep-.16, .085), made="oak", name="table.apron")


def chair(s, name, x, y, turn):
    """A chair that looks along +X when turn is 0."""
    def at(u, v, z): return x+u*cos(radians(turn))-v*sin(radians(turn)), y+u*sin(radians(turn))+v*cos(radians(turn)), z
    for u in (-1, 1):
        for v in (-1, 1): s.box(WOOD, at(.185*u, .185*v, 0), (.036, .036, .88 if u < 0 else .39), (0, 0, turn), made="oak", name=f"{name}.leg {u}{v}")
    s.box(WOOD, at(0, 0, .39), (.42, .42, .03), (0, 0, turn), made="oak", name=name+".seat")
    for k in range(3): s.box(WOOD, at(-.185, 0, .54+.12*k), (.018, .36, .06), (0, 0, turn), made="oak", name=f"{name}.back {k+1}")


def build(s, t):
    ease = .5-.5*cos(3.14159*s.u)
    s.light(direction=(.42, .78, .46), color=(1, .9, .74), power=7, ambient=1.05, horizon=(.8, .86, .94), zenith=(.5, .64, .86))
    s.camera((-1.35+.3*ease, -2.75+.25*ease, 1.42), (.12, .5, .92), 40, focus="grandma")

    s.floor("#c79a68", size=5.6, made="oak")
    s.box("#7d9a5c", (0, 32, -.45), (90, 60, .1), name="garden.lawn")          # what one sees through the window
    s.plant("oak", pos=(2.6, 11, -.35), height=5.5, seed=4, name="garden.tree")
    s.box(WALL, (LEFT-.1, -.6, 0), (.2, 5.2, HIGH), roughness=.95, grain=.15, name="wall.left")
    s.box(WALL, (RIGHT+.1, -.6, 0), (.2, 5.2, HIGH), roughness=.95, grain=.15, name="wall.right")
    s.box("#f5f1e8", (0, -.6, HIGH), (4.9, 5.4, .12), name="ceiling")
    s.box(WHITE, (0, BACK-.01, 0), (RIGHT-LEFT, .02, .09), name="wall.skirting")
    window(s, .75, BACK, 1.0, 1.3, 1.15)
    cupboards(s, -1.0, BACK, 4)

    # On the worktop and above it. Everything lies on something: the shelf is held by two brackets
    s.cylinder("#c9d0d3", (-1.55, 1.55, .9), (.2, .2, .2), metallic=1, roughness=.28, name="kettle.body")
    s.cylinder("#2b2b2b", (-1.55, 1.55, 1.1), (.05, .05, .03), name="kettle.knob")
    s.box(WOOD, (-1.05, BACK-.1, 1.62), (1.5, .2, .03), made="oak", name="shelf.board")
    for k, x in enumerate((-1.6, -.5)): s.box("#3a3632", (x, BACK-.08, 1.47), (.025, .16, .15), metallic=1, roughness=.5, name=f"shelf.bracket {k+1}")
    for k, (x, w, h, c) in enumerate(((-1.62, .13, .2, "#cfa46a"), (-1.44, .11, .15, "#7f9a78"), (-1.27, .12, .18, "#c2694a"), (-.95, .22, .07, WHITE), (-.62, .1, .16, "#d8c48f"))):
        s.cylinder(c, (x, BACK-.1, 1.65), (w, w, h), made="ceramic", name=f"shelf.jar {k+1}")

    table(s, .55, .25)
    chair(s, "chair", -.2, .25, 0)
    chair(s, "chair 2", 1.32, .25, 180)
    s.add("mug", "#c2512f", (.3, .1, TOP), .55, name="cup")
    s.cylinder(WHITE, (.62, .32, TOP), (.24, .24, .018), made="ceramic", name="plate")
    s.sphere("#c98a45", (.62, .32, TOP+.045), (.07, .05, .032), made="bread", name="plate.bun")
    s.volume("steam", (.3, .1, TOP+.08), .16)

    # The lamp hangs on its cord from the ceiling
    s.cylinder("#222222", (.55, .25, 1.72), (.008, .008, HIGH-1.72), name="lamp.cord")
    s.cylinder("#33524c", (.55, .25, 1.6), (.3, .3, .13), roughness=.35, name="lamp.shade")

    # pos is where her feet would stand, on the floor. Sitting down brings her hips about 40 cm back, over the seat
    s.person(name="grandma", pos=(.12, .25, 0), heading=90, who=dict(age=74, sex=0), hair="bun",
             wear=[dict(like="skirt", color="#4a4f63"), dict(like="shirt", color="#d8b7a4"), dict(like="shoes", color="#3b2a22")],
             do=["sitting"], smile=.35, pose=dict(head=[4*sin(.6*t), 0, 9*sin(.45*t)]))
