"""What nature does without being asked. Nobody who writes "a boat on a lake" means a boat on a sheet of glass.

  apply   whatever falls into water throws it up and leaves rings, as large and as high as its size and its speed make them. This is
          done for every scene with water, unless the scene has rings of its own at that place, or says SPLASHES = False.
          A boat, a duck or a ball that lies in the water rides the waves and leaves a wake, also when the scene did not ask for it.
          NATURAL = False in a scene turns all of this off
  check   looks through a scene for what cannot be: people and animals built out of shapes, water that is a plate, things that hover
          above water or ground, that fall at one speed like a lift, or that lie on waves without moving with them. Each finding says
          how to put it right, in words for whoever writes the scene

A scene is looked through once, and what was found is kept until it changes."""
from contextlib import suppress
import hashlib
import json
import math
import os
from pathlib import Path
import time

import numpy as np

CACHE = Path(os.environ.get("GABRIEL_CACHE") or Path.home()/"Library/Caches/Gabriel by Ashen")/"natural"
VERSION, G = 15, 9.81
LIVING = {"person", "measured", "crowd", "figure", "sculpture", "sculpt", "bring", "model", "people"}
BEINGS = set("""person man woman boy girl child kid baby toddler teenager human people lady gentleman grandmother grandfather grandma grandpa mother father mum mom dad son daughter
    fisherman rower sailor captain dancer runner walker driver farmer worker soldier pilot astronaut diver swimmer skater cyclist rider king queen prince princess knight nurse doctor
    dog puppy hound cat kitten horse foal pony cow calf bull sheep lamb goat pig deer stag doe fox wolf bear cub lion tiger leopard elephant giraffe zebra rabbit hare squirrel mouse rat
    bird duck duckling swan goose gull seagull heron owl eagle hawk crow raven pigeon sparrow robin parrot penguin chicken hen rooster fish carp trout salmon shark whale dolphin seal
    turtle tortoise frog toad snake lizard monkey ape gorilla camel donkey hedgehog badger otter beaver bee butterfly dragonfly
    mann frau junge maedchen mädchen kind hund katze pferd vogel ente schwan fisch reh hirsch hase kuh schaf""".split())
WATERY = set("water lake pond sea ocean river stream creek bay lagoon see teich meer fluss bach wasser".split())
FLOATS = set("""boat ship rowboat rowing canoe kayak raft yacht sailboat ferry dinghy gondola barge duck duckling swan goose ball balloon buoy bottle leaf leaves lily lilies pad pads
    log driftwood plank lantern lanterns petal petals toy ring float iceberg floe boot schiff ente schwan kahn floss floß""".split())
LIGHT = set("""balloon balloons feather feathers leaf leaves petal petals snow snowflake snowflakes flake flakes bubble bubbles paper sheet page pages parachute seed seeds dandelion ash ashes ember embers
    confetti lantern lanterns kite plane dust pollen cloth scarf ribbon handkerchief umbrella letter note""".split())
CARRIED = set("""bird birds gull gulls seagull seagulls crow crows pigeon pigeons eagle hawk owl bat bats bee bees butterfly butterflies dragonfly dragonflies fly flies firefly fireflies insect insects
    plane airplane aeroplane helicopter drone rocket spaceship ufo airship zeppelin blimp kite cloud clouds sun moon star stars planet planets comet meteor sky fog mist haze smoke steam dust snow rain spark sparks ember embers
    ash bubble bubbles lamp lamps light lights beam beams bulb bulbs chandelier sign signs title text letters logo word words glow halo aurora rainbow ghost spirit angel fairy elevator lift crane hook rope wire wires cable cables
    curtain curtains spray splash drops droplets reflection caustics particles leaves petals confetti flock swarm balloon balloons lantern lanterns string strings bunting flag flags garland branch branches canopy""".split())


# Not alive on purpose, whatever it is called after
MADE = set("""toy statue statues figurine monument bust robot android snow paper origami puppet doll plush teddy lego wooden rocking carved bronze marble stone clay cartoon icon logo drawing drawn painted painting
    poster picture shadow silhouette skeleton chess chocolate gingerbread balloon ghost mannequin scarecrow carousel trophy sculpture weathervane garden constellation cutout sign""".split())
FLOORS = set("floor ground deck pier jetty dock street road pavement sidewalk stage platform yard terrace tiles carpet boden".split())
# What stands on its own feet or on something else, and never hangs
STANDS = set("""table desk counter worktop chair armchair stool bench sofa couch bed wardrobe dresser cupboard fridge refrigerator freezer stove oven cooker bookcase piano wall walls house hut cabin barn shed tower
    car truck van bus tractor barrel tent well statue pedestal column pillar gravestone bin""".split())
SHAPES = {"sphere", "box", "cylinder", "cone", "ring", "capsule", "pill", "torus", "plane", "disc", "pyramid", "tube"}


def words_of(name): return [w for w in "".join(c if c.isalpha() else " " for c in str(name).lower()).split()]


def kind_words(name):
    """The last word says what it is. A dog bowl is a bowl."""
    w = [x for x in words_of(name) if len(x) > 1]
    return w[-1] if w else ""


def water_of(scene): return (getattr(scene, "_nature", None) or {}).get("water")


def wants(shot):
    """Whether there can be water in a scene at all, told from how it is written."""
    if hasattr(shot, "build"): return "water" in shot.calls and shot.build.__globals__.get("NATURAL", True) is not False
    return "water" in shot.data


def splashes(shot): return not hasattr(shot, "build") or shot.build.__globals__.get("SPLASHES", True) is not False


def written(shot):
    text = shot.text if hasattr(shot, "build") else json.dumps(shot.written, sort_keys=True).encode()
    hand = json.dumps(shot.data.get("hand") or {}, sort_keys=True, default=str) if hasattr(shot, "build") else ""
    return hashlib.sha256(b"%d " % VERSION+(text if isinstance(text, bytes) else text.encode())+hand.encode()).hexdigest()[:24]


# ---- looking through a scene

class Ground:
    """How high the land stands at a place. The water goes on under the land, so whoever stands on the shore is not above water."""

    def __init__(self, scene, names):
        some, self.floors = [], []
        for key, one in zip(names, scene.objects):
            mesh = getattr(one, "mesh", None)
            if mesh is None or not len(mesh.positions) or getattr(one, "_nature_tag", None): continue
            if not self.is_land(mesh):
                # A floor with boards or tiles on it is only there as the thing that carries them
                if kind_words(key) in FLOORS and len(mesh.positions) < 400 and getattr(one, "count", 1) < 2:
                    p = np.asarray(mesh.positions, float) @ np.asarray(one.transform, float).T+np.asarray(one.position, float)
                    if (np.ptp(p, axis=0)[:2] > 1.5).all() and np.ptp(p[:, 2]) < .5: self.floors.append((p.min(0), p.max(0)))
                continue
            p = np.asarray(mesh.positions, float) @ np.asarray(one.transform, float).T+np.asarray(one.position, float)
            some.append(p[(np.abs(p[:, :2]) < 3000).all(1)])
        self.tree = None
        if some and sum(map(len, some)):
            from scipy.spatial import cKDTree
            p = np.concatenate(some)
            self.tree, self.z = cKDTree(p[:, :2]), p[:, 2]

    @staticmethod
    def is_land(mesh): return any(c.__name__ == "Land" for c in type(mesh).__mro__)

    def __call__(self, x, y, under=np.inf):
        """The highest of what lies under this height."""
        if not np.isfinite((x, y)).all(): return None
        some = [hi[2] for lo, hi in self.floors if lo[0] <= x <= hi[0] and lo[1] <= y <= hi[1] and hi[2] <= under+.1]
        land = self.land(x, y)
        if land is not None and (land <= under+.5 or not some): some.append(land)
        return float(max(some)) if some else None

    def land(self, x, y):
        if self.tree is None: return None
        far, k = self.tree.query((x, y), k=min(4, len(self.z)))
        w = 1/np.maximum(np.atleast_1d(far), 1e-6)
        return float((self.z[np.atleast_1d(k)]*w).sum()/w.sum())


class Look:
    """How far every element reaches at many moments, and what it is."""

    def __init__(self, shot, rate=12, most=110, patience=20., guests=True):
        import alone
        from types import SimpleNamespace
        from studio import bench, point
        from studio.direct import Script
        import added
        end = shot.data["duration"]
        n = max(8, min(most, int(end*rate)+1))
        plain = added.plain if guests else added.alone
        with plain():                                    # a crowded town takes longer, so it is looked at less often
            for part in (.31, .37):
                began = time.monotonic(); some = shot.frame(end*part)[0]; took = time.monotonic()-began
        self.things, self.ground, self.earth = len(some.objects), Ground(some, shot.meshes), {k for k, o in zip(shot.meshes, some.objects) if getattr(o, "mesh", None) is not None and Ground.is_land(o.mesh)}
        self.times = np.linspace(0, end*(1-1e-6), int(np.clip(patience/max(took*1.4, 1e-3), min(n, 16), n)))
        self.rows, order, self.own, self.water, self.led, self.eyes = {}, [], {}, [], {}, []
        script = isinstance(shot, Script)
        with plain():
            for k, t in enumerate(self.times):
                calls = point.Calls() if script else None
                scene, camera = shot.frame(float(t), calls=calls) if script else shot.frame(float(t))
                names, kinds = alone.titles_of(SimpleNamespace(told=calls.told if script else {}), shot)
                if k == 0 and script:                    # s.floor is laid by the renderer, with boards or tiles that are not in the scene yet
                    for one in calls.told.values():
                        if one["call"] != "floor": continue
                        z, wide = (float(one["given"].get(n, v)) if isinstance(one["given"].get(n, v), (int, float)) else v for n, v in (("z", 0.), ("size", 120.)))
                        self.ground.floors.append((np.array([-wide/2, -wide/2, z-.1]), np.array([wide/2, wide/2, z])))
                for name, one in (calls.told if script else {}).items():         # who is pushed along by hand
                    if one["call"] == "person" and not one["given"].get("on") and "do" not in one["given"]: self.led.setdefault(name, []).append((float(t), np.array(one["given"].get("pos", (0, 0, 0)), float), one["given"].get("motion"), bool(one["given"].get("rig"))))
                self.eyes.append(np.asarray(getattr(camera, "eye", (0, 0, 0)), float))
                w = water_of(scene)
                self.water.append(w and dict(w))
                self.mirror = getattr(scene, "reflection_z", None)
                for key, one in zip(shot.meshes, scene.objects):
                    if one is None or getattr(one, "_nature_tag", None) == "water" and w: continue
                    if key not in self.rows:
                        self.rows[key] = names.get(key, key), kinds.get(key) or kinds.get(key.split(".")[0]) or alone.kind_of(one)
                        order.append(key)
                    many = hasattr(one, "records") and getattr(one, "count", 1) > 6 and not hasattr(one, "who")
                    reach = bench.spread(one)
                    if not len(reach): continue
                    self.own.setdefault(key, {})[k] = reach.min(0), reach.max(0), bool(getattr(one, "_float_party", None)), many
        self.elements = [dict(name=title, kind=kind, keys=[k for k in order if alone.matching(self.rows[k][0], frozenset(heads))]) for title, kind, heads in alone.sorted_out([(k, *self.rows[k]) for k in order])]
        self.end = end
        for e in self.elements:
            n = len(self.times)
            e["low"], e["high"], e["there"], e["floated"] = np.full((n, 3), np.nan), np.full((n, 3), np.nan), np.zeros(n, bool), np.zeros(n, bool)
            e["land"] = bool(e["keys"]) and all(k in self.earth for k in e["keys"])
            e["many"] = all(v[3] for key in e["keys"] for v in self.own.get(key, {}).values()) if any(self.own.get(k) for k in e["keys"]) else True
            for key in e["keys"]:
                for k, (lo, hi, floated, _) in self.own.get(key, {}).items():
                    e["low"][k] = lo if not e["there"][k] else np.minimum(e["low"][k], lo)
                    e["high"][k] = hi if not e["there"][k] else np.maximum(e["high"][k], hi)
                    e["there"][k] = True
                    e["floated"][k] |= floated

        # Somebody took a plate for water. What lies on it is judged by its upper side
        self.plate = next(((np.nanmedian(e["low"], 0), np.nanmedian(e["high"], 0)) for e in self.elements if kind_words(e["name"]) in WATERY and e["there"].any() and not e["many"]), None)

    def surface(self, k, x, y):
        """How high the water stands at a place, waves counted."""
        w = self.water[k]
        if not w: return None
        from studio.nature import water_surface
        return float(water_surface(x, y, float(self.times[k]), w)[0])

    def dry(self, k, x, y, z=np.inf):
        """Whether there is land and no water at a place, or a pier."""
        g = self.ground(x, y, z)
        return g is not None and bool(self.water[k]) and g > self.surface(k, x, y)-.01


def crossings(shot, look):
    """When and where something comes into the water from above, how wide it is there and how fast. Also what comes out of it."""
    out = []
    for e in look.elements:
        if e["many"] or not e["there"].any(): continue
        last = None
        for k in range(len(look.times)):
            if not e["there"][k] or not look.water[k]: last = None; continue
            lo, hi = e["low"][k], e["high"][k]
            x, y = (lo[:2]+hi[:2])/2
            wide = float(np.mean(hi[:2]-lo[:2]))/2
            if wide > 12 or look.dry(k, x, y, lo[2]): last = None; continue            # land, a pier, the bed of the lake
            gap = float(lo[2]-look.surface(k, x, y))
            if last is not None and not (e["floated"][k] and e["floated"][k-1]):
                was, t0 = last
                t1 = float(look.times[k])
                if was > 0 >= gap or was < 0 <= gap and e["high"][k-1][2] > 0:
                    f = was/(was-gap) if was != gap else 0.
                    speed = (was-gap)/(t1-t0)
                    go = (lo[:2]+hi[:2]-e["low"][k-1][:2]-e["high"][k-1][:2])/2/(t1-t0)
                    if abs(speed) > .12: out.append(dict(at=t0+f*(t1-t0), x=float(x), y=float(y), wide=min(wide, 3.), high=float(hi[2]-lo[2]), speed=math.copysign(math.hypot(speed, .6*float(np.hypot(*go))), speed), go=[float(go[0]), float(go[1])], name=e["name"], k=k))
            last = gap, float(look.times[k])
    out.sort(key=lambda c: c["at"])
    kept = []
    for c in out:                                        # a thing that bobs crosses many times. Once a second is enough
        if any(c["name"] == o["name"] and c["at"]-o["at"] < .8 and abs(c["speed"]) < 1.5*abs(o["speed"]) for o in kept): continue
        kept.append(c)
    return kept


def lying(look):
    """What lies in the water and would float, but was not told to: its parts, from when to when, and which way it goes."""
    out = []
    if not any(look.water): return out
    dt = float(look.times[1]-look.times[0])
    for e in look.elements:
        if e["many"] or not (set(words_of(e["name"])) & FLOATS or e.get("swims")) or e["floated"].any() or not e["there"].any(): continue
        low, high = e["low"], e["high"]
        size = float(np.nanmedian(np.linalg.norm(high-low, axis=1)))
        if size > 40: continue
        z = np.array([w["z"] if w else np.nan for w in look.water])
        run = longest((low[:, 2] < z+.004) & (high[:, 2] > z+.05*(high[:, 2]-low[:, 2])))
        if len(run)*dt < .6: continue
        rise = low[run, 2]
        # Somebody who lets it bob by hand has done this already. Settling after a fall is not bobbing
        calm = run[np.abs(np.gradient(rise, dt)) < .06] if len(run) > 2 else run
        if len(calm) < .8*len(run)-6: continue
        mid = (low+high)/2
        if look.dry(calm[len(calm)//2], *mid[calm[len(calm)//2], :2], low[calm[len(calm)//2], 2]): continue      # pulled up on the shore
        way = np.gradient(mid[:, :2], dt, axis=0)
        some = np.unique(np.linspace(0, len(calm)-1, min(len(calm), 14)).astype(int))
        out.append(dict(name=e["name"], keys=e["keys"], start=float(look.times[calm[0]]), end=float(look.times[calm[-1]])+dt, way=[[round(float(look.times[k]), 3), *(round(float(v), 3) for v in np.nan_to_num(way[k]))] for k in calm[some]]))
    return out


def finer(shot, c, look, points=None):
    """The second of the contact, a few times more exact: a splash that comes too early is seen at once."""
    from studio import bench
    import added
    if points: return closer(c, look, lambda t: (points(t), look.water[0]))
    e = next(e for e in look.elements if e["name"] == c["name"])
    def points(t):
        scene, _ = shot.frame(t)
        some = [bench.spread(o) for k, o in zip(shot.meshes, scene.objects) if k in e["keys"]]
        some = [s for s in some if len(s)]
        return (np.concatenate(some) if some else None), water_of(scene)
    return closer(c, look, points)


def closer(c, look, points):
    import added
    a, b = float(look.times[c["k"]-1]), float(look.times[c["k"]])
    foot = {}
    def gap(t):
        p, water = points(t)
        if p is None or not water: raise ValueError
        lo, hi = p.min(0), p.max(0)
        foot["p"] = p
        from studio.nature import water_surface
        return lo[2]-water_surface(*((lo[:2]+hi[:2])/2), t, water)[0]
    with added.alone(), suppress(Exception):
        down = c["speed"] > 0
        for _ in range(5):
            m = (a+b)/2
            if (gap(m) > 0) == down: a = m
            else: b = m
        c["at"] = (a+b)/2
        # A boat is long, and so is the water that it throws up
        q = foot["p"]; q = q[q[:, 2] < q[:, 2].min()+.15*np.ptp(q[:, 2])+1e-6, :2]
        mid = (q.min(0)+q.max(0))/2; q = q-mid
        c["x"], c["y"] = float(mid[0]), float(mid[1])    # what is tilted comes in with its lowest end
        way = np.linalg.eigh(q.T @ q)[1][:, 1]
        a, b = np.ptp(q @ way)/2, np.ptp(q @ [-way[1], way[0]])/2
        b = max(b, .3*a)
        if a > 1.35*b and a < 9: c["long"], c["narrow"], c["turn"] = float(a), float(b), float(math.atan2(way[1], way[0]))
        if a < 9: c["wide"] = float(min(3., math.sqrt(a*b)))
    return c


def footprint(c, xy):
    """From a round hole to the shape of what fell in."""
    if "long" not in c: return xy
    r = max(c["wide"], 1e-3)
    x, y = xy[..., 0]*c["long"]/r, xy[..., 1]*c["narrow"]/r
    a, b = math.cos(c["turn"]), math.sin(c["turn"])
    return np.stack([a*x-b*y, b*x+a*y], -1)


def of_guests(shot, scene):
    """The same for what came from other films. How an element moves in its own film is looked up once. Then it only counts where it stands here."""
    import guests
    rows = [r for r in guests.rows_of(shot) if not r.get("on")]
    out = {"falls": [], "lies": []}
    if not rows or not wants(shot): return out
    water, end, held = water_of(scene), shot.data["duration"], vars(shot).setdefault("_wet", {})
    for row in rows:
        word = json.dumps(row, sort_keys=True)
        if word not in held:
            if len(held) > 60: held.clear()
            found = held[word] = {"falls": [], "lies": []}
            with suppress(Exception):
                look = guests.Track(row, end, guests.beside(shot), water)
                if splashes(shot): found["falls"] = [{k: v for k, v in finer(shot, c, look, look.points).items() if k != "k"} for c in crossings(shot, look)][:12]
                found["lies"] = lying(look)
        for k in out: out[k] += held[word][k]
    return out


def of_all(shot):
    """Everything that meets the water in a film, guests counted."""
    import added
    with added.plain(): scene, _ = shot.frame(shot.data["duration"]/2)
    known, more = events(shot), of_guests(shot, scene)
    return {k: known[k]+more[k] for k in known}


def events(shot, quick=False):
    """The contacts with water of this scene, worked out once."""
    held = vars(shot).get("_natural")
    name = written(shot)
    if held and (held[0] == name or quick): return held[1]
    if not wants(shot): found = {"falls": [], "lies": []}
    else:
        file = CACHE/(name+".json")
        try: found = json.loads(file.read_text())
        except (OSError, ValueError):
            try:
                look = Look(shot, patience=8., guests=False)
                found = {"falls": [{k: round(v, 5) if isinstance(v, float) else v for k, v in finer(shot, c, look).items() if k != "k"} for c in crossings(shot, look)][:24] if splashes(shot) else [], "lies": lying(look)}
            except Exception: found = {"falls": [], "lies": []}
            with suppress(OSError):
                CACHE.mkdir(parents=True, exist_ok=True)
                olds = sorted(CACHE.glob("*.json"), key=lambda f: f.stat().st_mtime)
                for old in olds[:-300]: old.unlink(missing_ok=True)
                file.write_text(json.dumps(found))
    vars(shot)["_natural"] = name, found
    return found


# ---- what a contact does

def chance(c): return np.random.default_rng(int(abs(c["at"]*1000)*7919+abs(c["x"])*4447+abs(c["y"])*3037) % 2**31)


def fingers(c):
    """Where round the rim the water tears into jets, and how strong each of them is. The same for the wall and for its drops."""
    v, r = min(abs(c["speed"]), 9.), max(.012, min(c["wide"], 1.2))
    rng, n = chance(c), int(np.clip(7+9*math.sqrt(r*v), 7, 26))
    return (np.arange(n)+rng.uniform(-.38, .38, n))*2*np.pi/n+rng.uniform(0, 6), rng.uniform(.35, 1., n)**1.2, rng


def drops(c, tau, wind):
    """Water that is thrown up. It tears into jets round the rim, each of them a row of drops, with fine spray between them. A moment later
    a jet rises from the middle, where the hole closes."""
    v, r = min(abs(c["speed"]), 9.), max(.012, min(c["wide"], 1.2))
    at, strong, rng = fingers(c)
    big, go = min(c.get("long", r), 1.5), np.array(c.get("go") or (0., 0.))
    fast = float(np.hypot(*go))
    n = int(min(3600, 160+4200*big*min(1.7, v/3))) if fast <= 1 else int(min(9000, 400+6500*big*min(1.6, fast/2.4)))
    jets = int(.55*n); mid = int(.10*n)
    k = rng.integers(0, len(at), n)
    along = rng.random(n)**.8                            # the front of a jet is the fastest
    turn, lift, force = at[k]+rng.normal(0, .035+.05*(1-along), n), rng.normal(1.08, .07, n), strong[k]*(.35+.65*along)
    free = np.arange(n) >= jets
    turn[free], lift[free], force[free] = rng.uniform(0, 2*np.pi, free.sum()), rng.normal(1.12, .20, free.sum()), .16+.52*rng.random(free.sum())**1.6
    kick = v*(1.02 if v < 4 else 1.02*(4/v)**.35)*force
    kick = kick*(1+.5*min(1., big))
    ahead = fast/max(v, .1) if fast > .3 else 0.         # what comes in at a slant throws the water forward
    if ahead: kick = kick*np.clip(1+.55*min(ahead, 1.4)*np.cos(turn-math.atan2(go[1], go[0])), .15, 2)
    out, up = kick*np.cos(np.clip(lift, .55, 1.5)), kick*np.sin(np.clip(lift, .55, 1.5))
    start = (.02+.16*r)*(1-along)*.8+rng.uniform(0, .02, n)
    p0 = np.column_stack((np.cos(turn), np.sin(turn)))*(r*(.92+.22*rng.random(n)))[:, None]
    run = np.zeros((n, 2))
    if fast > 1:                                         # a bow that runs in throws it up on both sides, all along its way
        late = rng.random(n)**1.3*min(.75, 2.2/fast); start = start+late
        side = rng.choice((-1., 1.), n); way = math.atan2(go[1], go[0])
        # It leaves the hull in sheets: what starts at the same moment goes nearly the same way, and tears on the way up
        sheet = np.floor(late*26); wave = np.sin(sheet*2.4+side)*.5+np.sin(sheet*5.1+2*side)*.3
        turn = way+side*(1.02+.16*wave+rng.normal(0, .10, n))
        run = np.outer(late*(1-.25*late), go)
        across = np.array([-go[1], go[0]])/fast
        p0 = np.outer(side*rng.uniform(.62, .95, n)*c.get("long", r), across)+np.outer(rng.uniform(-.25, .1, n)*big, go/fast)
        kick = min(fast, 7.)*(1+.18*wave)*(.30+.85*along**.8)*(1-.8*(late/.75)**1.2)*np.exp(rng.normal(0, .16, n))
        rise = np.clip(1.02+.12*wave+rng.normal(0, .12, n), .45, 1.4)
        out, up = kick*np.cos(rise), kick*np.sin(rise)
    m = np.arange(n) >= n-mid if fast <= 1 else np.zeros(n, bool)
    out[m], up[m], p0[m] = v*.05*rng.random(mid)[:m.sum()], v*(.18+.42*rng.random(mid))[:m.sum()], p0[m]*.16
    start[m] = (.12+.60*math.sqrt(r)*(.6+.35*rng.random(mid)))[:m.sum()]
    q = tau-start
    size = np.exp(rng.normal(math.log(.0012+.0052*min(r, .5)), .55, n)).clip(.0006, .010)
    size[free & ~m] *= .62
    if fast > 1: size *= 1.25+.5*min(big, 1.)
    drag = 1.5/(1+size*420)
    slow = (1-np.exp(-drag*np.maximum(q, 0)))/drag       # the air holds the small ones back
    x = p0+np.column_stack((np.cos(turn), np.sin(turn)))*(out*slow)[:, None]+np.asarray(wind)[:2]*(np.maximum(q, 0)-slow)[:, None]
    z = .006+up*slow-.5*G*np.maximum(q, 0)**2/(1+.35*drag*np.maximum(q, 0))
    here = (q > 0) & (z > 0)
    speed = np.column_stack((np.cos(turn)*out, np.sin(turn)*out, up-G*q))
    return np.flatnonzero(here), np.column_stack(((p0+run if fast > 1 else footprint(c, p0))+x-p0+[c["x"], c["y"]], z)), size, speed


def crown(c, tau):
    """The thin wall of water that stands round the hole for a moment. Between the jets it is low, and it is torn before it is high."""
    v, r = min(c["speed"], 9.), max(.02, min(c["wide"], 1.2))
    last = .10+.30*math.sqrt(r)*min(1.3, v/3.2)
    x = tau/last
    if not 0 < x < 1 or v < 1.8 or float(np.hypot(*(c.get("go") or (0, 0)))) > 1.5: return None
    high = min(.055*v*v/(2*G)*2+.18*r, .95*r+.05)*(4*x*(1-x))**.8
    if high < .006: return None
    a = np.linspace(0, 2*np.pi, 241)[:-1]; u = np.linspace(0, 1, 9)
    at, strong, rng = fingers(c)
    off = (a[:, None]-at+np.pi) % (2*np.pi)-np.pi
    jet = (strong*np.exp(-(off/(.055+.05*(1-x)))**2)).max(1)
    f1, f2, f3 = rng.uniform(0, 6, 3)
    low = .42+.16*np.sin(3*a+f1)+.13*np.sin(7*a+f2)+.09*np.sin(19*a+f3)
    rim = np.clip(low*(1-.55*x)+1.15*jet*(.35+.9*x), .04, None)
    foot = r*(1.0+.75*math.sqrt(x))
    lean = high*(.30+.35*x)
    rad = foot*(1+.03*np.sin(5*a+f2))+np.outer(u**1.5, lean*(.7+.9*jet))
    zed = np.outer(u, high*rim)
    thick = (.0035+.010*min(r, .4))*(1-.8*x)*(1.1-u)[:, None]*(.7+.6*jet)
    p = np.concatenate([np.stack([(rad+k*thick)*np.cos(a), (rad+k*thick)*np.sin(a), zed-.01], -1).reshape(-1, 3) for k in (1, -1)])
    n, m = len(u), len(a)
    i, j = np.meshgrid(np.arange(n-1), np.arange(m), indexing="ij"); i, j = i.ravel(), j.ravel(); o = (j+1) % m
    q = np.stack([i*m+j, i*m+o, (i+1)*m+o, (i+1)*m+j], 1); w = q+n*m
    e = np.arange(m); f = (e+1) % m; top = (n-1)*m
    faces = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]], w[:, [0, 2, 1]], w[:, [0, 3, 2]],
                            np.stack([top+e, top+f, top+f+n*m], 1), np.stack([top+e, top+f+n*m, top+e+n*m], 1)])
    p[:, :2] = footprint(c, p[:, :2])
    return p+[c["x"], c["y"], 0], faces


BALL = None


def carried(shot, scene, t, meshes, lies):
    """Hand what lies in the water over to the waves."""
    if not lies: return
    from studio import bench
    placed = dict(zip(meshes, scene.objects))
    z = water_of(scene)["z"]
    for one in lies:
        if not one["start"]-1e-6 <= t <= one["end"]+1e-6: continue
        parts = [placed[k] for k in one["keys"] or [k for k in placed if k.split(".")[0] == one["name"]] if placed.get(k) is not None]
        if not parts or any(getattr(p, "_float_party", None) for p in parts): continue
        reach = [r for p in parts if len(r := bench.spread(p))]
        if not reach: continue
        way = np.array(one["way"])
        speed = tuple(float(np.interp(t, way[:, 0], way[:, k])) for k in (1, 2))
        party, deep = object(), z-min(float(r[:, 2].min()) for r in reach)
        for p in parts:
            for q in (p, *getattr(p, "fittings", ())): q._float_party, q._float_opts = party, (deep, speed if math.hypot(*speed) > .05 else None)


def apply(shot, scene, t, meshes, quick=False):
    """Rings, drops and the wall of water of every contact that is a moment ago. Gives the new things by name."""
    water = water_of(scene)
    if not water or not wants(shot): return {}
    global BALL
    from studio.swarm import Swarm, turns
    from studio.scene import Surface
    from studio.world import geometry, settle
    from ashen_core import triangles
    from ashen_core.scene import Instance
    state, out = scene._nature, {}
    wakes = list(state.get("wakes") or ())
    own = [(w[0], w[1], -w[2]) for w in wakes if w[3] > 0 and w[2] <= 0]
    wind = getattr(scene, "wind", None) or (getattr(scene, "world", None) or {}).get("wind") or (0, 0)
    known, more = events(shot, quick), of_guests(shot, scene)
    known = {k: known[k]+more[k] for k in known}
    carried(shot, scene, t, meshes, known["lies"])
    now = [c for c in known["falls"] if 0 <= t-c["at"] < 5]
    for n, c in enumerate(reversed(now)):                # the latest are seen best
        tau, v = t-c["at"], abs(c["speed"])
        if any(math.hypot(c["x"]-x, c["y"]-y) < .4+c["wide"] and abs(c["at"]-at) < .35 for x, y, at in own): ring = False
        else: ring = len(wakes) < 7
        if ring: wakes.append((c["x"], c["y"], -max(1e-4, c["at"]), float(np.clip((.35+.55*v)*math.sqrt(max(c["wide"], .03)/.15), .12, 3.2))*(1 if c["speed"] > 0 else .5)))
        if tau > 1.9 or v < .9 or c["speed"] < 0: continue
        z = float(_level(c, t, water))
        i, p, size, speed = drops(c, tau, wind)
        tail = "" if not n else f" {n+1}"
        if len(i):
            if BALL is None: BALL = settle(geometry(dict(shape="sphere")))
            s = np.linalg.norm(speed[i], axis=1); d = speed[i]/np.maximum(s, 1e-6)[:, None]
            axis = np.column_stack((-d[:, 1], d[:, 0], np.zeros(len(i))))
            turn = turns(axis+[1e-9, 0, 0], np.arccos(np.clip(d[:, 2], -1, 1)))
            long = 1+np.minimum(2.2, .16*s+1.1*np.clip(1-tau/.45, 0, 1))      # at first it is strands, then drops
            sizes = np.column_stack((size[i]/np.sqrt(long), size[i]/np.sqrt(long), size[i]*long))
            one = Swarm(BALL, p[i]+[0, 0, z], turn, sizes, "#dfeaf0", roughness=.06, reflection=0, shadow=True, ids=i)
            one.known_as, one.moving, one._nature_tag = "splash.drops"+tail, False, "splash"
            out["splash.drops"+tail] = one
        wall = crown(c, tau)
        if wall is not None:
            with suppress(ValueError):
                one = Instance(triangles(*wall), Surface("#e4eff4", .05, transmission=.9), np.array([0., 0., z]), np.eye(3), False)
                one._nature_tag = "splash"
                out["splash.wall"+tail] = one
    if len(wakes) != len(state.get("wakes") or ()):
        state["wakes"] = wakes
    return out


def _level(c, t, water):
    from studio.nature import water_surface
    return water_surface(c["x"], c["y"], t, water)[0]


# ---- what cannot be

def check(shot):
    """Sentences about what a viewer would not believe, each with how to put it right. The most important first."""
    look, out, air = Look(shot), [], []
    shot._crowded = look.things > 300
    script = hasattr(shot, "build")
    say = lambda rank, what, fix, name="": out.append(dict(rank=rank, name=name, what=what, fix=fix))
    has = next((w for w in look.water if w), None)
    by_itself = {one["name"] for one in lying(look)}
    if script:
        for name, some in look.led.items():
            if len(some) < 8 or some[0][3]: continue
            gone = float(np.linalg.norm(np.diff([p for _, p, *_ in some], axis=0)[:, :2], axis=1).sum())
            if gone > .6:
                far = float(np.linalg.norm(some[-1][1][:2]-some[0][1][:2])) or gone
                say(1, f"{name} is pushed along by its position, so the feet slide over the ground.",
                    f"Leave pos where the walk begins, turn heading to where it goes, and let the body walk by itself: do=[\"walk {far:.1f} m\"]. It then sets one foot after the other. Whoever sits in a boat or a car gets on=\"boat\" or stands in its group.", name)
    dt = float(look.times[1]-look.times[0])
    for e in look.elements:
        name, what, word = e["name"], str(e["kind"]), kind_words(e["name"])
        there = np.flatnonzero(e["there"])
        if not len(there): continue
        low, high = e["low"][there], e["high"][there]
        size = float(np.median(np.linalg.norm(high-low, axis=1)))
        alive = any(look.rows[k][1] in LIVING or look.rows[k][1] == "person" for k in e["keys"])
        # A body drawn as one or two skins may be a good one. Many pieces, or a ball and a box, are not
        pieces = len(e["keys"]) > 3 or all(str(look.rows[k][1]) in SHAPES for k in e["keys"])
        if word in BEINGS and pieces and not alive and not e["many"] and not set(words_of(name)) & MADE:
            animal = 'rig="dog"' if word in ("dog", "puppy", "hound", "fox", "wolf", "hund") else 'rig="cat"' if word in ("cat", "kitten", "lion", "tiger", "leopard", "katze") else 'rig="horse"' if word in ("horse", "foal", "pony", "donkey", "zebra", "deer", "stag", "doe", "cow", "pferd", "reh", "hirsch") else 'rig="heron"' if word in ("bird", "swan", "duck", "goose", "gull", "heron", "crow", "vogel", "ente", "schwan") else 'rig="whale"' if word in ("fish", "whale", "dolphin", "shark", "carp", "trout", "salmon", "fisch") else None
            say(0, f"{name} is {'put together from '+str(len(e['keys']))+' shapes' if len(e['keys']) > 1 else 'a plain shape'} and looks like {'shapes' if len(e['keys']) > 1 else 'one'} and not like a living being.",
                f"Use the engine's own body: s.person(name=\"{name.lower()}\", rig={{\"like\": {animal[4:]}, ...}}, do=[...]) with the segments, coat and size of this animal, see `describe rig` and examples/hound.py, examples/creatures.py." if animal
                else f"Use the engine's own person: s.person(name=\"{name.lower()}\", who=dict(age=...), wear=[...], do=[...]) or in JSON {{\"shape\": \"person\"}}, see CHARACTERS.md. Remove the shapes that stood for the body." if word not in ("bee", "butterfly", "dragonfly", "frog", "snake", "lizard", "turtle", "tortoise", "toad") else "Use a rig of its own (s.person(rig=...)) or sculpt it as one skin.", name)
        flat = size > 2 and float(np.median(high[:, 2]-low[:, 2])) < .12*size
        if word in WATERY and flat and what not in ("water", "pool") and not e["many"] and not has:
            say(1, f"{name} is a plate and not water. It has no waves, and nothing that touches it leaves a trace.",
                "Use the engine's water: s.water(\"lake\") or \"calm\", \"river\", \"sea\", \"shore\", with s.world(wind=(2, .6)) for the ripples. In JSON: \"water\": {\"like\": \"lake\"}. Remove the plate, and put a bed about 1.5 m under a pond so that its colour goes deep.", name)
        if e["many"]: continue
        mid, said = (low+high)/2, False
        gaps = np.full(len(low), np.nan)
        if has or look.plate is not None and word not in WATERY:
            if has: gaps = np.array([lo[2]-(look.surface(k, *m[:2]) if look.water[k] and not look.dry(k, *m[:2], lo[2]) else np.nan) for k, lo, m in zip(there, low, mid)])
            else:
                a, b = look.plate
                gaps = np.where(((mid[:, :2] > a[:2]) & (mid[:, :2] < b[:2])).all(1), low[:, 2]-b[2], np.nan)
            tops = high[:, 2]-(has["z"] if has else look.plate[1][2])
            hover = (gaps > max(.006, .02*size)) & (gaps < max(.25, .8*size)) & ~e["floated"][there]
            run = longest(hover)
            floats, carried = set(words_of(name)) & FLOATS, set(words_of(name)) & (CARRIED-LIGHT-{"balloon", "balloons", "lantern", "lanterns"})
            if len(run)*dt > 1 and np.abs(np.gradient(low[run, 2], dt)).mean() < .12 and not carried and size < 12 and not touched(look, e, there[run]):
                say(1, f"{name} hovers {100*float(np.median(gaps[run])):.0f} cm above the water from {look.times[there[run[0]]]:.1f} to {look.times[there[run[-1]]]:.1f} s.",
                    f"Let it lie in the water: put its lowest point a little under the waterline and call s.float({call(name)}, sink={max(.01, .12*float(np.median(high[:, 2]-low[:, 2]))):.2f}), then it rides the waves." if script else "Only Python scenes have s.float, so write this one as scene.py.", name)
                said = True
            lies = (gaps < 0) & (tops > .05*size) & ~e["floated"][there]
            run = longest(lies)
            if has and len(run)*dt > 1.3 and floats and size < 40 and name not in by_itself:
                v = np.linalg.norm(np.gradient(mid[run][:, :2], dt, axis=0), axis=1).mean() if len(run) > 2 else 0
                way = np.gradient(mid[run][:, :2], dt, axis=0).mean(0) if len(run) > 2 else (0, 0)
                say(1, f"{name} lies in the water but does not move with the waves.",
                    (f"Call s.float({call(name)}, sink=..."+(f", velocity=({way[0]:.1f}, {way[1]:.1f})" if v > .1 else "")+") after placing it"+(", so that it rides the waves and leaves a wake." if v > .1 else ", so that it rides the waves.")) if script else "Only Python scenes have s.float, so write this one as scene.py.", name)
        # falling
        speed = np.gradient(low[:, 2], dt) if len(low) > 4 else np.zeros(len(low))
        across = np.linalg.norm(np.gradient(mid[:, :2], dt, axis=0), axis=1) if len(low) > 4 else np.zeros(len(low))
        fall = longest((speed < -.35) & (across < 6*np.abs(speed)) & ~(gaps < .02))          # what sinks in water is held by it
        fall = fall[1:-1]                                # where it is let go and where it lands the speeds are of two kinds
        # A cockpit or a basket comes down together with the camera in it
        along = len(fall) > 2 and float(np.ptp(np.linalg.norm(mid[fall]-np.array(look.eyes)[there[fall]], axis=1))) < .02*max(size, .5)
        if len(fall)*dt >= .3 and not along and not alive and not set(words_of(name)) & CARRIED:
            deep, some = float(low[fall[0], 2]-low[fall[-1], 2]), speed[fall]
            if deep > max(.5, 1.2*float(np.median(high[:, 2]-low[:, 2]))) and size < 30:
                n = max(1, len(some)//4); faster = float(some[:n].mean()-some[-n:].mean())/max(dt, (len(some)-n)*dt)
                light = set(words_of(name)) & LIGHT
                if not light and faster < 2.5:
                    say(2, f"{name} comes down {deep:.1f} m "+("and gets slower on the way" if faster < -1 else "at one speed, like a lift")+". What falls gets faster by 9.8 metres a second in every second.",
                        f"Use z = z0 - 0.5*9.81*(t-t0)**2 from the second it is let go, so {deep:.1f} m take {math.sqrt(2*deep/G):.2f} s. On hard ground it bounces or tips and settles, in water it dives and comes up again.", name)
                if light and abs(float(some.mean())) > 2.6:
                    say(2, f"{name} comes down with {abs(float(some.mean())):.1f} metres a second. The air holds something so light.", "About 0.5 to 1.2 metres a second is right, with some swaying and turning, and it drifts with the wind.", name)
        # What has feet or a foundation stands on something
        if word in STANDS and not said and not alive and size < 60:
            still = longest(np.abs(speed) < .05)
            if len(still)*dt > 1:
                k = there[still[len(still)//2]]
                g = look.ground(*(e["low"][k][:2]+e["high"][k][:2])/2, e["low"][k][2])
                up = None if g is None else float(e["low"][k][2]-g)
                if up is not None and up > max(.05, .02*size) and not propped(look, e, k):
                    air.append((name, up, g))
                    said = True
        # in the air
        if not said and not alive and size < 15 and not set(words_of(name)) & (CARRIED if has is None else CARRIED | FLOATS):
            resting = longest(np.abs(speed) < .05)
            wet = len(resting) and (gaps[resting] < .02).mean() > .5             # it stands in the water, whose bed may be far below
            if len(resting)*dt > 1 and not wet and not touched(look, e, there[resting]):
                under = beneath(look, e, there[resting])
                if under and under[1] > max(.08 if under[0] == "the ground" else .012, .03*size):
                    say(3, f"{name} hangs in the air, {100*under[1]:.0f} cm above {under[0]}, from {look.times[there[resting[0]]]:.1f} s on.", "Put it down on what is under it, hang it on something that one sees, or let it fall.", name)
    if air:
        say(1, ", ".join(f"{n} stands {100*up:.0f} cm above the ground" for n, up, _ in air)+", with nothing under it.",
            f"The position of a box or a cylinder is the middle of its underside, not of its body. What stands on the ground has z={air[0][2]:.2f}, whatever its height. Look at every box and cylinder of the scene, because others are probably written the same way. Only a sphere and a ring have their position in the middle.", air[0][0])
    if not has and look.mirror is not None and script and "water" in shot.calls:
        say(1, "The water is a flat mirror without waves.", "Give it a name: s.water(\"lake\") or \"calm\", \"river\", \"sea\", \"shore\", and s.world(wind=(2, .6)) for the ripples. A mirror is only right for a studio floor or a wet street.", "water")
    out.sort(key=lambda f: f["rank"])
    return out


def call(name): return json.dumps(name.lower())


def longest(some):
    """The longest run of moments in which something holds."""
    best, run = [], []
    for k, v in enumerate(some):
        run = run+[k] if v else []
        if len(run) > len(best): best = run
    return np.array(best, int)


def touched(look, e, ks):
    """Whether it touches something else in the middle of this time."""
    k = ks[len(ks)//2]
    lo, hi = e["low"][k], e["high"][k]
    more = max(.012, .02*float(np.linalg.norm(hi-lo)))
    g = look.ground(*(lo[:2]+hi[:2])/2, lo[2])
    if g is not None and lo[2] < g+.05+more: return True
    for o in look.elements:
        if o is e or not o["there"][k] or o["many"] or o["land"]: continue
        if (o["low"][k] <= hi+more).all() and (o["high"][k] >= lo-more).all(): return True
    return False


def propped(look, e, k):
    """Whether something carries it from below."""
    lo, hi = e["low"][k], e["high"][k]
    for o in look.elements:
        if o is e or not o["there"][k] or o["land"]: continue
        a, b = o["low"][k], o["high"][k]
        both = np.minimum(b[:2], hi[:2])-np.maximum(a[:2], lo[:2])
        if (both > 0).all() and both.prod() > .12*(hi[:2]-lo[:2]).prod() and a[2] < lo[2]-.03 and b[2] > lo[2]-.08: return True
    return False


def beneath(look, e, ks):
    """What lies under it, and how far down that is."""
    k = ks[len(ks)//2]
    lo, hi, best = e["low"][k], e["high"][k], None
    g = look.ground(*(lo[:2]+hi[:2])/2, lo[2])
    if g is not None: best = "the ground", float(lo[2]-g)
    for o in look.elements:
        if o is e or not o["there"][k] or o["many"] or o["land"]: continue
        a, b = o["low"][k], o["high"][k]
        if (a[:2] <= hi[:2]).all() and (b[:2] >= lo[:2]).all() and b[2] <= lo[2]+.02:
            gap = float(lo[2]-b[2])
            if best is None or gap < best[1]: best = o["name"], gap
    return best
