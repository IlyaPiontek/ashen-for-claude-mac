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

import ashen_core.renderer as native
import ashen_core.scene as native_scene
import studio.direct as direct
import added  # noqa: F401, what comes to every frame, also in a helper process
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


class Meshes:
    """s.mesh(points, faces) makes a new mesh every time, although a script mostly hands in the same lists again: mountains, trees, a
    bridge. Then a landscape is worked out, compared and sent to the chip four times for every frame. Lists that hold what they held
    before give the mesh that they gave before."""

    def __init__(self, make, most=256):
        self.make, self.most, self.kept, self.seen = make, most, OrderedDict(), OrderedDict()

    @staticmethod
    def fixed(v):
        """A copy to compare with, if a change to it would show."""
        if isinstance(v, np.ndarray): return v.copy()
        if isinstance(v, (list, tuple)) and all(type(x) is tuple for x in v): return list(v)      # the same tuples still hold the same
        return None

    @staticmethod
    def same(now, was):
        if isinstance(now, np.ndarray): return isinstance(was, np.ndarray) and now.dtype == was.dtype and np.array_equal(now, was)
        return type(was) is list and len(now) == len(was) and (now if type(now) is list else list(now)) == was

    def __call__(self, points, faces):
        key = id(points), id(faces)
        if old := self.kept.get(key):
            if old[0] is points and old[1] is faces and self.same(points, old[2]) and self.same(faces, old[3]):
                self.kept.move_to_end(key)
                return old[4]
            del self.kept[key]
        mesh = self.make(points, faces)
        size = len(points), len(faces)
        if self.seen.pop(key, None) == size:              # the second time. What is made anew for every frame is not worth a copy
            copies = self.fixed(points), self.fixed(faces)
            if copies[0] is not None and copies[1] is not None:
                self.kept[key] = points, faces, *copies, mesh
                while len(self.kept) > self.most: self.kept.popitem(last=False)
        else:
            self.seen[key] = size
            while len(self.seen) > 4*self.most: self.seen.popitem(last=False)
        return mesh


if not isinstance(direct.triangles, Meshes): direct.triangles = Meshes(direct.triangles)


MIX = np.array([0x9E3779B97F4A7C15, 0xC2B2AE3D27D4EB4F, 0x165667B19E3779F9, 0xD6E8FEB86659FD93, 0xFF51AFD7ED558CCD, 0xC4CEB9FE1A85EC53], np.uint64)


def shared(points, normals):
    """The same triangles with every corner only once, and which three belong to each. None where that saves little."""
    rows, key = np.concatenate((points.view("u4"), normals.view("u4")), 1), np.zeros(len(points), np.uint64)
    for k in range(6):
        key ^= rows[:, k]*MIX[k]
        key = (key ^ (key >> np.uint64(29)))*MIX[(k+1) % 6]
    _, first, where = np.unique(key, return_index=True, return_inverse=True)
    if len(first) > .8*len(points): return None
    order = np.argsort(first)                         # as they come, so that what lies close together stays close
    place = np.empty_like(order)
    place[order] = np.arange(len(order))
    first, where = first[order], place[where.ravel()]
    out = points[first], normals[first], where.astype("u4")
    return out if np.array_equal(out[0][where], points) and np.array_equal(out[1][where], normals) else None


class Corners(native._Upload):
    """A mesh of a script comes as loose triangles, so the chip works out most corners six times, in every look. For a renderer that only
    draws poses that rest, as in a draft, each corner goes up once. With things that move it would have to be the same corners in every pose."""

    def __init__(self, renderer, mesh, arrays):
        points, normals, extra, corners = arrays
        lean = None
        if (getattr(renderer, "rests", False) and type(mesh) is native_scene.Mesh and extra is None and corners is None and len(points) > 300
                and points.dtype == normals.dtype == np.float32 and points.flags.c_contiguous and normals.flags.c_contiguous
                and not points.flags.writeable and not normals.flags.writeable):
            lean = shared(points, normals)
        if lean is None: return super().__init__(renderer, mesh, arrays)
        for a in lean: a.setflags(write=False)
        super().__init__(renderer, mesh, (lean[0], lean[1], None, lean[2]))
        self.arrays = arrays


native._Upload = Corners


def same(x, y):
    """Whether two things hold the same, whatever they are made of."""
    if x is y: return True
    if isinstance(x, np.ndarray) or isinstance(y, np.ndarray):
        return isinstance(x, np.ndarray) and isinstance(y, np.ndarray) and x.dtype == y.dtype and np.array_equal(x, y)
    if type(x) is not type(y): return False
    if isinstance(x, (list, tuple)): return len(x) == len(y) and all(map(same, x, y))
    if isinstance(x, dict): return x.keys() == y.keys() and all(same(v, y[k]) for k, v in x.items())
    try: return bool(x == y)
    except Exception: return False


def alike(one, other):
    """Whether two moments show the same: the things, where they are and what they are made of, the camera and all light."""
    (a, ca), (b, cb) = one, other
    if not same(vars(ca), vars(cb)) or len(a.objects) != len(b.objects): return False
    own = {"objects", "surface_time", "passage", "_static_token", "in_front", "with_marks", "behind", "still"}
    first, second = ({k: v for k, v in vars(s).items() if k not in own} for s in (a, b))
    for s in (first, second): s["sun"] = vars(s["sun"]) if hasattr(s.get("sun"), "__dict__") else s.get("sun")
    if not same(first, second): return False
    for x, y in zip(a.objects, b.objects):
        if x is y: continue
        if type(x) is not type(y): return False
        p, q = vars(x), vars(y)
        if p.keys() != q.keys(): return False
        for k, v in p.items():
            w = q[k]
            if v is w: continue
            if k == "mesh":
                m, n = (vars(o) if type(o) is native_scene.Mesh else None for o in (v, w))
                if m is None or n is None or not same(m, n): return False
            elif not same(v, w): return False
    return True


def rests(shot, scene):
    """Whether only what the script says moves: no wind, no weather, no water, and no shader of the shot that bends things."""
    world = getattr(scene, "world", None) or {}
    return not (dict(hooks_of(shot)).get("MOVE") or hasattr(scene, "_nature") or getattr(scene, "daylight", 0) or np.any(world.get("wind", 0)) or np.any(getattr(scene, "wind", None) or 0)
                or any(world.get(k) for k in ("rain", "snow", "wet")))


def stepped(shot, plan, first, last):
    """Whether time goes in steps in this shot: things move from frame to frame, but rest while one is exposed, as with a very short
    shutter. Looks that frames share would blur just that."""
    fps, open_ = plan["fps"], plan.get("shutter_seconds", 0)
    if not open_ or last-first < 12 or not isinstance(shot, Script): return False
    still = moves = 0
    # Steps of a sixtieth do not fit 24 frames a second: a frame there shows two of them. So only its middle is asked, and that of the next
    probes = [first+round((last-first-3)*k)+more for k in (.5, .3, .8) for more in (0, 1)]
    for k, n in enumerate(probes):
        t = n/fps
        a = shot.frame(t-.2*open_)
        if not rests(shot, a[0]): return False
        still += alike(a, shot.frame(t+.2*open_))
        if k and not still: return False              # the usual case, known after four poses
        moves += not alike(a, shot.frame(t+1/fps-.2*open_))
    return bool(moves) and 3*still >= len(probes)


def in_front(name, front):
    """Whether a thing or what it is a part of is among them."""
    if name in front: return True
    while (cut := name.rfind(".")) > 0:
        name = name[:cut]
        if name in front: return True
    return False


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

# Ashen sends rays to every lamp from every dot, a dozen to each in a draft. In a station with fifty lamps that is six hundred rays a dot,
# and most lamps are so far away that nobody sees what they give. With more than six of them those that matter get rays by how much they
# give, and all the faint ones together get one: it goes to one of them, drawn by its share, and counts for all. That is right on average.
LAMPS = (("""    for (int i=0;i<int(view.room.x);++i) {
        CoreLamp lamp = view.lamps[i];
        float reach = lamp.from.w""", """    const bool many = !ASHEN_DAY && view.room.x > 6.f;
    const float2 draw = coreScatter(pixel+31.f,view.shutter.z);
    float few = 0.f, toss = draw.x, chosen = 0.f; int faint = -1;
    for (int i=0;i<int(view.room.x);++i) {
        CoreLamp lamp = view.lamps[i];
        float reach = lamp.from.w"""),
         ("""        int count = ASHEN_DAY ? 1+int(7.f*saturate(30.f*max3(shine.r,shine.g,shine.b))) : max(1,int(ceil(12.f/view.shutter.w)));
""", """        int count = ASHEN_DAY ? view.shutter.w > 8.f && view.adaptation.z == 0.f ? 1+int(saturate(30.f*max3(shine.r,shine.g,shine.b))) :
            view.room.x > 6.f && view.shutter.w > 8.f ? 1 : 1+int(7.f*saturate(30.f*max3(shine.r,shine.g,shine.b))) : max(1,int(ceil(12.f/view.shutter.w)));
        if (many) {
            float2 middle = float2(.5f); float far1;
            const float3 q1 = lampPoint(lamp,p,middle.x,middle.y,far1)-p; const float off1 = max(1.e-4f,length(q1));
            const float3 give = shine+lampLight(lamp,q1/off1,far1)*(smoke ? .23f*base : diffuse*(1.f-transmission)*saturate(dot(n,q1)/off1+lamp.from.w/off1));
            const float much = max3(give.r,give.g,give.b), sofar = max3(radiance.r,radiance.g,radiance.b);
            if (much <= 1.e-7f) continue;
            if (much < .008f+.03f*sofar) {
                few += much;
                if (toss*few <= much) { toss = saturate(toss*few/much); faint = i; chosen = much; }
                else toss = saturate((toss*few-much)/max(1.e-9f,few-much));
                continue;
            }
            count = clamp(int(ceil(8.f/view.shutter.w*saturate(much/(.05f+.35f*sofar)))),1,8);
        }
"""),
         ("""        if (ASHEN_DAY && !smoke && max3(shine.x,shine.y,shine.z)<.0005f) continue;
""", """        if (ASHEN_DAY && !smoke && max3(shine.x,shine.y,shine.z)<(view.room.x > 6.f ? .004f+.02f*max3(radiance.r,radiance.g,radiance.b) : .0005f)) {
            const float much = max3(shine.x,shine.y,shine.z);
            if (view.room.x <= 6.f || much <= 1.e-7f) continue;
            few += much;
            if (toss*few <= much) { toss = saturate(toss*few/much); faint = i; chosen = much; }
            else toss = saturate((toss*few-much)/max(1.e-9f,few-much));
            continue;
        }
"""),
         ("""            radiance += light/float(count);
        }
    }
    return radiance;
}
""", """            radiance += light/float(count);
        }
    }
    if (faint >= 0) {
        CoreLamp lamp = view.lamps[faint];
        float gain, far2;
        const float3 g = lampGlint(lamp,p,r,wide,gain), way = g*rsqrt(max(dot(g,g),1.e-10f));
        float3 light = smoke ? float3(0) : lampLight(lamp,way,dot(g,g))*gain*sharp*coreGloss(n,v,way,wide,face,metalness);
        const float3 q = lampPoint(lamp,p,draw.y,toss,far2), d = normalize(q-p);
        if (!ASHEN_DAY || smoke) light += lampLight(lamp,d,far2)*(smoke ? .23f*base : diffuse*(1.f-transmission)*saturate(dot(n,d)));
#if ASHEN_RT
        const float scale = coreScale(ground,view);
        light *= emitterRay(ground+n*(.00065f*scale),q,sceneAS,mesh,true,scale);
#endif
        radiance += light*min(few/max(1.e-9f,chosen),64.f);
    }
    return radiance;
}
"""),
         # A finished frame is made of many looks. In each one only every fourth lamp is asked, another one each time, and counts
         # for those left out: for light that has bounced, and for lamps in the haze
         ("""    float3 light = float3(0), target = p;
    for (int i=0; i<int(view.room.x); ++i) {
        float far2; float3 q = lampPoint(view.lamps[i],p,fract(dice*17.f""", """    float3 light = float3(0), target = p;
    const int hop = view.room.x > 6.f && view.shutter.w > 8.f ? 4 : 1;
    for (int i=int(view.shutter.z)%hop; i<int(view.room.x); i+=hop) {
        float far2; float3 q = lampPoint(view.lamps[i],p,fract(dice*17.f"""),
         ("""    return light*(total/chance)*emitterRay(p+n*(.00065f*scale),target,sceneAS,mesh,true,scale);""", """    return light*(float(hop)*total/chance)*emitterRay(p+n*(.00065f*scale),target,sceneAS,mesh,true,scale);"""),
         ("""        float3 drawn = 0.f, place = eye, lit = eye;
""", """        float3 drawn = 0.f, place = eye, lit = eye;
        const int hop = view.room.x <= 6.f ? 1 : view.shutter.w <= 1.f ? 4 : view.shutter.w > 8.f && view.adaptation.z == 0.f ? 2 : 1;
"""),
         ("""        for (int i=0; i<int(view.room.x); ++i) {
            CoreLamp lamp = view.lamps[i];
#endif
            if (lamp.energy.w <= 0.f) continue;""", """        for (int i=int(turn)%hop; i<int(view.room.x); i+=hop) {
            CoreLamp lamp = view.lamps[i];
#endif
            if (lamp.energy.w <= 0.f) continue;"""),
         ("""        if (chance > 0.f) {
            // Dust hangs in slow clouds.""", """#if !ASHEN_PATHS
        total *= float(hop);
#endif
        if (chance > 0.f) {
            // Dust hangs in slow clouds."""),
         # Haze is lit at one place on the way of each look. With twelve looks of its own a frame showed a pattern like woven cloth in the
         # dark, so there each look asks three. This says how many places
         ("const int looks = view.shutter.w > 8.f ? 1 : view.shutter.w > 2.f ? 4 : 16;",
          "const int looks = view.shutter.w > 8.f ? view.adaptation.z == 0.f ? clamp(int(ceil(36.f/view.shutter.w)),1,3) : 1 : view.shutter.w > 2.f ? 4 : 16;"),
         # The light that has bounced is gathered in a quarter of a million places, with sixty to a hundred rays from each, and that in
         # every look. One look alone needs them. Many looks, each with rays of its own, add up to the same picture with a few in each
         ("""        const int bulbs = 24;
""", """        const bool shares = view.shutter.w > 8.f && view.adaptation.z == 0.f;
        const int bulbs = shares ? clamp(int(ceil(32.f/view.shutter.w)),2,24) : 24;
        if (shares) looks = min(looks,max(1,int(ceil(16.f/view.shutter.w))));
"""),
         ("""view.shutter.w <= 1.f ? 16 : view.shutter.w <= 6.f ? 6 : int(ceil(36.f/view.shutter.w));""", """view.shutter.w <= 1.f ? 4 : view.shutter.w <= 6.f ? 6 : int(ceil(36.f/view.shutter.w));"""))


# Ashen's water has waves down to about a metre. What makes a lake look like a lake and not like glass is what the wind does below that:
# ripples from a metre down to a few centimetres, in patches that wander with the gusts. How steep they are goes by the wind as it was
# measured at sea (Cox and Munk, 1954). What is too fine for the picture makes the mirror blurred instead of flickering. Water with nearly
# no waves, waves=.1 of "calm", stays a mirror.
RIPPLES = (("""        n = normalize(smoothN-float3(gCap.x, gCap.y, 0.f));
""", """        float unseen = 0.f;
        {
            const float2 blows = view.climate.xy; const float wind = length(blows);
            const float2 way = wind > .05f ? blows/wind : normalize(wf+float2(1.e-3f,0.f)), side = float2(-way.y,way.x);
            const float still = smoothstep(.004f,.05f,hdr.x);
            // Gusts: patches of rough and of smooth water a few metres across, drawn out along the wind
            const float2 g = float2(dot(p.xy,way)*.11f-t*(.10f+.05f*wind),dot(p.xy,side)*.23f);
            const float gust = natGrain(float3(g,.05f*t))*.62f+natGrain(float3(g*2.7f+5.f,.09f*t))*.38f;
            const float steep = still*(.0011f+.0034f*min(wind,9.f))*mix(.18f,1.9f,smoothstep(.34f,.66f,gust));
            const float2 bent = float2(natGrain(float3(p.xy*.9f,.11f*t)),natGrain(float3(p.yx*.9f+17.f,.13f*t)))-.5f;
            const float2 bend = float2(natGrain(float3(p.xy*4.3f,.31f*t)),natGrain(float3(p.yx*4.3f+7.f,.37f*t)))-.5f;
            float2 slope = float2(0.f); float seed = .37f;
            for (int i=0;i<14;++i) {
                const float k = 5.1f*pow(1.29f,float(i));              // 1.2 metres down to 4 centimetres
                seed = fract(seed*7.13f+.417f);
                const float turn = (seed-.5f)*2.5f+(i&1 ? .22f : -.22f);
                const float2 d = way*cos(turn)+side*sin(turn);
                const float shows = 1.f/(1.f+pow(k*foot*.55f,4.f)), one = steep*.0715f*(1.6f-.095f*float(i));
                // Waves come in groups. That and the bending keep them from ever making a pattern like cloth or scales
                const float group = .62f+.62f*sin(k*.17f*dot(float2(d.y,-d.x)*.8f+d*.6f,p.xy)+9.f*dot(bent,float2(seed,1.f-seed))-sqrt(9.81f*k)*.085f*t+seed*23.f);
                slope += d*(sqrt(2.f*one)*shows*group*cos(k*(dot(d,p.xy)+.42f*dot(bent,d))+3.1f*dot(bend,float2(seed-.5f,.7f-seed))*float(i)*.35f-sqrt(9.81f*k+7.4e-5f*k*k*k)*t+seed*41.f));
                unseen += one*(1.f-shows*shows);
            }
            gCap += slope;
        }
        n = normalize(smoothN-float3(gCap.x, gCap.y, 0.f));
"""),
           ("""        roughness = mix(max(finishIn.x, sqrt(distVar)), .62f, oceanFoam);
""", """        roughness = mix(max(max(finishIn.x, sqrt(distVar)), min(.36f,.82f*sqrt(sqrt(2.f*unseen)))), .62f, oceanFoam);
"""))


# Every boat had the white water of a motor behind it. A boat that drifts or is rowed leaves waves, and foam only comes with speed.
WAKE = (("""wakeFoam = max(wakeFoam, saturate(propWash*.92f+cusp*exp(-u*.042f)*.62f*smoothstep(.15f,.85f,feather)));""",
         """wakeFoam = max(wakeFoam, smoothstep(.9f,3.2f,spd)*saturate(propWash*.92f+cusp*exp(-u*.042f)*.62f*smoothstep(.15f,.85f,feather)));"""),)


def quicker(text):
    """The shader with fewer rays to lamps, and with wind on the water. A version of Ashen that is written in another way is drawn as it is."""
    for some in (LAMPS, RIPPLES, WAKE):
        if all(text.count(a) == 1 for a, _ in some):
            for a, b in some: text = text.replace(a, b)
    return text


@cache
def plain(hooks):
    """Ashen's shader as the shot wants it, for pictures without a mask."""
    hooks = dict(hooks)
    return quicker(Script.shader({**hooks, "COMMON": hooks.get("COMMON") or "\n"}).decode()).encode()


def hooks_of(shot):
    import guests
    own = shot.build.__globals__ if isinstance(shot, Script) else {}
    return tuple(guests.painted(shot, {k: own.get(k) or "" for k in HOOKS}).items())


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
    return quicker(text).replace(PACK, """    const uint cover = uint(round(saturate(1.f-image.read(xy).a) * 255.f));
    ushort3 rgb = (ushort3(round(saturate(c) * 1023.f)) << 6) | ushort3(cover >> 5, (cover >> 2) & 7u, cover & 3u);
""").encode()


def travel(before, after, height):
    """How many pixels the things of a scene go at most between two moments."""
    (a, ca), (b, cb) = before, after
    if len(a.objects) != len(b.objects): return float("inf")
    eye, target = np.asarray(ca.eye, float), np.asarray(ca.target, float)
    pixels = height/(2*np.tan(np.radians(ca.fov)/2))
    far = max(1e-6, np.linalg.norm(target-eye))
    most = pixels*(np.linalg.norm(np.subtract(cb.eye, eye))+np.linalg.norm(np.subtract(cb.target, target)))/far+abs(cb.fov-ca.fov)/ca.fov*height+abs(getattr(cb, "roll", 0)-getattr(ca, "roll", 0))*height/57
    for x, y in zip(a.objects, b.objects):
        if x is y: continue
        if hasattr(x, "records"):
            p, q = x.records[:, :12].reshape(-1, 3, 4), y.records[:, :12].reshape(-1, 3, 4)
            if p.shape != q.shape: return float("inf")
        else:
            p, q = (np.column_stack((o.transform, o.position))[None] for o in (x, y))
        if x.mesh is not y.mesh and getattr(x.mesh, "positions", None) is not getattr(y.mesh, "positions", None):
            u, v = np.asarray(x.mesh.positions), np.asarray(y.mesh.positions)
            if u.shape != v.shape: return float("inf")
            if len(p) == 1 and len(u) > 500:
                # A body in clothes: every point as far as it really goes, seen from where the camera is. A handful of threads do not count
                k = slice(None, None, max(1, len(u)//30000))
                a_, b_ = (np.asarray(w[k], float) @ m[0, :, :3].T+m[0, :, 3] for w, m in ((u, p), (v, q)))
                gone = np.linalg.norm(b_-a_, axis=1)*pixels/np.maximum(np.linalg.norm(a_-eye, axis=1), max(ca.near, .02*far))
                most = max(most, float(np.quantile(gone, .998)))
                continue
            bent = float(np.abs(u-v).max(initial=0))
        else: bent = 0.
        turn = np.linalg.norm(q[:, :, :3]-p[:, :, :3], axis=(1, 2))
        gone = np.linalg.norm(q[:, :, 3]-p[:, :, 3], axis=1)
        if not bent and not gone.any() and not turn.any(): continue
        size = float(np.sqrt((np.asarray(x.mesh.positions, float)**2).sum(-1).max(initial=0))) if turn.any() or bent else 0.
        near = np.maximum(np.linalg.norm(p[:, :, 3]-eye, axis=1)-size*np.linalg.norm(p[:, :, :3], axis=(1, 2)), max(ca.near, .02*far))
        most = max(most, float(((gone+size*turn+bent*np.linalg.norm(p[:, :, :3], axis=(1, 2)))*pixels/near).max()))
    return most


def apart(drawing, t, rested):
    """A frame with looks of its own, from one pose if nothing moves in it. Otherwise poses go up one by one: two at once would need the
    same corners in both."""
    if rested is not None: return drawing.renderer.still(*drawing.pose_at(rested))
    total, open_, (lo, hi) = drawing.plan["subframes"], drawing.plan["shutter_seconds"], drawing.within(t)

    def poses():
        last = None
        for i in range(total):
            one = drawing.pose_at(min(hi, max(lo, t+open_*((i+.5)/total-.5))))
            if last is None or not alike(one, last): last = one
            yield last
    return drawing.renderer.submit(poses(), t)


class Back(render.Drawing):
    """The same shot at the same moments, without what is in front."""
    main = None

    def _create_renderer(self):
        size, name = self.size, self.made["name"]
        self.renderer = self.made["renderer_type"](*size, 1024 if name == "draft" else 3072 if max(size) > 2600 else 2048, source=plain(hooks_of(self.shot)), **self.made["settings"])
        self.report["shader"] = self.renderer.shader_sha256
        self.renderer.rests = bool(self.plan.get("stepped")) or self.plan.get("subframes", 1) == 1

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

    def exposure(self, t):
        return apart(self, t, self.main.rested) if self.plan.get("stepped") else super().exposure(t)


class Layer(render.Drawing):
    """`front` names what is in front. `parts` says which pictures are wanted: "whole", "back" or both, "whole+back"."""

    def __init__(self, *args, front=(), parts="whole", **how):
        self.front, self.parts, self.kept, self.known, self.other = tuple(front), parts, [], OrderedDict(), None
        self.packed = bool(self.front) and "whole" in parts
        self.rested = None                                # the moment that stands for a whole exposure in which nothing moves
        super().__init__(*args, **how)
        self.made.update(front=self.front, parts=parts)
        self.worked, self.chip = getattr(self, "chip", None), self.told_chip

    def show(self, shot):
        super().show(shot)
        self.known = OrderedDict()

    def _create_renderer(self):
        if self.packed or self.parts != "back":
            size, name = self.size, self.made["name"]
            shadow = 1024 if name == "draft" else 3072 if max(size) > 2600 else 2048
            source = (shader if self.packed else plain)(hooks_of(self.shot))
            self.renderer = self.made["renderer_type"](*size, shadow, source=source, **self.made["settings"])
            self.report["shader"] = self.renderer.shader_sha256
            self.renderer.rests = bool(self.plan.get("stepped")) or self.plan.get("subframes", 1) == 1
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
        names, front = list(self.shot.meshes), frozenset(self.front)
        return [in_front(called(o, names[i] if i < len(names) else None), front) for i, o in enumerate(scene.objects)] if self.front else [False]*len(scene.objects)

    def seen(self, scene, camera):
        apart = self.told_apart(scene)
        scene, camera = super().seen(scene, camera)
        if len(apart) != len(scene.objects): apart = self.told_apart(scene)
        scene = copy(scene)
        for k in ("with_marks", "behind"): scene.__dict__.pop(k, None)
        scene.in_front = apart
        return scene, camera

    STEP = 1.5                                        # pixels that something may go between two poses of one exposure

    def exposure(self, t):
        self.opened, self.steps = t, None
        # Poses of large scenes take a hundred megabytes and more. Only those that this frame and the next one share are kept
        # With looks that frames share, the only new one is that of the last frame around this one
        near, ahead = 1.2/max(1, self.plan["fps"]), t+self.memory/max(1, self.plan["fps"])
        for k in [k for k in self.known if min(abs(k-t), abs(k-ahead)) > near]: del self.known[k]
        self.rested = None
        if self.plan.get("stepped"):
            lo, hi = self.within(t)
            self.cut, self.near = lo, {}
            self.survey(t, lo, hi)
            # The first and the last look of this frame. If they show the same, one pose does for all, and the chip sorts it once for its rays
            reach = self.plan["shutter_seconds"]*(.5-.5/self.plan["subframes"])
            ends = [super(Layer, self).pose_at(min(hi, max(lo, t+k))) for k in (-reach, reach)]
            here = self.whole_at(t)
            self.rested = t if all(alike(here, e) for e in ends) else None
            return apart(self, t, self.rested)
        return super().exposure(t)

    def step(self, time):
        """A frame is made of many looks. When a line cannot follow what moves, Ashen poses every look on its own, which for a scene with
        hundreds of parts takes far longer than drawing them. Looks between which nothing goes further than STEP share a pose."""
        t = getattr(self, "opened", None)
        if t is None or t not in self.slow: return time
        total, open_ = self.plan.get("subframes", 1), self.plan.get("shutter_seconds", 0)
        if total <= 8 or not open_ or abs(time-t) > open_/2+1e-9: return time
        lo, hi = self.within(t)
        if self.steps is None:
            self.steps = 0                                # the two ends themselves are not moved
            far = travel(self.whole_at(max(lo, t-open_/2)), self.whole_at(min(hi, t+open_/2)), self.size[1])
            self.steps = int(min(total, max(4, np.ceil(far/self.STEP)))) if np.isfinite(far) else total
        if not 0 < self.steps < total: return time
        k = min(self.steps-1, max(0, int(((time-t)/open_+.5)*self.steps)))
        return min(hi, max(lo, t+open_*((k+.5)/self.steps-.5)))

    def whole_at(self, time):
        """The pose of a moment, worked out once for both pictures."""
        time = self.step(time)
        if time not in self.known:
            scene, camera = super().pose_at(time)
            if not hasattr(scene, "in_front"):
                scene = copy(scene)
                scene.in_front = self.told_apart(scene)
            self.known[time] = scene, camera
            while len(self.known) > 40: self.known.popitem(last=False)
        return self.known[time]

    def pose_at(self, time):
        scene, camera = self.whole_at(time)
        if not self.packed: return scene, camera
        if not hasattr(scene, "with_marks"):
            with_marks = copy(scene)
            with_marks.objects = [marked(o) if f else o for o, f in zip(scene.objects, scene.in_front)]
            scene.with_marks = with_marks
        return scene.with_marks, camera

    def __call__(self, t, checks=None):
        if not self.packed: return super().__call__(t, checks)
        pixels = self.exposure(t)
        words = self.words if self.memory else self.titles(t)
        if not words: return pixels
        from studio.titles import over

        def titled():                                 # the words go into the front layer: there they are what differs from the background
            whole = pixels()
            return over(whole & 0xffc0, words, checks) & 0xffc0 | whole & 63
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
                return (None, out), [{} for _ in self.facts], {}, self.read(), []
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
