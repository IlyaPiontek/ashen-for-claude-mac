"""A boy lets himself drift over a mountain lake in a wooden boat. Real water, a real body, and a boat that the water carries."""
import numpy as np
from math import sin

DURATION, ASPECT = 6, "wide"
SMOOTH = 35                                            # meshes are shaded round where their faces meet at less than 35 degrees
SPEED = 1.1                                            # metres a second


HAND = {}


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
    x = -1.6+SPEED*t
    s.world(hour=9.8, wind=(1.8, .7), temperature=14)  # the wind makes the ripples
    s.light(time=9.8, clouds=.3, haze=.25)
    s.camera((x*.6+2.7, -5.4, 1.25), (x+.15, 0, .62), 36, focus="boat")
    s.land(dict(like="alps", center=[0, 900], forms=[dict(at=[0, 0], radius=640, level=-16)]), name="mountains")
    s.water("lake")
    with s.group(name="boat", pos=(x, 0, -.15)):       # its keel is 15 cm under the waterline
        s.mesh(*HULL, made="oak", name="boat.hull")
        for k, (at, wide) in enumerate(((-.98, .84), (.05, 1.0), (.98, .72))): s.box(made="oak", pos=(at, 0, .33), scale=(.26, wide, .035), name=f"boat.bench {k+1}")
        s.person(name="boy", pos=(-.05, 0, .06), heading=90, who=dict(age=9), wear=["jeans", "hoodie", "trainers"], do=["sitting"], pose=dict(head=[0, 0, 14*sin(.7*t)]))
    s.float("boat", sink=.15, velocity=(SPEED, 0))     # it rides the waves, rolls a little and leaves a wake


# ---- Put here by hand in Gabriel by Ashen: camera, lamps, weather, wind and smoke
import json
GABRIEL_SET = json.loads(r'''{"camera": [], "lamps": [], "weather": {"kind": "own", "amount": 1.0, "speed": 1.0}, "wind": null, "fog": null, "air": null, "hour": null, "sky": null, "move": null, "smoke": [], "guests": [{"id": "dog", "title": "Dog", "film": "Girl and dog", "scene": "c8d5a12f2f1c68a69726.py", "only": ["dog"], "kind": "people", "position": [-0.1654, 4.738, 0.0], "heading": 90.0, "scale": 1.0, "ref": [1.16995, 0.95196, 0.0005], "start": 0.0, "end": "on"}, {"id": "balloon", "title": "Balloon", "film": "Balloon on a pond", "scene": "092afb76768ebbded31e.py", "only": ["balloon"], "kind": "moves", "position": [-1.0, -1.412, 0.0], "heading": 0.0, "scale": 1.0, "ref": [-0.20498, -0.02283, -0.02194], "start": 0.0, "end": "on"}, {"id": "paper boat", "title": "Paper boat", "film": "Paper boat", "scene": "384c949c292bc3020fbe.py", "only": ["paper boat"], "kind": "moves", "position": [2.177, -0.6783, 0.0], "heading": 0.0, "scale": 1.0, "ref": [-0.18661, 0.0, -0.03899], "start": 0.0, "end": "on"}]}''')
GABRIEL_SET.update(kept=('fog', 'wind', 'air', 'layers', 'water', 'panels', 'area_position', 'area_radius', 'reflection_z'), shining=None, flakes={'size': 0.0045, 'streak': 0.06, 'flutter': 0.13, 'color': '#eef5ff'}, drop={'rain': 0.0011, 'storm': 0.0012})


def gabriel_path_at(keys, t, up=2):
    """Where the camera is at a second. `up` is the axis that points to the sky: 2 in the studio, 1 for the path tracer."""
    import math
    a, b = [k for k in range(3) if k != up]

    def ball(k):
        d = [e-q for e, q in zip(k[1], k[2])]
        r = math.sqrt(sum(x*x for x in d)) or 1e-6
        return [math.log(r), math.atan2(d[b], d[a]), math.asin(max(-1, min(1, d[up]/r)))]
    keys = sorted(keys, key=lambda k: k[0])
    if len(keys) == 1 or t <= keys[0][0]: return keys[0][1:]
    if t >= keys[-1][0]: return keys[-1][1:]
    rows, last = [], None
    for k in keys:
        r = ball(k)
        if last is not None: r[1] += 2*math.pi*round((last-r[1])/(2*math.pi))       # the short way round
        last = r[1]
        rows.append([*r, *k[2], k[3], k[4]])
    i = max(n for n, k in enumerate(keys) if k[0] <= t)
    t0, t1 = keys[i][0], keys[i+1][0]
    h, f = t1-t0, (t-t0)/(t1-t0)

    def slope(n, c):
        if not 0 < n < len(keys)-1: return 0.
        before, after = (rows[n][c]-rows[n-1][c])/(keys[n][0]-keys[n-1][0]), (rows[n+1][c]-rows[n][c])/(keys[n+1][0]-keys[n][0])
        return 0. if before*after <= 0 else 2*before*after/(before+after)              # never beyond a key
    out = []
    for c in range(8):
        p, q, m, n = rows[i][c], rows[i+1][c], slope(i, c)*h, slope(i+1, c)*h
        out.append((2*f**3-3*f*f+1)*p+(f**3-2*f*f+f)*m+(3*f*f-2*f**3)*q+(f**3-f*f)*n)
    r, turn, rise, x, y, z, fov, roll = out
    target, r = [x, y, z], math.exp(r)
    eye = list(target)
    eye[a] += r*math.cos(rise)*math.cos(turn)
    eye[b] += r*math.cos(rise)*math.sin(turn)
    eye[up] += r*math.sin(rise)
    return [eye, target, fov, roll]


def gabriel_set(scene, put):
    """The scene, and then what was put on its set. Its own camera and its own rain wait when there are others."""
    order = "direction power color ambient fog horizon zenith clouds stars wind area_position area_radius air softness".split()
    kept, flakes = put["kept"], put["flakes"]

    def build(s, t):
        keys, light, waiting, focus, sky = put["camera"], {}, {}, [], put.get("sky")
        if sky: light.update(put["shining"])
        for name, field in (("wind", "wind"), ("fog", "fog"), ("air", "air"), ("hour", "time")):
            if put[name] is not None: light[field] = put[name]
        if keys:
            eye, target, fov, roll = gabriel_path_at(keys, t)
            film = s.camera

            def rests(*a, **k):
                f = k.get("focus")
                if isinstance(f, (int, float)) and f is not False:          # what was sharp stays sharp, from wherever one looks
                    here, there = a[0] if a else k.get("eye"), a[1] if len(a) > 1 else k.get("target", (0, 0, 0))
                    away = sum((q-p)**2 for p, q in zip(here, there))**.5 if k.get("on") is None and "to" not in k and here is not None else 0
                    f = tuple(float(p+(q-p)*f/away) for p, q in zip(here, there)) if away else "auto"
                if f is not None: focus[:] = [f]
            film(eye, target, fov=fov, roll=roll)
            waiting.update(camera=film, fly=s.fly)
            s.camera = s.fly = rests
        if light:
            shine, lit = s.light, []

            def mixed(*a, **k):
                lit.append(1)
                own = {**dict(zip(order, a)), **k}
                return shine(**{**({n: v for n, v in own.items() if n in kept} if sky else own), **light})
            waiting["light"], s.light = shine, mixed
        weather = put["weather"]
        if weather["kind"] != "own":
            waiting["weather"], s.weather = s.weather, lambda *a, **k: None
        try: scene(s, t)
        finally:
            for name, real in waiting.items(): setattr(s, name, real)
        if light and not lit: s.light(**light)
        if focus: s.camera(eye, target, fov=fov, roll=roll, focus=focus[0])
        for l in put["lamps"]:
            s.lamp(l["position"], color=l["color"], power=l["power"], radius=l["radius"], show=l["show"], **(dict(aim=l["aim"], spread=l["spread"]) if l["aim"] else {}))
        for c in put["smoke"]: s.volume(c["kind"], c["position"], radius=c["radius"], height=c["height"], density=c["density"])
        if weather["kind"] not in ("own", "none"):
            kind, much, more = weather["kind"], weather["amount"], {}
            fall = {"rain": -9.8, "storm": -10.8, "snow": -1.42}[kind]*weather["speed"]
            if weather["speed"] != 1: more["velocity"] = (0, 0, fall)
            if kind in put["drop"] and much > 1: more["size"] = put["drop"][kind]*much
            world = getattr(s, "scene", None)
            if kind == "snow" and getattr(world, "reflection_z", None) is not None and not (getattr(world, "_nature", None) or {}).get("water"):
                kind, more = None, dict(flakes, fall=1., velocity=(0, 0, fall))
            s.weather(kind, much, **more)
    return build


build = gabriel_set(build, GABRIEL_SET)
# ---- until here
