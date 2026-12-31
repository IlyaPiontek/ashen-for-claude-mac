"""What somebody puts on the set by hand: a camera, lamps, weather, wind, haze and smoke. The same words for every kind of scene.

  camera   keys [second, [eye x, y, z], [target x, y, z], vertical angle of the lens in degrees, lean in degrees]. With one key the
           camera stands still. Between several it goes round what it looks at in an arc, sets off gently and arrives gently
  lamps    {id, position, color, power: how bright a metre away, radius, aim: a place or none, spread, show}
  weather  {kind: own, none, rain, snow or storm, amount, speed}. `own` is what the scene has by itself
  wind     [x, y] in metres a second · fog: how much a metre of air hides · air: beams of light · hour. None is what the scene has
  sky      {sun: [where around, how high] in degrees, clouds, haze}: this sun and its sky instead of the light that the scene has.
           Under the horizon it is night and the moon shines. {dark: true} leaves only the lamps
  move     a word for how the camera moves, for the app
  smoke    {id, kind: smoke, steam, dust, campfire, fire or chimney, position, radius, height, density}
  guests   elements that come from other films, see guests.py. Studio scenes only

  .json     all of it in the scene's own fields. The keys of the camera stay as views called gabriel-1-at-0 and so on. What camera and
            light were before is kept in the state folder, and a view called gabriel-own-… says where
  .py       a few lines at the end of the file
  film.cpp  set.json in the folder of the film, which the path tracer gets with every command (engine/trace/engine/set.h)"""
import hashlib
import inspect
import json
import math
import os
from pathlib import Path
import re

BEGIN, END = "# ---- Put here by hand in Gabriel by Ashen", "# ---- until here"
SMOKES = ("smoke", "steam", "dust", "campfire", "fire", "chimney")
FALLS = {"rain": -9.8, "storm": -10.8, "snow": -1.42}
# What stays of the light of a scene when it gets another sky
KEPT = ("fog", "wind", "air", "layers", "water", "panels", "area_position", "area_radius", "reflection_z")
# Snow that falls and does not lie: on a flat mirror of water it would lie as on a floor
FLAKES = {"size": .0045, "streak": .06, "flutter": .13, "color": "#eef5ff"}
DROP = {"rain": .0011, "storm": .0012}


def empty(): return dict(camera=[], lamps=[], weather=dict(kind="own", amount=1, speed=1), wind=None, fog=None, air=None, hour=None, sky=None, move=None, smoke=[], guests=[])


def path_at(keys, t, up=2):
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


def checked(given):
    """The same set with every number inside what the engines can do. Whatever makes no sense is refused."""
    out = {**empty(), **{k: v for k, v in (given or {}).items() if v is not None}}
    unknown = out.keys()-empty().keys()
    if unknown: raise ValueError("The set has no "+", ".join(sorted(unknown)))

    def number(v, lo, hi):
        v = float(v)
        if not math.isfinite(v): raise ValueError("A number is missing")
        return round(min(hi, max(lo, v)), 5)

    def place(v, n=3):
        if len(v) != n: raise ValueError("A place needs three numbers")
        return [number(x, -1e5, 1e5) for x in v]
    keys = sorted(([number(t, 0, 3600), place(eye), place(target), number(fov, 3, 140), number(roll, -360, 360)] for t, eye, target, fov, roll in out["camera"]), key=lambda k: k[0])
    if any(math.dist(k[1], k[2]) < 1e-5 for k in keys): raise ValueError("The camera needs something to look at")
    out["camera"] = [k for n, k in enumerate(keys) if n+1 == len(keys) or keys[n+1][0]-k[0] > 1e-3]
    lamps = []
    for l in out["lamps"]:
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", l.get("color", "#ffffff")): raise ValueError("A colour is written like #ffcc88")
        aim = place(l["aim"]) if l.get("aim") else None
        if aim and math.dist(aim, l["position"]) < 1e-5: aim = None
        lamps.append(dict(id=named(l["id"]), position=place(l["position"]), color=l.get("color", "#ffffff").lower(), power=number(l.get("power", 1), 0, 1000), radius=number(l.get("radius", .05), .001, 10),
                          aim=aim, spread=number(l.get("spread", 60), 1, 175), show=bool(l.get("show", False))))
    out["lamps"] = lamps
    w = out["weather"]
    if w.get("kind", "own") not in ("own", "none", *FALLS): raise ValueError("The weather is own, none, rain, snow or storm")
    out["weather"] = dict(kind=w.get("kind", "own"), amount=number(w.get("amount", 1), 0, 3), speed=number(w.get("speed", 1), .02, 4))
    if out["wind"] is not None: out["wind"] = [number(x, -60, 60) for x in out["wind"]][:2]
    for k, hi in (("fog", 2), ("air", 50), ("hour", 24)):
        if out[k] is not None: out[k] = number(out[k], 0, hi)
    if out["sky"] is not None:
        sky = out["sky"]
        if sky.get("dark"): out["sky"] = dict(dark=True)
        else: out["sky"] = dict(sun=[number(sky["sun"][0], -720, 720), number(sky["sun"][1], -90, 90)], clouds=number(sky.get("clouds", 0), 0, 1), haze=number(sky.get("haze", .26), 0, 1))
    if out["move"] is not None: named(out["move"])
    smoke = []
    for s in out["smoke"]:
        if s.get("kind", "smoke") not in SMOKES: raise ValueError("Smoke is one of "+", ".join(SMOKES))
        smoke.append(dict(id=named(s["id"]), kind=s.get("kind", "smoke"), position=place(s["position"]), radius=number(s.get("radius", .3), .002, 50), height=number(s.get("height", 3), .01, 200), density=number(s.get("density", 1), 0, 20)))
    out["smoke"] = smoke
    if out["guests"]:
        import guests
        out["guests"] = guests.checked(out["guests"])
    return out


def named(v):
    if not re.fullmatch(r"[a-z][a-z0-9_-]{0,47}", str(v)): raise ValueError(f"{v!r} cannot be a name here")
    return v


# ---- reading

def read(path):
    """What was put on this set by hand. For a scene in JSON also what it has by itself, as far as it can be moved by hand."""
    path = Path(path)
    try:
        if path.is_dir(): return checked(json.loads((path/"set.json").read_text()))
        text = path.read_text()
        if path.suffix == ".json":
            data = json.loads(text)
            return checked({**in_fields(data), "guests": guests_in(data, path)})
        found = re.search(re.escape(BEGIN)+r".*?\nGABRIEL_SET = json\.loads\(r'''(.*?)'''\)\n", text, re.S)
        return checked(json.loads(found[1])) if found else empty()
    except (OSError, ValueError, KeyError, TypeError): return empty()


GUESTS = re.compile(r"gabriel-guests-([0-9a-f]{20})")


def guests_in(data, near):
    """The guests of a scene in JSON. It has no field for them, so one of its views says in its name where their list lies."""
    name = next((m[1] for k in data.get("views", {}) if (m := GUESTS.fullmatch(k))), None)
    if not name: return []
    import guests
    return json.loads(guests.found(name+".json", near).read_text())


def with_guests(data, rows):
    """The same scene in JSON with these guests."""
    views = {k: v for k, v in data.get("views", {}).items() if not GUESTS.fullmatch(k)}
    data = dict(data)
    if rows:
        import guests
        text, camera = json.dumps(rows, sort_keys=True), data["camera"]
        if "eye" not in camera or "target" not in camera: raise ValueError("A scene whose camera flies cannot take elements in yet")
        if len(views) > 23: raise ValueError("This scene has too many views to take elements in")
        name = hashlib.sha256(text.encode()).hexdigest()[:20]
        guests.STATE.mkdir(parents=True, exist_ok=True)
        (guests.STATE/(name+".json")).write_text(text)
        views["gabriel-guests-"+name] = {k: camera[k] for k in ("eye", "target", "fov", "roll") if k in camera}
    put(data, "views", views)
    return data


def light_of(data):
    light = data.get("light", {})
    return dict(like=light) if isinstance(light, str) else dict(light)


def in_fields(data):
    out, tracks, light = empty(), data.get("tracks", {}), light_of(data)
    for name, v in data.get("views", {}).items():
        if found := re.fullmatch(r"gabriel-\d+-at-(\d+)", name): out["camera"].append([int(found[1])/1000, v["eye"], v["target"], v.get("fov", 45), v.get("roll", 0)])
    for name, v in data.get("lamps", {}).items():
        if v.keys() & {"on", "to"} or any(k.startswith(f"lamps.{name}.") for k in tracks) or not re.fullmatch(r"#[0-9a-fA-F]{6}", v.get("color", "#ffd2a0")): continue
        out["lamps"].append(dict(id=name, position=v["position"], color=v.get("color", "#ffd2a0"), power=v.get("power", 1), radius=v.get("radius", .03), aim=v.get("aim"), spread=v.get("spread", 60), show=v.get("show", False)))
    for name, v in data.get("volumes", {}).items():
        kind = v.get("like", v.get("kind"))
        if kind not in SMOKES or v.keys() & {"on", "size", "slab"} or not v.get("position", v.get("pos")): continue
        usual = USUAL[kind]
        out["smoke"].append(dict(id=name, kind=kind, position=v.get("position", v.get("pos")), radius=v.get("radius", usual[0]), height=v.get("height", usual[1]), density=v.get("density", 1)))
    w = data.get("weather")
    w = dict(like=w) if isinstance(w, str) else dict(w or {})
    kind = w.get("like", w.get("kind", "snow" if all(w.get(k) == v for k, v in FLAKES.items()) else None))
    if kind in FALLS: out["weather"] = dict(kind=kind, amount=w.get("amount", 1), speed=w["velocity"][2]/FALLS[kind] if "velocity" in w else 1)
    world = data.get("world")
    wind = light.get("wind", world.get("wind") if isinstance(world, dict) else None)
    if isinstance(wind, list) and all(isinstance(x, (int, float)) for x in wind): out["wind"] = wind
    out.update(fog=light.get("fog"), air=light.get("air"), hour=light.get("time"))
    if not light.keys()-{*KEPT, "sun", "clouds", "haze", "power"} and light.get("power", MOON) == MOON and isinstance(light.get("sun"), list) and isinstance(light.get("clouds", 0), (int, float)):
        out["sky"] = dict(sun=light["sun"], clouds=light.get("clouds", 0), haze=light.get("haze", .26))
    if light == {**{k: v for k, v in light.items() if k in KEPT}, **DARK}: out["sky"] = dict(dark=True)
    return out


MOON = .1                                            # so strong that one sees people by it
DARK = dict(direction=[.3, -.4, .87], power=.02, color=[.6, .75, 1], ambient=.05, horizon=[.02, .024, .034], zenith=[.006, .008, .014], stars=0)
USUAL = {"smoke": (.62, 8.8), "steam": (.028, .38), "dust": (.48, 8.2), "campfire": (.26, 2.2), "fire": (.48, 3.5), "chimney": (.16, 6.8)}


# ---- writing

def write(source, given, to):
    """The scene with this set, as a new file, or into a folder that is a copy of the film already."""
    source, to, new = Path(source), Path(to), checked(given)
    if (given or {}).get("guests") is None: new["guests"] = read(source)["guests"]      # whoever says nothing of them does not mean that they should go
    if source.is_dir():
        if new == empty(): (to/"set.json").unlink(missing_ok=True)
        else: (to/"set.json").write_text(json.dumps(dict(new), indent=1)+"\n")
    elif source.suffix == ".json":
        data = json.loads(source.read_text())
        to.write_text(json.dumps(with_guests(in_json(data, new), new["guests"]) if new["guests"] != guests_in(data, source) else in_json(data, new), indent=2)+"\n")
    else: to.write_text(in_python(source.read_text(), new))
    if new["guests"]:
        import guests
        guests.along(new["guests"], to)


STATE = Path(os.environ.get("GABRIEL_STATE") or Path.home()/"Library/Application Support/Gabriel by Ashen")/"own"


def own_of(data):
    """Camera, light and weather as they were in the scene before anybody put something on its set."""
    for name in data.get("views", {}):
        if found := re.fullmatch(r"gabriel-own-([0-9a-f]{16})", name):
            try: return json.loads((STATE/(found[1]+".json")).read_text())
            except (OSError, ValueError): return None
    return None


def remembered(data):
    """The same scene, which now knows where its own camera and light are kept."""
    if any(n.startswith("gabriel-own-") for n in data.get("views", {})): return data
    own = {k: data[k] for k in ("camera", "cuts", "light", "weather") if k in data}
    own["tracks"] = {k: v for k, v in data.get("tracks", {}).items() if k.split(".")[0] in ("camera", "light", "weather") or k == "world.rain"}
    text, camera = json.dumps(own, sort_keys=True), data["camera"]
    if "eye" not in camera or "target" not in camera or len(data.get("views", {})) > 20: return data
    name = hashlib.sha256(text.encode()).hexdigest()[:16]
    STATE.mkdir(parents=True, exist_ok=True)
    (STATE/(name+".json")).write_text(text)
    return {**data, "views": {**data.get("views", {}), "gabriel-own-"+name: {k: camera[k] for k in ("eye", "target", "fov", "roll") if k in camera}}}


def shining(sky):
    """The light of a sky, in the words of the studio."""
    return DARK if sky.get("dark") else {**sky, "power": MOON} if sky["sun"][1] < -5 else sky


def rounded(v): return [round(float(x), 5) for x in v]


def in_json(data, new):
    old = checked(in_fields(data))
    if new["camera"] != old["camera"] or new["sky"] != old["sky"]: data = remembered(data)
    own = own_of(data)
    data, tracks = dict(data), dict(data.get("tracks", {}))
    if new["camera"] != old["camera"]:
        if new["camera"]: data, tracks = filmed(data, tracks, new["camera"])
        elif own:                                    # the scene's own camera again
            data = {k: v for k, v in data.items() if k not in ("camera", "cuts")} | {k: own[k] for k in ("camera", "cuts") if k in own}
            data["views"] = {k: v for k, v in data.get("views", {}).items() if not re.match(r"gabriel-\d", k)}
            tracks = {k: v for k, v in tracks.items() if not k.startswith("camera.")} | {k: v for k, v in own["tracks"].items() if k.startswith("camera.")}
    if new["lamps"] != old["lamps"]:
        lamps, had = dict(data.get("lamps", {})), {l["id"]: l for l in old["lamps"]}
        for name in had.keys()-{l["id"] for l in new["lamps"]}: lamps.pop(name)
        for l in new["lamps"]:
            if had.get(l["id"]) == l: continue
            row = {k: v for k, v in lamps.get(l["id"], {}).items() if k not in ("aim", "spread")}
            row.update(position=l["position"], color=l["color"], power=l["power"], radius=l["radius"], show=l["show"])
            if l["aim"]: row.update(aim=l["aim"], spread=l["spread"])
            lamps[l["id"]] = row
        put(data, "lamps", lamps)
    if new["smoke"] != old["smoke"]:
        clouds, had = dict(data.get("volumes", {})), {s["id"]: s for s in old["smoke"]}
        for name in had.keys()-{s["id"] for s in new["smoke"]}: clouds.pop(name)
        for s in new["smoke"]:
            if had.get(s["id"]) == s: continue
            row = {k: v for k, v in clouds.get(s["id"], {}).items() if k not in ("kind", "pos")} if had.get(s["id"], {}).get("kind") == s["kind"] else {}
            clouds[s["id"]] = {**row, "like": s["kind"], "position": s["position"], "radius": s["radius"], "height": s["height"], "density": s["density"]}
        put(data, "volumes", clouds)
    w = new["weather"]
    if w != old["weather"]:
        if w["kind"] == "none":
            data.pop("weather", None)
            world = data.get("world")
            if world is not None: data["world"] = {**(dict(like=world) if isinstance(world, str) else world), "rain": 0}
            for k in [k for k in tracks if k == "world.rain" or k.startswith("weather.")]: tracks.pop(k)
        elif w["kind"] == "own":
            put(data, "weather", (own or {}).get("weather"))
        else:
            row = data.get("weather")
            row = {k: v for k, v in row.items() if k not in ("kind", "velocity")} if isinstance(row, dict) and row.get("like") == w["kind"] else {}
            flat = w["kind"] == "snow" and "water" not in data and light_of(data).get("reflection_z") is not None
            data["weather"] = {**FLAKES, "fall": 1, "amount": w["amount"], "velocity": [0, 0, FALLS["snow"]]} if flat else {**row, "like": w["kind"], "amount": w["amount"]}
            if w["kind"] in DROP and w["amount"] > 1: data["weather"]["size"] = round(DROP[w["kind"]]*w["amount"], 5)
            if w["speed"] != 1: data["weather"]["velocity"] = [0, 0, round(FALLS[w["kind"]]*w["speed"], 4)]
    light = light_of(data)
    if new["sky"] != old["sky"]:
        light = {k: v for k, v in light.items() if k in KEPT}
        for k in [k for k in tracks if k.startswith("light.") and k[6:].split(".")[0] not in KEPT]: tracks.pop(k)
        if new["sky"]: light.update(shining(new["sky"]))
        elif own:
            light = {**{k: v for k, v in light_of(own).items() if k not in KEPT}, **light}
            tracks.update({k: v for k, v in own["tracks"].items() if k.startswith("light.") and k[6:].split(".")[0] not in KEPT})
        data["light"] = light
    for name, field in (("wind", "wind"), ("fog", "fog"), ("air", "air"), ("hour", "time")):
        if new[name] == old[name]: continue
        tracks.pop("light."+field, None)
        if new[name] is None: light.pop(field, None)
        else: light[field] = new[name]
        data["light"] = light
    put(data, "tracks", tracks)
    return data


def put(data, name, value):
    if value: data[name] = value
    else: data.pop(name, None)


def filmed(data, tracks, keys):
    data = {k: v for k, v in data.items() if k != "cuts"}
    camera = {k: v for k, v in data["camera"].items() if k not in ("fly", "on")}
    tracks = {k: v for k, v in tracks.items() if k not in ("camera.eye", "camera.target", "camera.fov", "camera.roll")}
    views = {k: v for k, v in data.get("views", {}).items() if not re.match(r"gabriel-\d", k)}
    eye, target, fov, roll = path_at(keys, 0)
    camera.update(eye=rounded(eye), target=rounded(target), fov=round(fov, 3), roll=round(roll, 3))
    if len(keys) > 1:
        t0, t1 = keys[0][0], keys[-1][0]
        n = max(2, min(126, math.ceil((t1-t0)*20)))
        rows = [(t, path_at(keys, t)) for t in (t0+(t1-t0)*k/n for k in range(n+1))]
        for name, c in (("eye", 0), ("target", 1), ("fov", 2), ("roll", 3)):
            track = [[round(t, 4), rounded(row[c]) if c < 2 else round(row[c], 4)] for t, row in rows]
            if any(v != track[0][1] for _, v in track): tracks["camera."+name] = track
    views.update({f"gabriel-{n+1}-at-{round(k[0]*1000)}": dict(eye=k[1], target=k[2], fov=k[3], roll=k[4]) for n, k in enumerate(keys[:24-len(views)])})
    data["camera"] = camera
    put(data, "views", views)
    return data, tracks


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


def in_python(text, new):
    text = re.sub(r"\n*"+re.escape(BEGIN)+r".*?"+re.escape(END)+r"\n?", "\n", text, flags=re.S)
    if new == empty(): return text
    return text.rstrip()+f"""


{BEGIN}: camera, lamps, weather, wind and smoke
import json
GABRIEL_SET = json.loads(r'''{json.dumps(new)}''')
GABRIEL_SET.update(kept={KEPT!r}, shining={shining(new["sky"]) if new["sky"] else None!r}, flakes={FLAKES!r}, drop={DROP!r})
{"CUTS = ()" if new["camera"] else ""}

{inspect.getsource(path_at).replace("def path_at", "def gabriel_path_at")}

{inspect.getsource(gabriel_set)}

build = gabriel_set(build, GABRIEL_SET)
{END}
"""


# ---- for the path tracer

def linear(color): return [round(((c/12.92) if c <= .04045 else ((c+.055)/1.055)**2.4), 4) for c in (int(color[k:k+2], 16)/255 for k in (1, 3, 5))]


def lines(given):
    """The set as the path tracer reads it."""
    s, out = checked(given), []
    row = lambda *v: out.append(" ".join(x if isinstance(x, str) else f"{x:.6g}" for x in v))
    for t, eye, target, fov, roll in s["camera"]: row("camera", t, *eye, *target, fov, roll)
    for l in s["lamps"]: row("panel" if l["aim"] else "lamp", *l["position"], *linear(l["color"]), l["power"], l["radius"], int(l["show"]), *(l["aim"] or []))
    w = s["weather"]
    if w["kind"] in ("rain", "storm"): row("rain", w["amount"]*(1.6 if w["kind"] == "storm" else 1))
    if w["kind"] == "snow": row("snow", w["amount"])
    if w["speed"] != 1: row("speed", w["speed"])
    if s["fog"]: row("haze", s["fog"])
    if s["wind"]: row("wind", *s["wind"])
    for c in s["smoke"]:
        color, much, up, at = {"steam": ((.93, .95, 1), .5, .38, .38), "dust": ((.58, .47, .35), .6, .5, 2)}.get(c["kind"], ((.40, .41, .43), 1, 1.75, 8.8))
        row("smoke", *c["position"], *color, c["radius"], c["height"], c["density"]*much, up*math.sqrt(c["height"]/at))
    return "\n".join(out)+"\n"


def words(path, cache):
    """What the path tracer is told about the set of a film."""
    s = read(path)
    if s == empty(): return []
    text = lines(s)
    file = Path(cache)/"sets"/(hashlib.sha256(text.encode()).hexdigest()[:20]+".set")
    if not file.is_file():
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text)
    return ["--set", str(file)]


def triangles(shot, scene):
    """How many triangles a studio scene has at one moment, every copy counted. A shot counts itself before its people are dressed."""
    try:
        from studio.sculpt import triangle_count
        return max(int(getattr(shot, "triangles", 0) or 0), int(sum(triangle_count(o.mesh)*getattr(o, "count", 1) for o in scene.objects))) or None
    except (ImportError, AttributeError, TypeError): return None
