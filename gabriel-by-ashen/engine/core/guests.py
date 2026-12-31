"""Elements that come from other films: the dog of one film in the meadow of another.

A film keeps a short list of its guests, together with what else was put on its set by hand (stage.py). For each of them the scene of the
film it comes from lies in the folder Elements under a name made of its content, so a guest stays as it was when somebody changes that film.

  {id, title, film, scene: "HASH.py" or "HASH.json", only: [names of its parts], kind: people, moves or still,
   position: where its foot stands here, heading: degrees round the upright line, scale, ref: where its foot stood there,
   start: which second of its own film goes with second 0 here, end: on, hold, again or back,
   on: the thing of this film that carries it, or none, since: the second at which it was put there}

Its film goes on by itself, unseen, at its own second. Of everything in it only the guest is taken, turned and set in its place here. It then
stands among the things of this film, so it gets this light, this wind on the water, these shadows and this lens. A lamp that sits in it comes
along, and so do the shaders that paint it."""
from contextlib import suppress
from copy import copy
import json
import math
import os
from pathlib import Path
import re
import shutil

import numpy as np

STATE = Path(os.environ.get("GABRIEL_STATE") or Path.home()/"Library/Application Support/Gabriel by Ashen")/"elements"
HOOKS = ("MOVE", "MATERIAL", "SURFACE")
FREE = range(62, 19, -1)                               # numbers for the shaders of guests, those that films use least
ENDS = ("on", "hold", "again", "back")


def number(v, lo, hi):
    v = float(v)
    if not math.isfinite(v): raise ValueError("A number is missing")
    return round(min(hi, max(lo, v)), 5)


def checked(rows):
    """The list with every number inside what is possible. What makes no sense is refused."""
    out, taken = [], set()
    for r in rows or ():
        name = str(r["id"])
        if not re.fullmatch(r"[a-z][a-z0-9 _-]{0,47}", name) or name in taken: raise ValueError(f"{name!r} cannot be the name of an element here")
        taken.add(name)
        if not re.fullmatch(r"[0-9a-f]{20}\.(py|json)", str(r["scene"])): raise ValueError("That element has no scene")
        only = [str(k)[:200] for k in r["only"]][:200]
        if not only: raise ValueError("That element has no parts")
        end = r.get("end", "on")
        if end not in ENDS: raise ValueError("At its end an element goes "+", ".join(ENDS))
        out.append(dict(id=name, title=str(r.get("title") or name)[:80], film=str(r.get("film") or "")[:120], scene=str(r["scene"]), only=only, kind=str(r.get("kind", "still"))[:12],
                        position=[number(x, -1e5, 1e5) for x in r["position"]][:3], heading=number(r.get("heading", 0), -3600, 3600), scale=number(r.get("scale", 1), .001, 1000),
                        ref=[number(x, -1e5, 1e5) for x in r.get("ref", (0, 0, 0))][:3], start=number(r.get("start", 0), -3600, 3600), end=end,
                        **(dict(on=str(r["on"])[:200], since=number(r.get("since", 0), 0, 3600)) if r.get("on") else {})))
    return out


# ---- where their scenes lie

def places(near=None):
    """The folders with scenes of guests: beside the scenes of this film, and the one for all films."""
    out = []
    if near:
        p = Path(near).resolve()
        out += [q/"Elements" for q in (p.parent, p.parent.parent)]
    if work := os.environ.get("GABRIEL_WORK"): out.append(Path(work)/"Elements")
    return [*out, STATE]


def found(name, near=None):
    for p in places(near):
        if (p/name).is_file(): return p/name
    raise ValueError("The scene that an element comes from is missing: "+name)


def taken_in(scene):
    """Keep the scene of another film as it is now. Gives its name."""
    import hashlib
    scene = Path(scene)
    text = scene.read_bytes()
    name = hashlib.sha256(text).hexdigest()[:20]+scene.suffix
    STATE.mkdir(parents=True, exist_ok=True)
    if not (STATE/name).is_file():
        (STATE/(name+".new")).write_bytes(text)
        os.replace(STATE/(name+".new"), STATE/name)
    return name


def along(rows, scene):
    """A film in a folder of its own has the scenes of its guests with it, so that it can go to another Mac or into a repository."""
    scene = Path(scene)
    if scene.parent.name != "Scenes": return
    for name in {r["scene"] for r in rows}:
        to = scene.parent.parent/"Elements"/name
        if to.is_file(): continue
        with suppress(OSError, ValueError):
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(found(name, scene), to)


# ---- one film behind the scenes

class Film:
    """The film that guests come from, opened once for all of them."""
    kept = {}

    def __init__(self, name, near=None):
        from studio.direct import Script
        from studio.scene import Shot
        file = found(name, near)
        # The person took this element out of one of their own films, so its Python may run as that of this film does
        self.shot, self.last = Script(str(file), text=file.read_bytes()) if file.suffix == ".py" else Shot(json.loads(file.read_text()), city_pixels=1080), {}
        self.script = hasattr(self.shot, "build")
        self.end = self.shot.data["duration"]

    @classmethod
    def of(cls, name, near=None):
        if name not in cls.kept:
            for old in [*cls.kept][:-7]: cls.kept.pop(old)
            cls.kept[name] = cls(name, near)
        return cls.kept[name]

    def at(self, t):
        """Everything in it at a second, by name."""
        t = round(max(0., float(t)), 6)
        if t not in self.last:
            import added
            import gabriel_layers as layers
            if t > self.shot.data["duration"]: self.shot.data["duration"] = t+1
            with added.alone():
                try: scene, _ = self.shot.frame(t)
                except Exception:
                    if t <= self.end: raise
                    scene, _ = self.shot.frame(self.end*(1-1e-6))
            names = list(self.shot.meshes)
            some = [(names[i] if i < len(names) else layers.called(o, None), layers.called(o, names[i] if i < len(names) else None), o) for i, o in enumerate(scene.objects) if o is not None]
            if len(self.last) > 5: self.last.pop(next(iter(self.last)))
            self.last[t] = scene, some
        return self.last[t]

    def part(self, only, t):
        """These things at a second, with the lamps of the scene."""
        import alone
        scene, some = self.at(t)
        only = frozenset(only)
        return scene, [(key, o) for key, name, o in some if key and (alone.matching(key, only) or name and alone.matching(name, only)) and getattr(o, "_nature_tag", None) != "water"]


def second(row, t, end):
    """Which second of its own film an element shows."""
    q, how = row["start"]+t, row["end"]
    if how == "on" or q < 0: return max(0., q)
    if how == "hold": return min(q, end*(1-1e-6))
    if how == "again": return q % end
    q %= 2*end
    return min(q, 2*end-q, end*(1-1e-6))


def frame_of(row):
    from studio.joins import Frame
    a, k = math.radians(row["heading"]), row["scale"]
    R = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1.]])*k
    return Frame(R, np.asarray(row["position"], float)-R @ np.asarray(row["ref"], float))


def moved(one, frame):
    """The same thing somewhere else. The one in the other film stays as it is."""
    part = copy(one)
    if hasattr(one, "records"):
        part.records = one.records.copy()
        if hasattr(one, "whole"): part.whole = frame.point(one.whole)
        if hasattr(one, "balls"): part.balls = np.column_stack((frame.point(one.balls[:, :3]), one.balls[:, 3]*np.cbrt(abs(np.linalg.det(frame.R[0])))))
        return frame.put(part)
    whole = getattr(one, "whole", None)
    part = frame.put(part)
    if whole is not None and "known" in vars(part): part.whole = frame.point(whole)
    return part


def tags_of(one):
    """The numbers by which shaders know a thing."""
    if hasattr(one, "records"): return {int(n) for n in np.unique(one.records[:, 23]) if n}
    return {int(n) for n in [getattr(one.material, "tag", 0) or 0] if n}


def renumbered(part, new):
    """Other numbers for the shaders. What no shader of its own paints has none."""
    if hasattr(part, "records"):                         # these rows are its own already
        old = part.records[:, 23].copy()
        part.records[:, 23] = 0
        for a, b in new.items(): part.records[old == a, 23] = b
    elif old := getattr(part.material, "tag", 0):
        part.material = copy(part.material)
        object.__setattr__(part.material, "tag", type(old)(new.get(int(old), 0)))


def reach(objects):
    from studio import bench
    some = [p for _, o in objects if len(p := bench.spread(o))]
    if not some: return None
    p = np.concatenate(some)
    return p.min(0), p.max(0)


def foot(name, only, t, near=None):
    """Where an element stands in its own film: the middle of its lowest side."""
    box = reach(Film.of(name, near).part(only, t)[1])
    if box is None: return None
    lo, hi = box
    return [float((lo[0]+hi[0])/2), float((lo[1]+hi[1])/2), float(lo[2])], [float(x) for x in hi-lo]


class Track:
    """How far an element reaches at many moments of the film that it is in now, for whoever wants to know when it meets the water."""

    def __init__(self, row, end, near, water):
        self.row, self.film, self.frame = row, Film.of(row["scene"], near), frame_of(row)
        self.times = np.linspace(0, end*(1-1e-6), max(8, min(90, int(end*10)+1)))
        self.ground = lambda *a: None
        self.dry = lambda *a: False
        self.water = [water]*len(self.times)
        key = json.dumps([row["only"], row["start"], row["end"], len(self.times), end])
        kept = vars(self.film).setdefault("tracks", {})
        if key not in kept: kept[key] = [self.own(t) for t in self.times]
        n = len(self.times)
        e = dict(name=row["id"], keys=None, kind=row["kind"], many=False, swims=row["kind"] == "people", low=np.full((n, 3), np.nan), high=np.full((n, 3), np.nan), there=np.zeros(n, bool), floated=np.zeros(n, bool))
        for k, p in enumerate(kept[key]):
            if p is None: continue
            p = self.frame.point(p)
            e["low"][k], e["high"][k], e["there"][k] = p.min(0), p.max(0), True
        # What the water of its own film carries is carried by this one too
        self.elements = [e]

    def own(self, t):
        from studio import bench
        some = [p for _, o in self.film.part(self.row["only"], second(self.row, t, self.film.end))[1] if len(p := bench.spread(o))]
        if not some: return None
        p = np.concatenate(some)
        return p if len(p) < 200 else p[np.unique(np.concatenate([p.argmin(0), p.argmax(0), np.linspace(0, len(p)-1, 150).astype(int)]))]

    def points(self, t):
        p = self.own(t)
        return None if p is None else self.frame.point(p)

    def surface(self, k, x, y):
        from studio.nature import water_surface
        return float(water_surface(x, y, float(self.times[k]), self.water[k])[0])


# ---- in the film

def rows_of(shot):
    """The guests of a shot. The bench may have others in its hand."""
    held = vars(shot).get("_guests")
    if held is not None: return held
    if hasattr(shot, "build"): return (getattr(shot.build, "__globals__", {}).get("GABRIEL_SET") or {}).get("guests") or []
    import stage
    return stage.guests_in(shot.data, None)


def beside(shot): return getattr(shot, "file", None)


def carrier(shot, scene, name, since):
    """How what carries an element has moved since it was put there, and what floats with it."""
    from studio.joins import Frame
    import added, alone
    def of(scene): return next(((k, o) for k, o in zip(shot.meshes, scene.objects) if o is not None and not hasattr(o, "records") and alone.matching(k, frozenset([name]))), None)
    now = of(scene)
    if now is None: return None, None
    held = vars(shot).setdefault("_carried", {})
    if (name, since) not in held:
        with added.alone(): then = shot.frame(min(since, shot.data["duration"]*(1-1e-6)))[0]
        first = of(then)
        held[name, since] = first and (np.array(first[1].transform, float), np.array(first[1].position, float))
    if held[name, since] is None: return None, None
    (R0, T0), one = held[name, since], now[1]
    R = np.asarray(one.transform, float) @ np.linalg.inv(R0)
    return Frame(R, np.asarray(one.position, float)-R @ T0), getattr(one, "_float_party", None)


def joined(shot, scene, t):
    """The guests of a frame, by the names they have here."""
    rows, out = rows_of(shot), {}
    if not rows: return out
    tags, held = numbers(shot), vars(shot).setdefault("_stands", {})
    for row in rows:
        try: film = Film.of(row["scene"], beside(shot))
        except Exception as e:
            print(f"{row['title']} is left out: {type(e).__name__}: {e}", file=__import__("sys").stderr)
            continue
        rides, party = carrier(shot, scene, row["on"], row["since"]) if row.get("on") else (None, None)
        still, word = row["kind"] == "still" and rides is None, json.dumps(row, sort_keys=True)
        if still and word in held: parts, lamps = held[word]
        else:
            if vars(shot).get("piece_detail"): film.shot.piece_detail = shot.piece_detail
            there, some = film.part(row["only"], second(row, t, film.end))
            frame, parts = frame_of(row) if rides is None else rides.then(frame_of(row)), []
            box = reach(some)
            lamps, new = [], {}
            for n, lamp in enumerate(getattr(there, "lamps", None) or ()):
                at = (np.asarray(lamp[0][:3], float)+np.asarray(lamp[1][:3], float))/2
                if box is None or (at < box[0]-.02*(box[1]-box[0])-.02).any() or (at > box[1]+.02*(box[1]-box[0])+.02).any(): continue
                new[n] = len(lamps)
                lit = np.array(frame.lights(lamp)[0], float)
                lit[2, :3] *= row["scale"]**2
                lamps.append(tuple(map(tuple, lit)))
            shapes = {} if film.script else film.shot.data["objects"]
            for key, one in some:
                part = moved(one, frame)
                part._float_party, part._float_opts = party, None
                if (item := shapes.get(key)) and item.get("shape") in ("ring", "cylinder", "sphere", "box"): part.studio_primitive = item["shape"], item.get("tube", .035)
                renumbered(part, {b: a for (scene, b), a in tags.items() if scene == row["scene"]})
                bulb = vars(part).pop("bulb", None)
                if bulb in new: part.bulb = new[bulb]
                parts.append((key, part))
            if still:
                if len(held) > 40: held.clear()
                held[word] = parts, lamps
        if lamps:
            first = len(getattr(scene, "lamps", None) or ())
            scene.lamps = [*(getattr(scene, "lamps", None) or ()), *lamps]
            parts = [(k, p if not hasattr(p, "bulb") else shifted(p, first)) for k, p in parts]
        head = row["only"][0] if len(row["only"]) == 1 else None
        for key, part in parts:
            tail = key[len(head):].lstrip("._") if head and key.startswith(head) else key
            name = row["id"]+("."+tail if tail else "")
            while name in out: name += "_"
            out[name] = part
    if out: scene._static_token = None
    return out


def stands(shot, t):
    """Where the guests that go along with something are at a second, by their names."""
    import added
    out, some = {}, [r for r in rows_of(shot) if r.get("on")]
    if some:
        with added.alone(): scene, _ = shot.frame(t)
        for row in some:
            rides, _ = carrier(shot, scene, row["on"], row["since"])
            if rides is not None: out[row["id"]] = [float(x) for x in rides.point(np.array([row["position"]], float))[0]]
    return out


def shifted(part, first):
    part = copy(part)
    part.bulb += first
    return part


# ---- the shaders that paint them

def spoken(hooks):
    """The numbers that a shader asks for."""
    return {int(float(n)) for k in HOOKS for n in re.findall(r"tag\s*[=!<>]=?\s*([0-9]+(?:\.[0-9]*)?)", hooks.get(k) or "")}


def own_hooks(film): return {k: film.shot.build.__globals__.get(k) or "" for k in ("COMMON", *HOOKS)} if film.script else {}


def numbers(shot):
    """Which number every painted part of a guest has here, so that no shader of this film takes it for something of its own."""
    rows = rows_of(shot)
    word = json.dumps([[r["scene"], r["only"]] for r in rows])
    if (held := vars(shot).get("_numbers")) and held[0] == word: return held[1]
    host = shot.build.__globals__ if hasattr(shot, "build") else {}
    free = iter([n for n in FREE if n not in spoken({k: host.get(k) for k in HOOKS})])
    out = {}
    for row in rows:
        with suppress(Exception):
            film = Film.of(row["scene"], beside(shot))
            if not any(own_hooks(film).get(k) for k in HOOKS): continue
            for share in (.1, .5, .9):
                for _, one in film.part(row["only"], second(row, share*film.end, film.end))[1]:
                    for tag in tags_of(one):
                        if (row["scene"], tag) not in out and (n := next(free, None)): out[row["scene"], tag] = n
    vars(shot)["_numbers"] = word, out
    return out


def outside(text):
    """A shader without what stands in braces and in remarks: only what it declares for everybody."""
    text, out, deep = re.sub(r"//[^\n]*|/\*.*?\*/", "", text, flags=re.S), [], 0
    for c in text:
        deep += c == "{"
        if not deep: out.append(c)
        if c == "}":
            deep -= 1
            out.append(";")
    return "".join(out)


def private(text, names, mark): return re.sub(r"\b("+"|".join(map(re.escape, names))+r")\b", lambda m: mark+m[1], text) if names else text


def painted(shot, hooks):
    """The shaders of this film with those of its guests behind them. Each of those sees only its guest, where it stood in its own film."""
    rows = rows_of(shot)
    if not rows: return hooks
    tags, out = numbers(shot), {k: hooks.get(k) or "" for k in hooks}
    f = lambda x: f"{float(x):.7g}" + ("" if any(c in f"{float(x):.7g}" for c in ".en") else ".") + "f"
    done = set()
    for n, row in enumerate(rows):
        mine = {b: a for (scene, b), a in tags.items() if scene == row["scene"]}
        with suppress(Exception):
            film = Film.of(row["scene"], beside(shot))
            own, mark = own_hooks(film), "g"+row["scene"][:6]+"_"
            if not mine or not any(own.get(k) for k in HOOKS): continue
            here = {n for share in (.1, .5, .9) for _, o in film.part(row["only"], second(row, share*film.end, film.end))[1] for n in tags_of(o)}
            mine = {b: a for b, a in mine.items() if b in here}
            twice = [r["id"] for r in rows[:n] if r["scene"] == row["scene"] and set(r["only"]) & set(row["only"])]
            if not mine or twice: continue               # the same guest twice is painted as the first one is
            common = own.get("COMMON") or ""
            names = sorted({m for m in re.findall(r"(?:^|[;}\n])\s*(?:inline\s+|static\s+|constant\s+|constexpr\s+)*[A-Za-z_]\w*(?:\s*[&*])?\s+([A-Za-z_]\w*)\s*(?:\(|=|\[)", outside(common))}
                           | set(re.findall(r"#define\s+(\w+)", common)) | set(re.findall(r"struct\s+(\w+)", common)))
            if common and row["scene"] not in done: out["COMMON"] = out.get("COMMON", "")+"\n"+private(common, names, mark)
            done.add(row["scene"])
            a, k = math.radians(row["heading"]), row["scale"]
            turn = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1.]])
            m = lambda R: "float3x3("+",".join("float3("+",".join(f(R[i][j]) for i in range(3))+")" for j in range(3))+")"
            at, ref, end, how = row["position"], row["ref"], film.end, row["end"]
            when = f"(t+{f(row['start'])})"
            when = {"on": f"max(0.f,{when})", "hold": f"clamp({when},0.f,{f(end)})", "again": f"fmod(max(0.f,{when}),{f(end)})", "back": f"({f(end)}-abs(fmod(max(0.f,{when}),{f(2*end)})-{f(end)}))"}[how]
            which = "||".join(f"tag=={f(v)}" for v in mine.values())
            told = "".join(f"tag=={f(v)}?{f(b)}:" for b, v in mine.items())+"0.f"
            spot = lambda p: f"gBack*({p}-float3({','.join(map(f, at))}))*{f(1/k)}+float3({','.join(map(f, ref))})"
            for hook in HOOKS:
                body = own.get(hook)
                if not body: continue
                body = private(body, names, mark)
                start = f"\nif ({which}) {{ const float gTag={told}, gTime={when}; const float3x3 gTurn={m(turn)}, gBack={m(turn.T)};\n"
                if hook == "MOVE":
                    block = start+f"float3 gAt={spot('at')}, gN=gBack*normal;\n{{ float tag=gTag, t=gTime; float3 at=gAt, normal=gN;\n{{\n{body}\n}}\ngAt=at; gN=normal; }}\nat=gTurn*(gAt-float3({','.join(map(f, ref))}))*{f(k)}+float3({','.join(map(f, at))}); normal=gTurn*gN; }}\n"
                elif hook == "MATERIAL":
                    block = start+f"const float3 gP={spot('p')}, gV=gBack*v; n=gBack*n;\n{{ const float tag=gTag, t=gTime; const float3 p=gP, v=gV;\n{{\n{body}\n}} }}\nn=gTurn*n; }}\n"
                else:
                    block = start+f"const float3 gP={spot('p')}, gV=gBack*v, gN=gBack*n, gL=gBack*light;\n{{ const float tag=gTag, t=gTime; const float3 p=gP, v=gV, n=gN, light=gL; (void)light;\n{{\n{body}\n}} }} }}\n"
                out[hook] = (out.get(hook) or "")+block
    return out
