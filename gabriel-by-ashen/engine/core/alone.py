"""The elements of a scene, each in a box of its own: a person, a train, the sign on the wall. One of them, or a few, can be drawn alone on
black, with the same light and through the same camera as in the film. Whoever refines a face then waits for the face and for nothing else.

A scene is a list of things with names. Those that belong together are one element: all parts of "car 2.door" and "car 2.wheels" are Car 2,
and "sign board", "sign frame" and "sign letters" are the Sign. Elements are asked for by the first part of their names."""
from copy import copy
import re

import numpy as np

from studio import bench, closer, hand as hands
from studio.direct import Script
from studio.quality import OPTIONS
from studio.render import optics, plain

import added  # noqa: F401, elements from other films and what nature does

PEOPLE = ("person", "measured", "crowd", "figure", "people")
ALIVE = ("hound", "herd", "creature", "creatures", "horse", "bird", "birds", "flock", "fish", "cat", "dog", "deer")
# Words that say where or what like something is, and not what it is
LOOSE = set("a an the left right near nearest far farther middle centre center front back rear side upper lower top bottom inner outer first second third last next other another one two three big small large little tall short long old new dark light bright "
            "red green blue yellow orange white black grey gray brown pink golden gold silver wet dry main single double loose broken der die das ein eine".split())
OFTEN = (.5, .15, .85, .32, .68)                      # when somebody looks what is there, as shares of the film


def matching(name, only):
    """Whether a thing or what it is a part of is asked for: boy.cap and boy_cap are parts of boy."""
    while True:
        if name in only: return True
        cut = max(name.rfind("."), name.rfind("_"))
        if cut < 0: return False
        name = name[:cut]


def words_of(name): return [w for w in re.split(r"[\s_\-.]+", name) if w]


def sorted_out(rows):
    """rows are (key, what it is called, kind). Gives [title, kind, keys] for every element."""
    heads = {}
    for key, name, kind in rows:
        head = name.split(".")[0]
        heads.setdefault(head, []).append((key, name, kind))
    out, groups = [], {}
    for head, some in heads.items():
        if re.fullmatch(r"item\d+", head):               # nobody gave it a name
            kind = some[0][2] or "shape"
            groups.setdefault(("", kind), []).append((head, some))
            continue
        said = words_of(head)
        numbered = len(said) > 1 and said[-1].isdigit() and len({n for _, n, _ in some}) > 1
        word = next((w.lower() for w in said if w.lower() not in LOOSE and not w.isdigit()), head.lower())
        if numbered: groups.setdefault((head, None), []).append((head, some))
        elif word != said[0].lower() and len(said) > 1: groups.setdefault((" ".join(said).lower(), None), []).append((head, some))
        else: groups.setdefault((word, None), []).append((head, some))
    for (word, kind), heads_ in groups.items():
        kinds = [k for _, some in heads_ for _, _, k in some if k]
        what = next((k for k in kinds if k in PEOPLE), None) or next((k for k in kinds if k in ALIVE), None) or (kinds[0] if kinds else "shape")
        if not word: title = what if len(heads_) == 1 or what.endswith("s") else what+("es" if what.endswith(("x", "ch", "sh")) else "s")
        elif len(heads_) == 1: title = " ".join(w for w in words_of(heads_[0][0]) if w.lower() not in ("the", "a", "an")) or heads_[0][0]
        else:
            said = [[w for w in words_of(h) if not w.isdigit() and w.lower() not in ("the", "a", "an")] for h, _ in heads_]
            same = 0
            while all(len(s) > same for s in said) and len({s[same].lower() for s in said}) == 1: same += 1
            title = " ".join(said[0][:same]) or word
        out.append([title[:1].upper()+title[1:], what, [h for h, _ in heads_]])
    return out


def titles_of(seen, shot):
    """What every drawn thing is called and what kind it is, by the name it is drawn under."""
    names, kinds = {}, {}
    if isinstance(shot, Script):
        for name, one in seen.told.items():
            kind = one["call"]
            kind = hands.part_of(kind) or kind
            if kind == "add": kind = one["given"].get("shape") if isinstance(one["given"].get("shape"), str) else "shape"
            for key in one["keys"]:
                kinds[key] = kind
                if key.startswith("item") and not re.fullmatch(r"item\d+", name): names[key] = name.removeprefix("objects.")
                elif re.fullmatch(r"item\d+", name) and kind in PEOPLE+ALIVE+("water", "terrain"): names[key] = f"{kind} {name[4:]}" if kind in PEOPLE else kind
    else:
        for key, one in shot.written.get("objects", {}).items(): kinds[key] = one.get("shape", "group") if isinstance(one, dict) else None
    return names, kinds


def elements(ready, ask):
    """Every element of the scene: what it is called, what kind it is, whether it moves, and when and where one sees it best."""
    shot, _, _ = ready.open(ask)
    end = shot.data["duration"]
    rows, order, before, alive, best, room = {}, [], {}, set(), {}, {}
    for share in OFTEN:
        now = dict(ask, at=end*share)
        ready.find(now)                                  # that is where the second comes from
        seen = bench.sheet(ready, now)
        shot = ready.shot
        names, kinds = titles_of(seen, shot)
        for key, one in zip(seen.meshes, seen.scene.objects):
            if one is None: continue
            if key not in rows:
                rows[key] = names.get(key, key), kinds.get(key) or kinds.get(key.split(".")[0]) or kind_of(one)
                order.append(key)
            place = one.records[:, :12] if hasattr(one, "records") else np.append(np.ravel(one.transform), np.ravel(one.position))
            shape = getattr(one.mesh, "positions", None) if getattr(one.mesh, "bones", None) is None else getattr(one.mesh, "bones", None)
            was = before.get(key)
            if was is not None:
                for a, b in zip(was, (place, shape)):
                    if a is None or b is None or a is b: continue
                    a, b = np.asarray(a, float), np.asarray(b, float)
                    if a.shape != b.shape or np.abs(a-b).max(initial=0) > 1e-4: alive.add(key)
            before[key] = np.array(place, copy=True), shape
            reach = bench.spread(one)
            if len(reach): room.setdefault(key, {})[end*share] = reach.min(0), reach.max(0)
            box = bench.boxed(reach, seen)
            if box: best.setdefault(key, []).append((end*share, box))
    import guests
    out, come = [], {r["id"]: r for r in guests.rows_of(shot)}
    for title, kind, heads in sorted_out([(k, *rows[k]) for k in order if k.split(".")[0] not in come])+[[r["title"], r["kind"], [n]] for n, r in come.items() if any(k.split(".")[0] == n for k in order)]:
        asked = frozenset(heads)
        keys = [k for k in order if matching(rows[k][0], asked)]
        when = {}
        for k in keys:
            for t, b in best.get(k, ()):
                w = when.get(t)
                when[t] = b if w is None else [min(w[0], b[0]), min(w[1], b[1]), max(w[2], b[2]), max(w[3], b[3])]
        # The moment at which most of it is in the picture. What reaches over the edges is not better for being larger
        def worth(item):
            t, b = item
            edges = sum((b[0] <= 0, b[1] <= 0, b[2] >= 1, b[3] >= 1))
            return (min(.45, (b[2]-b[0])*(b[3]-b[1]))-.12*edges, -abs(t-end/2))
        at, box = max(when.items(), key=worth) if when else (end/2, None)
        # Where in the world it is, and how large, so that one can walk around it
        way = []
        for t in sorted(end*s for s in OFTEN):
            some = [room[k][t] for k in keys if t in room.get(k, ())]
            if not some: continue
            lo, hi = np.min([a for a, _ in some], 0), np.max([b for _, b in some], 0)
            way.append([round(t, 3), *np.round((lo+hi)/2, 4).tolist(), round(float(np.linalg.norm(hi-lo))/2, 4)])
        reach = [min(b[0] for b in when.values()), min(b[1] for b in when.values()), max(b[2] for b in when.values()), max(b[3] for b in when.values())] if when else None
        named = [k if rows[k][0] == k else None for k in keys]
        only = heads if all(named) else keys           # things that go by a number are asked for by it
        guest = come.get(heads[0]) if len(heads) == 1 else None
        moving = kind in PEOPLE+ALIVE or any(k in alive for k in keys)
        thin = all(rows[k][1] in ("swarm", "smoke", "fog", "haze", "cloud", "fire") for k in keys) and len(keys) == 1
        out.append(dict(name=title, **({"guest": guest["id"]} if guest else {}), kind="people" if kind in PEOPLE+ALIVE+("people",) else "moves" if moving else "still", what=str(kind), only=only, count=len(keys), at=round(float(at), 3), box=box, reach=reach, way=way, thin=thin))
    rank = {"people": 0, "moves": 1, "still": 2}
    size = lambda e: (e["box"][2]-e["box"][0])*(e["box"][3]-e["box"][1]) if e["box"] else -1
    out.sort(key=lambda e: (rank[e["kind"]], e["box"] is None, e.pop("thin"), size(e) > .8, -size(e)))
    taken = {}
    for e in out:                                        # two of the same name are told apart
        n = taken[e["name"]] = taken.get(e["name"], 0)+1
        if n > 1: e["name"] += f" {n}"
    return dict(elements=out, seconds=end)


def kind_of(one):
    if hasattr(one, "who") or getattr(one.mesh, "bones", None) is not None: return "person"
    return "shape"


class Alone(closer.Closer):
    """A part of the scene on black. What is not asked for is not drawn at all, so it neither hides anything nor takes time."""
    only, last = frozenset(), None

    def _create_renderer(self):
        import gabriel_layers as layers
        size, name = self.size, self.made["name"]
        self.hooked = layers.hooks_of(self.shot)
        self.renderer = self.made["renderer_type"](*size, 1024 if name == "draft" else 3072 if max(size) > 2600 else 2048, source=layers.shader(layers.hooks_of(self.shot)), **self.made["settings"])
        self.report["shader"] = self.renderer.shader_sha256

    def ask_for(self, only):
        if only != self.only: self.only, self.next_pose, self.frozen, self.near, self.last = only, None, None, {}, None

    def mine(self, scene):
        import gabriel_layers as layers
        names = list(self.shot.meshes)
        return [matching(layers.called(o, names[i] if i < len(names) else None), self.only) for i, o in enumerate(scene.objects)]

    def seen(self, scene, camera):
        mine = self.mine(scene)
        scene, camera = super().seen(scene, camera)
        if len(mine) != len(scene.objects): mine = self.mine(scene)
        scene = copy(scene)
        scene.mine = mine
        return scene, camera

    def pose_at(self, time):
        import gabriel_layers as layers
        scene, camera = super().pose_at(time)
        mine = getattr(scene, "mine", None) or self.mine(scene)
        some = copy(scene)
        some.titles = ()
        if any(mine):                                  # when nothing of it is there yet, all is drawn and nothing of it is shown
            some.objects = [layers.marked(o) for o, m in zip(scene.objects, mine) if m]
            token = getattr(scene, "_static_token", None)
            if token is not None:
                if self.last is None or self.last[0] is not token: self.last = token, object()
                some._static_token = self.last[1]
        return some, camera

    def titles(self, t): return ()


def hooks_of(shot):
    import gabriel_layers as layers
    return layers.hooks_of(shot)


def _as_in_the_film(self):
    """A picture of one moment is drawn with the same shader as the film: the same rays to lamps, the same wind on the water."""
    import gabriel_layers as layers
    self.hooked = layers.hooks_of(self.shot)
    size, name = self.size, self.made["name"]
    self.renderer = self.made["renderer_type"](*size, 1024 if name == "draft" else 3072 if max(size) > 2600 else 2048, source=layers.plain(layers.hooks_of(self.shot)), **self.made["settings"])
    self.report["shader"] = self.renderer.shader_sha256


closer.Closer._create_renderer = _as_in_the_film


def on_black(pixels):
    """The finished picture times how much of each dot is covered by what was asked for. Eight bits, ready to be looked at."""
    low = pixels & 63
    cover = ((low[..., 0] & 7) << 5) | ((low[..., 1] & 7) << 2) | (low[..., 2] & 3)
    out = ((pixels >> 8).astype(np.uint16)*cover[..., None]+127)//255
    return out.astype(np.uint8)


def lifted(picture):
    """For the small pictures of the elements: what stands in the dark is made bright enough to know it."""
    seen = picture.max(-1)
    lit = seen[seen > 6]
    if lit.size < 40: return picture
    top = float(np.percentile(lit, 96))
    if top > 150: return picture
    gain = min(7., 165/max(top, 8.))
    x = picture.astype("f4")/255
    return (255*np.clip(1-np.exp(-1.6*gain*x*(1+.4*x)), 0, 1)/(1-np.exp(-2.2))).clip(0, 255).astype(np.uint8)


class Table(closer.Ready):
    """The bench, which can also show some things by themselves."""
    only, small, guests = frozenset(), False, None

    def open(self, ask):
        """The scene, with the guests that somebody has in the hand just now."""
        out, rows = super().open(ask), ask.get("guests")
        self.shot._quick = bool(ask.get("quick"))
        if vars(self.shot).get("_guests") != rows:
            if rows is None: vars(self.shot).pop("_guests", None)
            else: self.shot._guests = rows
            self.sheet = None
            # While somebody pushes a guest around, the pattern on it may stay where it was for a moment. A new shader takes seconds
            now, quick = hooks_of(self.shot), bool(ask.get("quick"))
            kind = lambda hooks: re.sub(r"[-0-9.]+(e[-+]?\d+)?f?", "", str(hooks))
            for key in [k for k, d in self.draws.items() if d.hooked != now and not (quick and kind(d.hooked) == kind(now)) and not (k[2] in (True, "alone quick", "alone small") and kind(d.hooked) == kind(now))]: self.draws.pop(key).__exit__(None, None, None)
            for draw in self.draws.values(): draw.next_pose, draw.frozen, draw.near = None, None, {}
        return out

    def guests_of(self, ask):
        import guests
        with self.home: self.open(ask)
        return guests.rows_of(self.shot)

    def drawing(self, size, quick=False):
        quick = quick is True or quick in ("alone quick", "alone small")
        if not self.only: return super().drawing(size, quick)
        # The small pictures of the boxes have a renderer of their own, so that the large one stays ready
        key = *size, "alone small" if self.small else "alone quick" if quick else "alone"
        if key not in self.draws:
            for old in [k for k in self.draws if k[2] == key[2]]: self.draws.pop(old).__exit__(None, None, None)
            shot = self.shot
            look = {k: v for k, v in self.look.items() if k in OPTIONS and k not in ("codec", "scale")}
            if quick:
                plain(look)
                look.update(subframes=1, shutter=0)
                look.pop("aperture", None), look.pop("focus", None)
            else:
                look.pop("aperture", None), look.pop("focus", None)
                look["subframes"], look["shutter"] = 12, 0
            plan, settings = optics(shot, look, "closer", "full", *size, 1, self.fps)
            high = 3*size[1] if self.small else min(self.high, max(720, size[1])) if quick else self.high           # for the run of pictures. The one that stands still is as fine as in the film
            plan["internal"] = [round(high*size[0]/size[1]), high]
            draw = Alone(shot, plan, dict(settings, sdr_bits=10), size, action="closer", reusable=False)
            draw.__enter__()
            for other in self.draws.values(): draw.paths, draw.lenses = other.paths, other.lenses
            self.draws[key] = draw
        draw = self.draws[key]
        draw.ask_for(self.only)
        return draw

    def alone(self, ask):
        """A picture of these things and of nothing else."""
        self.only, self.small, high = frozenset(ask["only"]), bool(ask.get("small")), self.high
        try:
            if self.small and self.key: ask, self.high = dict(ask, quick=True), 3*ask["size"][1]      # round things get no more sides than one sees at this size
            out = on_black(self(ask))
            return lifted(out) if ask.get("bright") else out
        finally:
            self.only, self.small = frozenset(), False
            if high: self.high = high

    def picked(self, ask):
        """What is under a spot when only these things are there."""
        whole = bench.sheet(self, ask)
        self.sheet = self.only_these(whole, ask)
        try: return bench.pick(self, ask)
        finally: self.sheet = whole

    def only_these(self, whole, ask):
        only = frozenset(ask.get("only") or ())
        kept = [k for k in whole.meshes if matching(k, only)]
        if not kept: return whole
        some = copy(whole)
        some.scene = copy(whole.scene)
        some.scene.objects = [o for k, o in zip(whole.meshes, whole.scene.objects) if matching(k, only)]
        some.meshes = {k: whole.meshes[k] for k in kept} if isinstance(whole.meshes, dict) else kept
        return some
