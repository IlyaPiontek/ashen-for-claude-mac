"""s.animal: an animal that goes where it likes. Ashen draws the body and makes it walk on a straight line. Here the line becomes a way with
bends, and the animal can turn on the spot, look at something, put its nose to the ground, sniff and lick. Feet that stand stay where they are.

    s.animal("rat", name="rat", way=[(0, -.9, 1.1), (1.1, -.2, .7), (3.2, -.2, .7), (3.9, .8, 1.6)],
             look=[(0, None), (2.4, EYE)], down=[(1.1, 1), (2.2, 0)], lick=[(1.3, 2.2)], duck=[(2.9, 0), (3, 1)], wind=[(2.9, (0, 0)), (3, (0, -14))],
             glow=[(3, 0), (3.2, 6)], ground=height)

way     where the middle of its body is at which second: (second, x, y). The same place twice means that it stays there
turn    (second, degrees): turned away from the way, for turning on the spot. Positive is to its left. The feet step round with it
look    (second, point): what it looks at from then on, in metres of the scene, or None for straight on
down    (second, 0 or 1): the nose on the ground, or up again. In between is allowed
lick    (from, to): the tongue comes out and laps. Put the nose down first
duck    (second, 0 or 1): pressed to the ground, legs folded and ears laid back. It can still look at something
wind    (second, (x, y)) in metres a second, or one (x, y) for all the time: the fur lies down and flutters, ears, whiskers and tail are blown about.
        5 is a breeze, 15 a train that goes past. Left out it is the wind of the scene
glow    (second, brightness): the eyes shine by themselves, in the colour `eyes`. 0 is off, 4 to 8 is bright
ground  height(x, y) in metres under its feet. Left out it is 0
size    1 is an animal as it is, and a large rat 1.2

Kinds: "rat", and all of Ashen's that have four legs: "dog", "cat", "horse", or a row like dict(like="cat", color="#222222")."""
from functools import cache, partial
import json
from math import atan2, cos, degrees, pi, radians, sin

import numpy as np

EPS = 1e-9


def pair(name, path, **more):
    """Left and right from one side."""
    return {name+k: dict(more, path=[[s*x, *p] for x, *p in path]) for k, s in (("_l", 1), ("_r", -1))}


def whiskers():
    """Two rows on each side, the hind ones longer, as thin as they are."""
    out = {}
    for k, (y, z, long, back, up) in enumerate(((-.1475, .0385, .030, .010, .010), (-.1455, .0372, .040, .014, .004), (-.1430, .0365, .048, .020, -.003), (-.1470, .0355, .032, .009, -.008), (-.1445, .0345, .040, .016, -.013))):
        out.update(pair(f"whisker{k}", [[.0035, y, z, .00016], [.0065+.5*long, y-.004+.25*back, z+.55*up, .00012], [.0065+long, y+back, z+up-.003, .00004]], color="#d9cfc2", coat=False, join=False, wet=.2))
    return out


# A brown rat, 24 cm without its tail: the back humped over the hips, a long wedge of a head, black beads of eyes far up on its sides, thin round
# ears without hair, pink hands and feet, and a bare tail with rings.
RAT = dict(
    color="#4d3f33", belly="#8d8274", kg=.42, coat=dict(length=.95, width=.016, tip="#75624e", tuft=.32, spread=.3, fringe=.3, curl=.05),
    marks=[dict(color="#2c241e", on=["trunk", "neck"], face=[0, 0, 1], spots=1.1, share=.45, soft=.9, cover=.65), dict(color="#7b6a59", on=["trunk"], spots=.5, share=.2, soft=.8, cover=.4),
           dict(color="#c08d80", on=["fore"], below=.0125, soft=.4), dict(color="#c08d80", on=["hind"], below=.0125, soft=.4), dict(color="#b98a7e", near=[0, -.1675, .037, .0052], soft=.6), dict(color="#6d5047", on=["tail"], stripes=.24, along=[0, 1, .15], share=.45, soft=.7, cover=.75), dict(color="#6a5146", on=["tail"], face=[0, 0, 1], soft=1, cover=.55)],
    gait=dict(like="trot", bounce=.05, bend=.09, stride=1.3),
    segments=dict(
        trunk=[[0, .098, .043, .009], [0, .080, .047, .029, .031], [0, .045, .0535, .0375, .0405], [0, .005, .0535, .0365, .0385], [0, -.035, .048, .031, .0335], [0, -.066, .0445, .0255, .028], [0, -.085, .0435, .014, .017]],
        neck=dict(coat=dict(length=.75, tip="#67563f"), path=[[0, -.060, .0455, .024, .0265], [0, -.082, .0465, .0215, .023], [0, -.100, .0475, .0175]]),
        head=dict(level=1, coat=dict(length=.36, tuft=.1, spread=.2, tip="#5d4d3f"), path=[[0, -.090, .0480, .010], [0, -.108, .0490, .0195, .0183], [0, -.126, .0460, .0168, .0158], [0, -.142, .0420, .0118, .0115]]),
        muzzle=dict(join=True, square=.15, coat=dict(length=.2, tuft=.1, spread=.2, tip="#66564a"), path=[[0, -.136, .0420, .0128, .0120], [0, -.150, .0385, .0092, .0088], [0, -.1615, .0368, .0060, .0056]]),
        nose=dict(color="#c78f84", coat=False, wet=.75, nostril=.8, path=[[0, -.1600, .0378, .0036, .0030], [0, -.1655, .0378, .0040, .0031], [0, -.1682, .0368, .0016, .0013]]),
        mouth=dict(color="#4a2723", mouth=True, path=[[0, -.1440, .0318, .0066, .0005], [0, -.1545, .0316, .0044, .0005], [0, -.1610, .0325, .0006, .0005]]),
        tooth=dict(color="#d8b65e", coat=False, join=False, wet=.5, path=[[0, -.1590, .0345, .0011, .0008], [0, -.1592, .0325, .0011, .0007], [0, -.1588, .0308, .0008, .0005]]),
        tongue=dict(color="#c9646a", coat=False, join=False, wet=.9, path=[[0, -.146, .0332, .0030, .0011], [0, -.151, .0331, .0031, .0010], [0, -.156, .0330, .0028, .0009], [0, -.160, .0329, .0017, .0007]]),
        tail=dict(swing=[3, 0, 13], lag=.4, color="#96756a", coat=False, wet=.08,
                  path=[[0, .086, .0430, .0088], [0, .108, .0320, .0062], [0, .140, .0150, .0050], [0, .180, .0062, .0041], [0, .220, .0046, .0032], [0, .258, .0040, .0023], [0, .295, .0036, .0010]]),
        **pair("eye", [[.0100, -.121, .0560, .0058], [.0195, -.1262, .0585, .0060]], eye="#1a0d09"),
        **pair("ear", [[.0110, -.1030, .0605, .0062, .0036], [.0165, -.1005, .0680, .0084, .0026], [.0210, -.0990, .0750, .0074, .0019], [.0236, -.0983, .0800, .0024, .0012]], cup=.62, open=[.45, -1, .1], color="#8f6a60", coat=False, wet=.05, swing=[5, 0, 7], lag=.2),
        **pair("fore", [[.0185, -.0640, .0400, .0128, .0165], [.0215, -.0500, .0225, .0066, .0085], [.0190, -.0625, .0095, .0037], [.0190, -.0690, .0038, .0040]], foot=dict(toes=4, width=1.7), swell=[.12, .05, 0], under=dict(elbow=dict(at=1, size=.8))),
        **pair("hind", [[.0210, .0560, .0460, .0205, .0290], [.0300, .0280, .0270, .0120, .0165], [.0260, .0640, .0115, .0044], [.0260, .0430, .0040, .0046]], foot=dict(toes=5, width=1.7), swell=[.12, -.03, -.05], under=dict(hock=dict(at=2, size=.6))),
        **whiskers()))
KINDS = {"rat": RAT}
FACE = ("head", "muzzle", "nose", "mouth", "tooth", "teeth", "tongue", "jaw", "eye", "ear", "whisker", "bristle", "horn", "antler", "beard", "forelock", "comb", "beak")
ON_NECK = ("mane", "ruff", "collar")


def unit(v): return v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), EPS)


def ease(u): u = np.clip(u, 0, 1); return u*u*(3-2*u)


def rot(axis, angle):
    c, s = cos(angle), sin(angle)
    return np.array({"x": [[1, 0, 0], [0, c, -s], [0, s, c]], "y": [[c, 0, s], [0, 1, 0], [-s, 0, c]], "z": [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[axis])


def least(a, b):
    """The smallest turn that brings one direction onto another."""
    a, b = unit(np.asarray(a, float)), unit(np.asarray(b, float))
    v, c = np.cross(a, b), float(a @ b)
    if c < -.9999: return np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3)+K+K @ K/(1+c)


def level(keys, t, soft):
    """A number that goes from key to key. It holds each until shortly before the next and then goes there within `soft` seconds."""
    if not keys: return 0.
    out = float(keys[0][1])
    for at, v in keys[1:] if len(keys) > 1 else []: out += (float(v)-out)*float(ease((t-at)/soft+.5)) if t > at-soft/2 else 0.
    if len(keys) == 1 and keys[0][0] > 0: out *= float(ease((t-keys[0][0])/soft+.5))
    return out


def spin(turn, t):
    """The heading of the body on the spot. A long turn takes longer than a short one."""
    if not turn: return 0.
    out = float(turn[0][1])
    for (_, was), (at, v) in zip(turn, turn[1:]):
        out += (float(v)-out)*float(ease((t-at)/(.2+abs(v-was)/230)))
    return out


def around(way, look, middle_to_head):
    """Whoever looks far to the side or behind turns with the body too, and back again before going on."""
    keys, out = [k[0] for k in way], [(0., 0.)]
    if not road(way)[3] and len(way) < 2: gone = [0.]*len(way)
    else: gone = road(way)[2]
    for n, (at, target) in enumerate(look):
        end = look[n+1][0] if n+1 < len(look) else 1e9
        if target is None or np.interp(at+.05, keys, gone) != np.interp(at-.05, keys, gone): continue
        c, a = on(way, float(np.interp(at, keys, gone)))
        d = np.asarray(target, float)[:2]-c
        need = (degrees(atan2(d[0], -d[1]))-degrees(a)+180) % 360-180
        if abs(need) < 55: continue
        off = next((k for k, g in zip(keys, gone) if k > at and g > np.interp(at, keys, gone)+1e-4), 1e9)
        off = next((a_ for a_, b_, g, g_ in zip(keys, keys[1:], gone, gone[1:]) if b_ > at and g_ > g+1e-4 and a_ >= at-1e-6), 1e9)
        much = need-np.sign(need)*32
        out += [(at, much)]+([(min(end, off), 0.)] if min(end, off) < 1e8 else [])
    return tuple(out) if len(out) > 1 else ()


@cache
def road(way):
    """A smooth line through the places, measured along itself: distances, places and the headings there, and how far along each key is."""
    keys = [tuple(map(float, k)) for k in way]
    spots, at = [np.array(keys[0][1:3])], [0]
    for k in keys[1:]:
        p = np.array(k[1:3])
        if np.linalg.norm(p-spots[-1]) > 1e-4: spots.append(p)
        at.append(len(spots)-1)
    if len(spots) == 1: return np.array([0., 1.]), np.array([spots[0], spots[0]+[0, -1]]), np.zeros(len(keys)), False
    P = np.array(spots)
    P = np.vstack((2*P[0]-P[1], P, 2*P[-1]-P[-2]))
    line, marks = [], [0]
    for i in range(1, len(P)-2):                          # centripetal, so that it neither loops nor swings out
        a, b, c, d = P[i-1:i+3]
        t0 = 0.; t1 = t0+max(np.linalg.norm(b-a), 1e-4)**.5; t2 = t1+max(np.linalg.norm(c-b), 1e-4)**.5; t3 = t2+max(np.linalg.norm(d-c), 1e-4)**.5
        t = np.linspace(t1, t2, 60)[:, None]
        A, B, C = (t1-t)/(t1-t0)*a+(t-t0)/(t1-t0)*b, (t2-t)/(t2-t1)*b+(t-t1)/(t2-t1)*c, (t3-t)/(t3-t2)*c+(t-t2)/(t3-t2)*d
        D, E = (t2-t)/(t2-t0)*A+(t-t0)/(t2-t0)*B, (t3-t)/(t3-t1)*B+(t-t1)/(t3-t1)*C
        line.extend(((t2-t)/(t2-t1)*D+(t-t1)/(t2-t1)*E)[0 if not line else 1:]); marks.append(len(line)-1)
    line = np.array(line)
    far = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
    return far, line, far[np.array(marks)[at]], True


def on(way, s):
    """Place and heading at a distance along the way. Before its beginning and after its end it goes straight on."""
    far, line, _, _ = road(way)
    s = float(s)
    k = int(np.clip(np.searchsorted(far, s)-1, 0, len(far)-2))
    i, j = max(0, k-2), min(len(line)-1, k+3)            # over a few steps, so that the heading has no corners
    d = unit(line[j]-line[i])
    q = np.clip(s, far[0], far[-1])
    p = np.array([np.interp(q, far, line[:, 0]), np.interp(q, far, line[:, 1])])+d*(s-q)
    return p, atan2(d[0], -d[1])                          # 0 faces -Y, 90 degrees +X


def deeds(way):
    """What Ashen is told: how far, and until when."""
    keys, gone = [k[0] for k in way], road(way)[2]
    out = [dict(like="wait", by=float(keys[0]))] if keys[0] > 0 else []
    for a, b, t, last in zip(gone, gone[1:], keys[1:], keys):
        if t-last < 1e-6: continue
        out.append(dict(like="wait", by=float(t)) if b-a < 1e-4 else dict(travel=float(b-a), by=float(t)))
    return out or [dict(like="wait", seconds=1.)]


def turned(turn, t, k, n, step):
    """The heading of a foot while the body turns on the spot: it stands, and in its turn it is lifted and set down again."""
    now = spin(turn, t)
    if not turn or len(turn) < 2 and turn[0][0] <= 0: return now, 0.
    phase = t/step+k/n
    i, u = np.floor(phase), phase-np.floor(phase)
    a, b = spin(turn, (i-k/n)*step), spin(turn, (i+1-k/n)*step)
    v = float(ease((u-.55)/.45))
    return a+(b-a)*v, abs(b-a)*sin(pi*v)


def posed(mesh, text, t, how, hair=0.):
    """The body that Ashen has set on a straight line, on its way."""
    from studio.body import jointed
    from studio.once import once
    from studio.person import hinge
    _, parts, feet, centre, h = once(jointed, text)
    way, turn, look, down, lick, ground, size = (how[k] for k in ("way", "turn", "look", "down", "lick", "ground", "size"))
    flatly, blow = level(how["duck"], t, max(.12, 1.2*h)), blown(how["wind"], t)
    names, rest = [k for k, r in parts.items() for _ in r["p"]], np.vstack([r["p"] for r in parts.values()])
    B = np.asarray(mesh.bones, float)
    straight = np.einsum("nij,nj->ni", B[:, :, :3], rest)+B[:, :, 3]
    keys = [k[0] for k in way]
    gone = float(np.interp(t, keys, road(way)[2]))
    soft = min(.42, .16+.5*h)                              # small animals are quick
    beat = min(.34, .09+.6*h)
    where, n = {}, 0
    for k, r in parts.items(): where[k] = range(n, n+len(r["p"])); n += len(r["p"])
    face = [k for k in parts if k.split("_")[0].rstrip("0123456789") in FACE or k.split("_")[0] in FACE]
    neck = "neck" if "neck" in parts else None
    middle, _ = on(way, gone)
    flat = ground if ground else lambda x, y: 0.
    H, Q = np.zeros((n, 3, 3)), np.zeros((n, 3))           # how each joint is turned before it follows its bone, and where it is

    def carry(p, shift=0.):
        """From the straight line onto the way: place and heading, with the turn on the spot. What is in front turns first."""
        s = -p[1]
        c, a = on(way, s) if road(way)[3] else (middle+[0, 0], 0.)
        if not road(way)[3]: c = middle+np.array([0, -1.])*(s-gone)
        side = np.array([cos(a), sin(a)])
        q = c+side*p[0]
        turn_ = radians(spin(turn, t+shift)) if turn else 0.
        R = rot("z", turn_)
        q = middle+R[:2, :2] @ (q-middle)
        return np.array([q[0], q[1], p[2]*size]) if size == 1 else np.array([*(middle+(q-middle)), p[2]*size]), rot("z", turn_+a)

    # The feet first: the body stands on them
    order, stand = sorted(feet, key=lambda k: parts[k]["order"]), {}
    for j, k in enumerate(order):
        i = where[k]
        yaw, lift = turned(turn, t, [0, .5, .25, .75][j % 4]*4, 4, beat)
        R = rot("z", radians(yaw))
        for m in i[2:] if len(i) > 2 else i:
            q, a = carry(straight[m]) if not turn else (None, None)
            if q is None:
                c, a_ = on(way, -straight[m][1]) if road(way)[3] else (middle+np.array([0, -1.])*(-straight[m][1]-gone), 0.)
                w = c+np.array([cos(a_), sin(a_)])*straight[m][0]
                w = middle+R[:2, :2] @ (w-middle)
                q, a = np.array([*w, straight[m][2]]), R @ rot("z", a_)
            Q[m], H[m] = q, a
        base = flat(*Q[i[-1]][:2])
        for m in i[2:] if len(i) > 2 else i: Q[m][2] += base+min(.35*h, .006*lift)
        stand[k] = base
    under = float(np.mean(list(stand.values()))) if stand else flat(*middle)
    fronts = [stand[k] for k in feet if rest[where[k][-1]][1] < centre[1]] or [under]
    hinds = [stand[k] for k in feet if rest[where[k][-1]][1] >= centre[1]] or [under]
    long = max(.3*h, abs(np.mean([rest[where[k][-1]][1] for k in feet if rest[where[k][-1]][1] < centre[1]] or [0])-np.mean([rest[where[k][-1]][1] for k in feet if rest[where[k][-1]][1] >= centre[1]] or [h])))
    tilt = atan2(np.mean(hinds)-np.mean(fronts), long)     # uphill the nose goes up

    low = level(down, t, soft*1.5)
    belly = min([centre[2]]+[rest[m][2]-parts["trunk"]["r"][j].max() for j, m in enumerate(where.get("trunk", ()))][1:-1])
    hips = np.array([0., max((rest[where[k][0]][1] for k in feet), default=centre[1]), centre[2]])
    breath = .012*sin(2*pi*t*min(2.6, .35/h**.6))

    def bow(p, much):
        """The front of the body goes down in the shoulders, and all of it when it ducks."""
        p = p-[0, 0, .82*belly*flatly]
        q = p.copy(); y0 = hips[1]-gone; d = q[1]-y0
        R = rot("x", much)
        q[1:] = np.array([y0, hips[2]])+(R @ np.array([0, d, q[2]-hips[2]]))[1:]
        return q

    def frame(much):
        """Everything but the legs for a bow of the body and a dip of the head."""
        lean, dip = much
        for k in parts:
            if k in feet: continue
            for m in where[k]:
                p = straight[m]
                tail = k == "tail" or rest[m][1] > hips[1]+.35*h and k not in face and k != "trunk"
                front = float(np.clip((hips[1]-rest[m][1])/max(long, EPS), 0, 1))
                p = p if tail else bow(p, lean+tilt)
                q, a = carry(p, shift=.05*front-(.10*(rest[m][1]-hips[1])/max(h, EPS)*.5 if tail else 0))
                g = flat(q[0], q[1]) if tail else under
                if tail: g = under+(g-under)*float(np.clip((rest[m][1]-hips[1])/h, 0, 1))
                q[2] += g
                if tail: q[2] = max(q[2], flat(q[0], q[1])+parts[k]["r"][m-where[k][0]].min()*.95)
                Q[m], H[m] = q, a @ rot("x", (lean+tilt)*(0 if tail else 1))
        if not face: return
        # The neck and the head: turned towards what it looks at, or down to the ground
        root = where[neck][0] if neck else where["head"][0]
        base_q, base_r = Q[root].copy(), H[root].copy()
        yaw, pitch, roll = nod
        yaw_, pitch_ = yaw*(1-.75*low), pitch*(1-low)+dip+.22*flatly*(1-low)*(0 if look and any(p is not None for _, p in look) else 1)
        chain = list(where[neck]) if neck else []
        at, R = base_q, base_r
        for j, m in enumerate(chain):
            share = (j+1)/(len(chain)+1)
            if j: at = at+R @ (rest[m]-rest[chain[j-1]])
            Q[m] = at
            R = base_r @ rot("z", yaw_*share) @ rot("x", pitch_*share) @ rot("y", roll*share)
            H[m] = R
        last = chain[-1] if chain else root
        R = base_r @ rot("z", yaw_) @ rot("x", pitch_) @ rot("y", roll)
        for k in face:
            back = R
            if k.split("_")[0] == "ear":                  # laid back when it ducks
                back = R @ rot("x", -1.05*flatly) @ rot("y", (.35 if k.endswith("l") else -.35)*flatly)
            first = where[k][0]
            for m in where[k]: Q[m], H[m] = Q[last]+R @ (rest[first]-rest[last])+back @ (rest[m]-rest[first]), back
        for k in parts:
            if k.split("_")[0].rstrip("0123456789") not in ON_NECK or not chain: continue
            for m in where[k]:
                j = min([root]+chain, key=lambda c: np.linalg.norm(rest[c]-rest[m]))
                Q[m], H[m] = Q[j]+H[j] @ (rest[m]-rest[j]), H[j]

    # What it looks at, seen from where its head is now
    nod = (0., 0., 0.)
    frame((0., 0.))
    head = where["head"][min(1, len(where["head"])-1)] if "head" in parts else where[neck][0] if neck else 0
    snout = min((m for k in face for m in where[k] if k.split("_")[0].rstrip("0123456789") in ("nose", "muzzle", "head", "beak")), key=lambda m: rest[m][1], default=head)
    if look:
        body = H[where[neck][0] if neck else head]
        def aim(target):
            if target is None: return np.zeros(2)
            d = body.T @ (np.asarray(target, float)-Q[head])
            # Rest looks along the snout, a little down
            return np.array([np.clip(atan2(d[0], -d[1]), -1.9, 1.9), np.clip(atan2(d[2], np.hypot(d[0], d[1])), -1.0, 1.0)])
        now = aim(look[0][1]) if look[0][0] <= 0 else np.zeros(2)
        for at, target in look if look[0][0] > 0 else look[1:]:
            u = float(ease((t-at)/soft+.5))
            if u > 0: now = now+(aim(target)-now)*u
        nod = (-now[0] if False else now[0], -now[1], .12*now[0])
    still = 1-min(1, abs(np.gradient(np.interp([t-.03, t, t+.03], keys, road(way)[2]))[1])/.03/(4*h))
    sniff = how["sniff"]*still*(.35+.65*(sin(t*1.7+1)*.5+.5))
    nod = (nod[0]+.03*sniff*sin(t*3.1), nod[1]+radians(2.2)*sniff*sin(2*pi*t*min(7.5, .62/h**.8)), nod[2]+.05*sniff*sin(t*2.3+2))
    laps = max((float(ease((t-a)/.2)*ease((b-t)/.2)) for a, b in lick), default=0.)      # room for the tongue
    lean = dip = 0.
    if low > .001 and face:                                # as far down as the ground is
        def gap(u):
            frame((u*.24, u*1.35)); return Q[snout][2]-flat(*Q[snout][:2])-.12*parts[names[snout]]["r"].max()-.0035*size-laps*.11*h
        a, b = 0., 1.
        if gap(1.) < 0:
            for _ in range(12):
                m = (a+b)/2
                a, b = (m, b) if gap(m) > 0 else (a, m)
        lean, dip = .24*b*low, 1.35*b*low
    frame((lean, dip))

    # Each leg goes from the body, where that is now, to its foot, and bends in the knee as its own bones do
    for k in order:
        i, r = where[k], parts[k]
        front = float(np.clip((hips[1]-rest[i[0]][1])/max(long, EPS), 0, 1))
        p, a = carry(bow(straight[i[0]], lean+tilt), shift=.05*front)
        p[2] += under
        Q[i[0]], H[i[0]] = p, a
        if len(i) >= 4 or len(i) == 3:
            la, lb = r["length"][:2]
            d = Q[i[2]]-Q[i[0]]
            Q[i[0]] = Q[i[0]]+unit(d)*max(0, np.linalg.norm(d)-.997*(la+lb))
            Q[i[1]] = hinge(Q[i[0]], Q[i[2]], a @ (rest[i[1]]-.5*(rest[i[0]]+rest[i[2]])), la, lb)
            H[i[1]] = a
    if "tongue" in parts:                                  # in and out about six times a second
        i = where["tongue"]
        out = 0.
        for a, b in lick: out = max(out, float(ease((t-a)/.12)*ease((b-t)/.12))*(.5-.5*cos(2*pi*t*min(6.2, .5/h**.8))))
        R, root = H[i[0]], Q[i[0]].copy()
        for j, m in enumerate(i):
            u = j/(len(i)-1)
            # Forward out of the mouth and then down onto what it licks
            Q[m] = root+R @ ((rest[m]-rest[i[0]])*(1+1.5*out*u)+np.array([0, 0, -.13*h*out*u**1.6]))
    force = float(np.linalg.norm(blow))
    bend = 1-np.exp(-force/9)
    if force > .05:
        gust = np.array([*blow, 0.])/force
        for k in parts:
            kind = k.split("_")[0].rstrip("0123456789")
            give = dict(ear=.42, whisker=.75, bristle=.75, tail=.10, mane=.5, forelock=.6).get(kind, 0)
            i = where[k]
            if not give or len(i) < 2: continue
            long_ = parts[k]["length"].sum()
            for j, m in enumerate(i):
                u = (j/(len(i)-1))**1.4
                shake = sin(2*pi*(7+3*(hash_of(k) % 5)/5)*t+hash_of(k)+2.2*j)
                Q[m] = Q[m]+gust*(give*long_*bend*u*(1+.3*shake))+np.array([0, 0, 1.])*(.25*give*long_*bend*u*shake*(kind != "tail"))
    # The joints follow their bones
    M = np.empty((n, 3, 3))
    for k in parts:
        i = where[k]
        rigid = k in face and k != "tongue"
        for j, m in enumerate(i):
            a, b = i[max(0, j-1)], i[min(len(i)-1, j+1)]
            M[m] = H[m] if rigid or a == b or k in feet and j == len(i)-1 else least(H[m] @ (rest[b]-rest[a]), Q[b]-Q[a]) @ H[m]
        if k == "trunk":
            for m in i: M[m] = M[m] @ np.diag([1+breath, 1, 1+.7*breath])
    if size != 1:                                          # grown or small as a whole, round the place where it stands
        mid = np.array([*middle, under])
        Q, M = mid+(Q-mid)*size, M*size
    bones = np.concatenate((M, (Q-np.einsum("nij,nj->ni", M, rest))[:, :, None]), 2).astype("f4")
    # The same bones once more for the ends of the hairs, moved a little by the wind: waves run over the back
    L = hair*size
    ends = bones.copy()
    ends[:, :, 3] += L*(.10*sin(2.1*t)*np.sin(40*Q[:, :1]+t))*np.array([0, 0, 1], "f4")
    if force > .05:
        wave = np.sin(2*pi*(5+.45*min(force, 20))*t-(Q @ gust)*(1.1/max(.25*h, .01))+7*Q[:, 0]/h*.3)
        ends[:, :, 3] += (gust*(L*bend*(.95+.38*wave[:, None]))+np.array([0, 0, 1.])*(L*bend*(.26*wave[:, None]-.1))).astype("f4")
    return np.concatenate((bones, ends)), dict(names=names, rest=rest, where=where, at=Q, turned=M, h=h)


def hash_of(word): return sum((i+3)*ord(c) for i, c in enumerate(word)) % 97


def blown(wind, t):
    """The wind of a moment, from keys or as one for all the time."""
    if wind is None or not len(wind): return np.zeros(2)
    if isinstance(wind[0], (int, float, np.number)): return np.asarray(wind[:2], float)
    out = np.asarray(wind[0][1], float)[:2]
    for at, v in wind[1:]: out = out+(np.asarray(v, float)[:2]-out)*float(ease((t-at)/.22+.5))
    return out


coats = {}


def loose(mesh, count):
    """Every hair hangs on the bones where it is rooted. Here its end gets bones of its own, so that the wind can take it."""
    held = coats.get(id(mesh.rest))
    if held and held[0] is mesh.rest: return held[1:]
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    p, skin = np.asarray(mesh.rest.positions, float), np.asarray(mesh.skin)
    f = np.asarray(mesh.rest.corners).reshape(-1, 3).astype(np.int64)
    e = np.concatenate((f[:, :2], f[:, 1:]))
    _, own = connected_components(coo_matrix((np.ones(len(e), "i1"), (e[:, 0], e[:, 1])), shape=(len(p),)*2), directed=False)
    many = np.bincount(own)
    hair = (many[own] < 60) & (many[own] > 2)
    out, long = skin, 0.
    if hair.any() and (~hair).any():
        from scipy.spatial import cKDTree
        high = np.zeros(len(p)); high[hair] = cKDTree(p[~hair]).query(p[hair])[0]
        k = np.flatnonzero(hair)
        order = k[np.argsort(own[k], kind="stable")]
        cut = np.flatnonzero(np.r_[True, np.diff(own[order]) > 0])
        base = order[np.minimum.reduceat(np.arange(len(order)), cut)]
        lo, hi = np.minimum.reduceat(p[order], cut), np.maximum.reduceat(p[order], cut)
        span = np.linalg.norm(hi-lo, axis=1)               # how long each hair is
        each = np.repeat(np.arange(len(cut)), np.diff(np.r_[cut, len(order)]))
        # How far up a hair a point is: its distance from the end that lies nearest to the skin
        nearest = np.minimum.reduceat(high[order], cut)
        foot = np.zeros((len(cut), 3)); at_foot = high[order] <= nearest[each]+1e-9
        foot[each[at_foot]] = p[order][at_foot]
        up = np.linalg.norm(p[order]-foot[each], axis=1)/np.maximum(span[each], EPS)
        long = float(np.median(span))
        share = np.clip(up, 0, 1)**1.5*np.clip(span[each]/max(long, EPS), .2, 1.8)/1.8
        out = skin.copy().astype(np.int64)
        w = out[order, 4:].astype(float); b = out[order, :4]
        rank = np.argsort(-w, 1)[:, :2]
        b2, w2 = np.take_along_axis(b, rank, 1), np.take_along_axis(w, rank, 1)
        w2 = w2/np.maximum(w2.sum(1, keepdims=True), EPS)
        out[order, :4] = np.c_[b2, b2+count]
        out[order, 4:] = np.rint(np.c_[w2*(1-share[:, None]), w2*share[:, None]]*65535)
        out = out.astype(skin.dtype)
        long *= 1.8
    if len(coats) > 24: coats.clear()
    coats[id(mesh.rest)] = mesh.rest, out, long
    return out, long


def bent(mesh, text, t, how, keep):
    """The mesh of a frame with other bones in it. The body itself and its fur stay as they were made once."""
    from studio.model import Moved, bent as reach_of
    skin, hair = loose(mesh, len(mesh.bones))
    bones, told = posed(mesh, text, t, how, hair)
    n = len(told["rest"])
    reach = np.repeat(told["at"], 6, 0)+np.tile(np.vstack((np.eye(3), -np.eye(3))), (n, 1))*.35*told["h"]*how["size"]
    out = Moved(mesh.rest, skin, bones, None, [], reach.astype("f4"))
    for k, v in vars(mesh).items():
        if k not in ("rest", "skin", "bones", "shapes", "amounts", "positions", "corners") and k not in vars(out): setattr(out, k, v)
    eyes = {}
    first = np.asarray(mesh.skin[:, 0])
    for k, i in told["where"].items():
        if k.split("_")[0] != "eye": continue
        some = np.isin(first, list(i))
        if not some.any(): continue
        p = np.asarray(mesh.rest.positions)[some]
        lo, hi = np.quantile(p, .02, 0), np.quantile(p, .98, 0)
        eyes[k] = (lo+hi)/2, float(np.max(hi-lo))/2, i[-1]
    keep.update(told, eyes={k: (bones[m][:, :3] @ c+bones[m][:, 3], r*how["size"], bones[m][:, :3]) for k, (c, r, m) in eyes.items()})
    return out


def animal(self, like="rat", *, name=None, way, turn=(), look=(), down=(), lick=(), duck=(), wind=None, glow=(), eyes="#ff1a08", ground=None, size=1, sniff=1, shadow=True, tag=0, **how):
    spec = dict(KINDS[like]) if isinstance(like, str) and like in KINDS else dict(like=like) if isinstance(like, str) else {**KINDS.get(like.get("like"), {}), **{k: v for k, v in like.items() if not (k == "like" and v in KINDS)}}
    way = tuple(tuple(map(float, k)) for k in ([way] if np.ndim(way) == 1 else way))
    if any(b[0] < a[0] for a, b in zip(way, way[1:])): raise ValueError("Give the places of the way in the order of their seconds")
    lick = [lick] if len(lick) and np.ndim(lick[0]) == 0 else list(lick)
    text = json.dumps(spec)
    if np.isscalar(ground): z = float(ground); ground = lambda x, y: z
    one = self.person(rig=spec, do=deeds(way), pos=(0, 0, 0), heading=0, name=name, shadow=shadow, tag=tag, **how)
    look = [tuple(k) for k in look]
    told = dict(way=way, turn=tuple(map(tuple, turn)) or around(way, look, 0), look=look, down=tuple(map(tuple, down)), lick=lick, ground=ground, size=size, sniff=sniff, duck=tuple(map(tuple, duck)),
                wind=wind if wind is not None else tuple(np.asarray(getattr(self.scene, "wind", (0, 0)), float)[:2]))
    keep, t = {}, self.t
    # Its joints are asked for right away, because the eyes and whoever wants to hold it need them
    one.mesh = bent(one.mesh.made() if hasattr(type(one.mesh), "made") else one.mesh, text, t, told, keep)
    if name in getattr(self, "meshes", {}): self.meshes[name] = one.mesh
    one.joints = {k: keep["at"][i[-1]] for k, i in keep["where"].items()}
    much = level(tuple(map(tuple, glow)), t, .3) if len(glow) else 0.
    if much > .01:
        for k, (at, r, R) in keep["eyes"].items():
            self.add("sphere", eyes, tuple(map(float, at)), float(r*1.012), emission=float(much), shadow=False, name=f"{name or 'animal'}.glow {k[-1]}")
    return one


def ready(stage):
    if not hasattr(stage, "animal"): stage.animal = animal
