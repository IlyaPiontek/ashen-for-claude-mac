"""Layers and the GPU limit for Ashen's renderer, from outside: Ashen's own files stay as they were released.

One look at a scene gives two pictures of every frame:
  whole   everything, and in its spare bits how much of each pixel the things in front cover
  back    the same moment without the things in front. It uses the poses of the first, so only the chip draws twice

Ashen hands the frames of a film to helper processes when that is quicker. They find this module by the name of the class below.

The GPU limit is the one that Gabriel's path tracer keeps, in the same book, so that both together stay under it. It may change while
a film is being drawn: GABRIEL_GPU_FILE holds the percentage, else GAB_GPU does."""
from collections import OrderedDict
from copy import copy
from functools import cache
import fcntl
import mmap
import os
import stat
import struct
import time

import numpy as np

import studio.render as render
from studio.direct import HOOKS, Script

PLAIN, MARK = 63., 64.                                # the tag of what is in front. When a shot gives it one of its own, this is added


class Pace:
    """Lets the chip rest between frames. The same rules as engine/trace/engine/pace.h."""
    BREAK, CREDIT = .3, .15

    def __init__(self):
        self.looked, self.most = -9., 1.
        self.book = self.lock = None
        try:
            f = os.open(f"/tmp/gabriel-gpu-{os.getuid()}", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
            s = os.fstat(f)
            if s.st_uid == os.getuid() and stat.S_ISREG(s.st_mode):
                if s.st_size < 16: os.ftruncate(f, 16)
                self.book, self.lock = mmap.mmap(f, 16), f
            else: os.close(f)
        except OSError: pass

    def limit(self):
        now = time.monotonic()
        if now-self.looked > .5:
            self.looked, want = now, os.environ.get("GAB_GPU", "100")
            try: want = open(os.environ["GABRIEL_GPU_FILE"]).read().strip() or want
            except (KeyError, OSError): pass
            try: self.most = min(1., max(.05, float(want)/100))
            except ValueError: self.most = 1.
        return self.most

    def used(self, spans):
        """Put down when the chip worked for this process. What overlaps with somebody else's work counts once."""
        most = self.limit()
        if not self.book or not spans or most >= 1: return
        fcntl.flock(self.lock, fcntl.LOCK_EX)
        try:
            paid, until = struct.unpack("dd", self.book[:16])
            now = time.monotonic()
            if not 0 <= until < now+60: until = 0.
            if not paid < now+60: paid = 0.
            for a, b in sorted(spans):
                a = max(a, until)
                if b > a: paid, until = max(paid, a-self.CREDIT)+(b-a)/most, b
            self.book[:16] = struct.pack("dd", paid, until)
        finally: fcntl.flock(self.lock, fcntl.LOCK_UN)

    def rest(self):
        if not self.book or self.limit() >= 1: return
        def left(): return struct.unpack("d", self.book[:8])[0]-time.monotonic()
        if not self.BREAK < left() < 60: return
        while 0 < (more := left()) < 60 and self.limit() < 1: time.sleep(min(more, .05))


pace = Pace()


def in_front(name, front):
    return any(name == f or name.startswith(f+".") for f in front)


def called(o, name=None):
    """What a thing is called: its name in the shot, or for what a town or a piece of land brings along, that and the part."""
    if name: return name
    known, owner, part = (str(getattr(o, k, None) or "") for k in ("known_as", "owner", "part"))
    if owner and part and not known.startswith(owner): return f"{owner}.{part}"
    return known or owner


def marked(o):
    o = copy(o)
    if hasattr(o, "records"):
        o.records = o.records.copy()
        tag = o.records[:, 23]
        o.records[:, 23] = np.where(tag == 0, PLAIN, tag+MARK)
        return o
    tag = getattr(o.material, "tag", 0)
    o.material = copy(o.material)                     # replace() would look up its surface again
    object.__setattr__(o.material, "tag", tag+MARK if tag else PLAIN)
    return o


PACK = "    ushort3 rgb = ushort3(round(saturate(c) * 65535.f));\n"


@cache
def shader(hooks):
    """Ashen's shader with a shot's own hooks. The finished picture has ten good bits in each colour, so the six below them carry the mask."""
    hooks = dict(hooks)
    for k in ("MOVE", "MATERIAL", "SURFACE"):         # the shot's own shaders still know their tags
        if hooks.get(k): hooks[k] = "if (tag > 63.5f) tag -= 64.f; else if (tag > 62.5f) tag = 0.f;\n"+hooks[k]
    own = hooks.get("SURFACE") or ""
    # What blows have left their marks on has the largest shader, with no register to spare. There the tag is read from the thing itself
    hooks["SURFACE"] = own+"\nmark = GABRIEL_TAG > 62.5f ? 1.f : 0.f;"
    text = Script.shader(hooks).decode()
    text = text.replace("#define CORE_TAG(drawn) float(ASHEN_TAG)", """#define CORE_TAG(drawn) float(ASHEN_TAG)
#define GABRIEL_TAG float(ASHEN_TAG)
#elif ASHEN_MARKS
#define CORE_TAG(drawn) (drawn)
#define GABRIEL_TAG painted[in.struck].turn[2].w""", 1).replace("#define CORE_TAG(drawn) (drawn)\n#endif", "#define CORE_TAG(drawn) (drawn)\n#define GABRIEL_TAG in.tag\n#endif", 1)
    if text.count(PACK) != 1: raise RuntimeError("This version of Ashen packs its pictures in another way")
    return text.replace(PACK, """    const uint cover = uint(round(saturate(1.f-image.read(xy).a) * 255.f));
    ushort3 rgb = (ushort3(round(saturate(c) * 1023.f)) << 6) | ushort3(cover >> 5, (cover >> 2) & 7u, cover & 3u);
""").encode()


class Back(render.Drawing):
    """The same shot at the same moments, without what is in front."""
    main = None

    def survey(self, t, lo, hi):
        self.paths, self.lenses, self.next_pose = self.main.paths, self.main.lenses, None

    def pose_at(self, time):
        scene, camera = self.main.whole_at(time)
        if not hasattr(scene, "behind"):
            behind = copy(scene)
            behind.objects = [o for o, f in zip(scene.objects, scene.in_front) if not f]
            behind.titles = ()
            scene.behind = behind
        return scene.behind, camera

    def titles(self, t): return ()


class Layer(render.Drawing):
    """`front` names what is in front. `parts` says which pictures are wanted: "whole", "back" or both, "whole+back"."""

    def __init__(self, *args, front=(), parts="whole", **how):
        self.front, self.parts, self.kept, self.known, self.other = tuple(front), parts, [], OrderedDict(), None
        self.packed = bool(self.front) and "whole" in parts
        super().__init__(*args, **how)
        self.made.update(front=self.front, parts=parts)
        self.worked, self.chip = getattr(self, "chip", None), self.told_chip

    def show(self, shot):
        super().show(shot)
        self.known = OrderedDict()

    def _create_renderer(self):
        if self.packed:
            size, name = self.size, self.made["name"]
            shadow = 1024 if name == "draft" else 3072 if max(size) > 2600 else 2048
            own = self.shot.build.__globals__ if isinstance(self.shot, Script) else {}
            source = shader(tuple((k, own.get(k) or "") for k in HOOKS))
            self.renderer = self.made["renderer_type"](*size, shadow, source=source, **self.made["settings"])
            self.report["shader"] = self.renderer.shader_sha256
        elif self.parts != "back": super()._create_renderer()
        if "back" in self.parts:
            how = {k: v for k, v in self.made.items() if k not in ("front", "parts")}
            self.other = Back(self.shot, self.plan, **how)
            self.other.main = self
            if self.parts == "back": self.renderer = self.other.renderer

    def __enter__(self):
        if self.other:
            if self.parts != "back": super().__enter__()
            self.other.__enter__()
            return self
        return super().__enter__()

    def __exit__(self, *problem):
        if self.other:
            self.other.__exit__(*problem)
            if self.parts == "back": return None
        return super().__exit__(*problem)

    def told_apart(self, scene):
        """Remember of everything whether it is in front, while the names still fit the list."""
        names = list(self.shot.meshes)
        return [in_front(called(o, names[i] if i < len(names) else None), self.front) for i, o in enumerate(scene.objects)] if self.front else [False]*len(scene.objects)

    def seen(self, scene, camera):
        apart = self.told_apart(scene)
        scene, camera = super().seen(scene, camera)
        if len(apart) != len(scene.objects): apart = self.told_apart(scene)
        scene = copy(scene)
        for k in ("with_marks", "behind"): scene.__dict__.pop(k, None)
        scene.in_front = apart
        return scene, camera

    def whole_at(self, time):
        """The pose of a moment, worked out once for both pictures."""
        if time not in self.known:
            scene, camera = super().pose_at(time)
            if not hasattr(scene, "in_front"):
                scene = copy(scene)
                scene.in_front = self.told_apart(scene)
            self.known[time] = scene, camera
            while len(self.known) > 24: self.known.popitem(last=False)
        return self.known[time]

    def pose_at(self, time):
        scene, camera = self.whole_at(time)
        if not self.packed: return scene, camera
        if not hasattr(scene, "with_marks"):
            with_marks = copy(scene)
            with_marks.objects = [marked(o) if f else o for o, f in zip(scene.objects, scene.in_front)]
            scene.with_marks = with_marks
        return scene.with_marks, camera

    def __call__(self, t):
        if not self.packed: return super().__call__(t)
        pixels = self.exposure(t)
        words = self.words if self.memory else self.titles(t)
        if not words: return pixels
        from studio.titles import over

        def titled():                                 # the words go into the front layer: there they are what differs from the background
            whole = pixels()
            return over(whole & 0xffc0, words) & 0xffc0 | whole & 63
        return titled

    def account(self):
        if spans := list(self.worked() or ()) if self.worked else []:
            self.kept += spans
            pace.used(spans)

    def told_chip(self):
        self.account()
        out, self.kept = self.kept, []
        return out

    def start(self, t):
        pace.rest()
        if self.parts == "back":
            if self.other is None:
                self._create_renderer()
                self.__enter__()
            self.near, self.cut = {}, self.within(t)[0]
            self.survey(t, *self.within(t))
            self.other.cut = self.cut
            back = self.other(t)

            def alone():
                out = back()
                self.account()
                return (None, out), [{} for _ in self.facts], {}, self.read()
            return alone
        whole = super().start(t)
        back = None
        if self.other:
            self.other.cut = self.cut
            back = self.other(t)

        def shown():
            out, *rest = whole()
            second = back() if back else None
            self.account()
            return ((out, second), *rest)
        return shown


render.Drawing = Layer
