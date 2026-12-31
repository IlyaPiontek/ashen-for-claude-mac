"""What Gabriel adds to every frame of a studio scene after Ashen has set it up: elements that came from other films (guests.py), and
what nature does by itself (natural.py). Ashen's own files stay as they are. Its two kinds of shots get this in front of their frame()."""
from contextlib import contextmanager

from studio import surfaces
from studio.direct import Script, Stage
from studio.scene import Shot

import smooth  # noqa: E402, F401, round meshes look round
import animals  # noqa: E402, animals that go along a way, look, sniff and lick

animals.ready(Stage)

off = 0                                              # above zero nature adds nothing
by_itself = 0                                        # above zero a frame is only what the scene itself says, without guests too


@contextmanager
def plain():
    """The scene with its guests, before nature adds anything."""
    global off
    off += 1
    try: yield
    finally: off -= 1


@contextmanager
def alone():
    """Only the scene."""
    global by_itself
    by_itself += 1
    try: yield
    finally: by_itself -= 1


def joined(shot, scene, more):
    """Put things among those of a scene, behind the ones that have a name there and before what a town or a meadow brought along."""
    if not more: return
    own = shot.meshes
    n = len(own)
    scene.objects = [*scene.objects[:n], *more.values(), *scene.objects[n:]]
    for name, one in more.items(): one.owner = name
    if hasattr(own, "lines"):                        # the bench asks from which line of a script a thing came
        for name, one in more.items():
            dict.__setitem__(own, name, one.mesh)
            own.lines.setdefault(name, dict(file="", line=0))
    else: shot.meshes = {**own, **{k: o.mesh for k, o in more.items()}}


def framed(own, script):
    def frame(self, time, *args, **how):
        deep = vars(self).get("_deep", 0)
        if not script and not deep and (kept := vars(self).get("_meshes")) is not None: self.meshes = kept; self._meshes = None
        self._deep = deep+1
        try: out = own(self, time, *args, **how)
        finally: self._deep = deep
        frozen = args[0] if args and not script else how.get("frozen")
        raw = args[0] if args and script else how.get("raw")
        if deep or by_itself or how.get("still") or raw or how.get("check") or frozen is not None or getattr(out[0], "still", False): return out
        import guests, natural
        scene, camera = out
        if not script: self._meshes = self.meshes
        joined(self, scene, guests.joined(self, scene, time))
        if not off: joined(self, scene, natural.apply(self, scene, time, self.meshes, vars(self).get("_quick", False)))
        return scene, camera
    frame.gabriel = own
    return frame


class Known(dict):
    """What a scene in JSON says of its things. Of what was added it says nothing."""
    more = {}

    def __missing__(self, key):
        kind = getattr(self.more.get(key), "studio_primitive", None)
        return {"shape": kind[0], "tube": kind[1] or .035} if kind else {"shape": "added"}


def refined(own):
    def start(self, *args, **how):
        own(self, *args, **how)
        if self.objects: self.objects = Known(self.objects)
    start.gabriel = own
    return start


def cut(own):
    def apply(self, scene, names):
        if self.objects:
            names = list(names)
            self.objects.more = {k: o for k, o in zip(names, scene.objects) if k not in self.objects}
        return own(self, scene, names)
    apply.gabriel = own
    return apply


def named(own):
    """s.float also takes the name of a single thing, or of things whose names begin with it."""
    from functools import wraps
    @wraps(own)
    def start(self, obj, *args, **how):
        if isinstance(obj, str):
            from studio.joins import members
            if not members(self.scene, obj) and (some := [o for k, o in zip(self.meshes, self.scene.objects) if k == obj or k.startswith(obj+".")]): obj = some
        return own(self, obj, *args, **how)
    start.gabriel = own
    return start


def seated(own):
    """do=["sitting", ...]: whoever begins like that sits from the first frame on. With "sit" one sees somebody sit down."""
    from functools import wraps
    @wraps(own)
    def person(self, *args, **how):
        do = how.get("do")
        first = (do[0].get("like") if isinstance(do[0], dict) else do[0]) if isinstance(do, (list, tuple)) and len(do) else do if isinstance(do, str) else None
        if first not in ("sitting", "seated"): return own(self, *args, **how)
        rest = [] if isinstance(do, str) else list(do[1:])
        how["do"], now = [dict(do[0] if isinstance(do, (list, tuple)) and isinstance(do[0], dict) else {}, like="sit", seconds=.02), *rest], self.t
        self.t = max(now, .06)
        try: return own(self, *args, **how)
        finally: self.t = now
    if hasattr(own, "__signature__"): person.__signature__ = own.__signature__
    person.gabriel = own
    return person


if not hasattr(Stage.person, "gabriel"): Stage.person = seated(Stage.person)
if not hasattr(Stage.float, "gabriel"): Stage.float = named(Stage.float)
if not hasattr(surfaces.Refinement.__init__, "gabriel"):
    surfaces.Refinement.__init__, surfaces.Refinement.apply = refined(surfaces.Refinement.__init__), cut(surfaces.Refinement.apply)
for kind, script in ((Script, True), (Shot, False)):
    if not hasattr(kind.frame, "gabriel"): kind.frame = framed(kind.frame, script)
