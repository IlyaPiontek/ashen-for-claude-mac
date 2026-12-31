"""B17. Twelve seconds on the track bed of an abandoned subway tunnel, seen by someone who cannot move."""
from functools import cache
from math import cos, exp, floor, pi, sin, tau

import numpy as np
from ashen_core import Mesh, prism, triangles
from studio.swarm import turns

DURATION = 12
ASPECT = "wide"

# ------------------------------------------------------------------ the clock
ARRIVE, CLEAR = 4.3, 9.0                      # the front reaches the lens, the last car leaves it
CARS, CAR, GAP = 5, 15.8, 1.0
LENGTH = CARS*CAR+(CARS-1)*GAP
DROPS = (.75, 1.7, 2.75, 11.0)                # when blood lands in the pool
FALL = .94                                  # seconds each drop is in the air
POOL = np.array([0., .68, .006])
GAUGE = .72
EYE = np.array([0., 0., .27])


def smooth(a, b, x):
    x = np.clip((x-a)/(b-a), 0, 1)
    return x*x*(3-2*x)


def still(t):
    """A 1/1200 s shutter: nothing moves while one picture is exposed."""
    return max(0., floor(t*60+.5)/60)                # whole exposures at 30 and at 60 pictures a second


def chance(*k):
    x = sin(sum((i+1)*12.9898*v for i, v in enumerate(k))+4.137)*43758.5453
    return x-floor(x)


KEYS = np.array([[1.9, 96], [2.3, 74], [3., 33], [3.5, 14], [3.9, 6.2], [4.3, 0], [5., -11.5], [6.5, -37.5],
                 [8., -65], [9., -LENGTH], [10.2, -LENGTH-25], [12., -LENGTH-70]])


def _slopes():
    x, y = KEYS.T
    d = np.diff(y)/np.diff(x)
    m = np.r_[d[0], 2*d[:-1]*d[1:]/(d[:-1]+d[1:]), d[-1]]
    return x, y, m


def train_at(t, k=_slopes()):
    x, y, m = k
    i = int(np.clip(np.searchsorted(x, t)-1, 0, len(x)-2))
    h = x[i+1]-x[i]
    u = np.clip((t-x[i])/h, 0, 1)
    return float((1+2*u)*(1-u)**2*y[i]+u*(1-u)**2*h*m[i]+u*u*(3-2*u)*y[i+1]+u*u*(u-1)*h*m[i+1])


def flick(t, seed, rate=22, bad=.25):
    """A tube that is about to give up."""
    k = floor(t*rate)
    slow = chance(floor(t*3.1), seed)
    if chance(k, seed) < bad*(1.7 if slow > .55 else .35): return .08+.3*chance(k, seed+5)
    return .82+.18*chance(k, seed+9)


def ceiling(k, t):
    """The row dies from far to near. The nearest one is the last."""
    if k:
        off = .45+(LIGHTS-1-k)*.155
        if t > off: return 0.
        return flick(t, k, 26, .9) if t > off-.16 else .95+.05*chance(floor(t*20), k)
    if t < 4.4: return flick(t, 3, 24, .12+.3*smooth(2.2, 4, t))
    if t < 10.55: return 0.
    if t > 11.86: return 0.
    if t > 11.55: return flick(t, 8, 30, 1.)*.8
    return .85*smooth(10.55, 10.7, t)*flick(t, 6, 20, .2)


def fluorescent(t):
    if t < 8.93: return flick(t, 1, 24, .28)
    if t < 10.75 or t > 11.45: return 0.
    return .42*flick(t, 2, 24, .6)


def wind(t):
    return float(smooth(2.5, 4., t)*(1-smooth(8.9, 9.5, t)))


def red(t):
    if t < 8.96: return 0.
    return float(smooth(8.96, 9.03, t)*(1-smooth(9.75, 10.35, t)))


# ------------------------------------------------------------------ making shapes
def noise(x, y, z=0., seed=0):
    x, y, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float), np.asarray(z, float))
    a, b, c = np.floor(x), np.floor(y), np.floor(z)
    f, g, h = x-a, y-b, z-c
    f, g, h = f*f*(3-2*f), g*g*(3-2*g), h*h*(3-2*h)

    def at(i, j, k):
        v = np.sin((a+i)*127.1+(b+j)*311.7+(c+k)*74.7+seed*19.19)*43758.5453
        return v-np.floor(v)
    low = (at(0, 0, 0)*(1-f)+at(1, 0, 0)*f)*(1-g)+(at(0, 1, 0)*(1-f)+at(1, 1, 0)*f)*g
    high = (at(0, 0, 1)*(1-f)+at(1, 0, 1)*f)*(1-g)+(at(0, 1, 1)*(1-f)+at(1, 1, 1)*f)*g
    return low*(1-h)+high*h


def fbm(x, y, z=0., seed=0, n=4):
    return sum(noise(np.asarray(x)*2.03**i, np.asarray(y)*2.03**i, np.asarray(z)*2.03**i, seed+i)*.5**i for i in range(n))/(2-.5**(n-1))


def sheet(P, wrap=False, crisp=False):
    """A mesh from a grid of points. Its front is (along the second axis) x (along the first)."""
    m, n = P.shape[:2]
    if wrap:
        P = np.concatenate([P, P[:, :1]], 1); n += 1
    du = np.gradient(P, axis=0)
    dv = np.gradient(P, axis=1)
    if wrap: dv[:, 0] = dv[:, -1] = (P[:, 1]-P[:, -2])/2
    N = np.cross(dv, du)
    N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-12)
    i, j = np.meshgrid(np.arange(m-1), np.arange(n-1), indexing="ij")
    a, b, c, d = i*n+j, i*n+j+1, (i+1)*n+j+1, (i+1)*n+j
    F = np.stack([a, b, c, a, c, d], -1).reshape(-1, 3)
    V, N = P.reshape(-1, 3), N.reshape(-1, 3)
    if crisp: return clean(V[F])
    good = np.linalg.norm(N[F], axis=-1).min(1) > .5
    F = F[good].ravel()
    return Mesh(V[F], N[F])


def clean(T):
    """Flat triangles without the ones that have no area."""
    N = np.cross(T[:, 1]-T[:, 0], T[:, 2]-T[:, 0])
    L = np.linalg.norm(N, axis=1)
    ok = L > 1e-9
    return Mesh(T[ok].reshape(-1, 3), np.repeat(N[ok]/L[ok, None], 3, 0))


def spline(points, n):
    P = np.asarray(points, float)
    P = np.vstack([2*P[0]-P[1], P, 2*P[-1]-P[-2]])
    s = np.linspace(0, len(P)-3-1e-9, n)
    i = s.astype(int); u = (s-i)[:, None]
    a, b, c, d = P[i], P[i+1], P[i+2], P[i+3]
    return .5*(2*b+(c-a)*u+(2*a-5*b+4*c-d)*u*u+(3*b-a-3*c+d)*u**3)


def tube(path, r, sides=8):
    path = np.asarray(path, float)
    T = np.gradient(path, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    up = np.array([0, 0, 1.]) if abs(T[0, 2]) < .8 else np.array([1., 0, 0])
    N = np.zeros_like(T)
    for i in range(len(T)):
        up = up-T[i]*(up@T[i]); up /= np.linalg.norm(up); N[i] = up
    B = np.cross(T, N)
    a = np.arange(sides)*tau/sides
    r = np.broadcast_to(np.asarray(r, float), len(path))[:, None, None]
    return sheet(path[:, None]+r*(np.cos(a)[None, :, None]*N[:, None]+np.sin(a)[None, :, None]*B[:, None]), wrap=True)


def ball(center, radii, n=14, rough=0., seed=0):
    th = np.linspace(.02, pi-.02, n)[:, None]; ph = np.arange(2*n)*tau/(2*n)
    D = np.stack([np.sin(th)*np.cos(ph), np.sin(th)*np.sin(ph), np.cos(th)*np.ones_like(ph)], -1)
    k = 1+rough*(fbm(D[..., 0]*3+7, D[..., 1]*3, D[..., 2]*3, seed)-.5)
    return flip(sheet(np.asarray(center)+D*k[..., None]*radii, wrap=True), center)


def flip(mesh, center):
    """Turn a closed shape so that its front is outside."""
    p, n = mesh.positions, mesh.normals
    if ((p-np.asarray(center, "f4"))*n).sum() > 0: return mesh
    return Mesh(p.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3), -n.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3))


_CUBE = prism([(-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5)], 1)


def block(center, size, rot=None):
    p, n = _CUBE.positions*np.asarray(size, "f4"), _CUBE.normals
    if rot is not None: p, n = p@np.asarray(rot).T, n@np.asarray(rot).T
    return Mesh(p+np.asarray(center, "f4"), n)


def wheel(profile, axis_center, sides=40):
    """Revolve (radius, x) round an axle along x."""
    pr = np.asarray(profile, float); a = np.arange(sides)*tau/sides
    P = np.stack([pr[:, 1:2]*np.ones(sides), pr[:, :1]*np.cos(a), pr[:, :1]*np.sin(a)], -1)
    T = sheet(P, wrap=True, crisp=True)
    return Mesh(T.positions+np.asarray(axis_center, "f4"), T.normals)


def join(*meshes):
    return Mesh(np.concatenate([m.positions for m in meshes]), np.concatenate([m.normals for m in meshes]))


def moved(mesh, by):
    return Mesh(mesh.positions+np.asarray(by, "f4"), mesh.normals)


def freeze(mesh):
    mesh.positions.flags.writeable = mesh.normals.flags.writeable = False
    return mesh


def rx(d): c, s = cos(d*pi/180), sin(d*pi/180); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def ry(d): c, s = cos(d*pi/180), sin(d*pi/180); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rz(d): c, s = cos(d*pi/180), sin(d*pi/180); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


# ------------------------------------------------------------------ the tunnel
RNG = np.random.default_rng(17)
LIGHTS = 12
LAMP_Y = 9.6+np.arange(LIGHTS)*5.6


def _shell():
    wall = np.linspace(-.25, 3.0, 34)
    a = np.linspace(0, pi, 46)[1:-1]
    arch = np.c_[2.35*np.sign(np.cos(a))*np.abs(np.cos(a))**.55, 3.0+.95*np.sin(a)**.7]
    prof = np.vstack([np.c_[2.35+0*wall, wall], arch, np.c_[-2.35+0*wall, wall[::-1]]])
    y = np.r_[np.arange(-14, 0, .5), np.arange(0, 14, .09), np.arange(14, 40, .4), np.arange(40, 131, 2.)]
    P = np.stack([np.broadcast_to(prof[:, 0], (len(y), len(prof))), np.broadcast_to(y[:, None], (len(y), len(prof))),
                  np.broadcast_to(prof[:, 1], (len(y), len(prof)))], -1).copy()
    g = fbm(P[..., 0]*1.7+P[..., 2]*1.7, P[..., 1]*1.7, P[..., 2]*1.3, 3, 5)
    pit = smooth(.60, .74, fbm(P[..., 1]*1.1+9, P[..., 2]*1.5, P[..., 0]*.3, 8, 4))       # where the face has fallen off
    inward = np.stack([-P[..., 0], 0*g, 1.6-P[..., 2]], -1)
    inward /= np.linalg.norm(inward, axis=-1, keepdims=True)
    return freeze(sheet(P+inward*((g-.5)*.07-pit*.055)[..., None]))


def _ribs():
    a = np.linspace(0, pi, 30)
    x = np.r_[2.36, 2.36*np.sign(np.cos(a))*np.abs(np.cos(a))**.55, -2.36]
    z = np.r_[-.2, 3.0+.96*np.sin(a)**.7, -.2]
    inner = np.c_[x*.945, np.where(z > 3, z-.13, z)]
    outer = np.c_[x, z]
    w = .17
    rows = [np.c_[outer[:, 0], 0*x-w, outer[:, 1]], np.c_[inner[:, 0], 0*x-w, inner[:, 1]],
            np.c_[inner[:, 0], 0*x+w, inner[:, 1]], np.c_[outer[:, 0], 0*x+w, outer[:, 1]]]
    return freeze(sheet(np.stack(rows), crisp=True))


def _bed():
    y = np.r_[np.arange(-8, 6, .12), np.arange(6, 30, .3), np.arange(30, 131, 2.)]; x = np.linspace(-2.4, 2.4, 60)
    X, Y = np.meshgrid(x, y)
    Z = -.085+.05*(fbm(X*6, Y*6, 0, 4)-.5)+np.where(Y > 22, .05, 0)
    return freeze(sheet(np.stack([X, Y, Z], -1)))


def _stone(seed, n=9, m=16):
    """A sphere cut by a dozen planes: crushed rock."""
    r = np.random.default_rng(seed)
    th = np.linspace(.03, pi-.03, n)[:, None]; ph = np.arange(m)*tau/m
    D = np.stack([np.sin(th)*np.cos(ph), np.sin(th)*np.sin(ph), np.cos(th)*np.ones_like(ph)], -1)
    N = r.normal(size=(13, 3)); N /= np.linalg.norm(N, axis=1, keepdims=True)
    h = r.uniform(.55, 1., 13)
    k = np.min(np.where(D@N.T > .05, h/np.maximum(D@N.T, .05), 9), -1)
    P = D*np.minimum(k, 1.25)[..., None]*[1.15, .95, .78]
    P += .035*(noise(P[..., 0]*5, P[..., 1]*5, P[..., 2]*5, seed)[..., None]-.5)
    return freeze(flip(sheet(P, wrap=True, crisp=True), (0, 0, 0)))


STONES = [_stone(s) for s in range(40, 46)]
PEBBLES = [_stone(s, 6, 9) for s in range(40, 46)]                                  # the same rocks for farther off
TIES = .68+.66*np.arange(-3, 90)


def _ballast():
    r = np.random.default_rng(5)
    out = []
    for n, y0, y1, big, small in ((6400, .16, 4.4, .052, .026), (6500, 4.4, 13, .062, .036), (4200, 13, 30, .085, .05)):
        x = r.uniform(-1.72, 2.3, n); y = r.uniform(y0, y1, n)
        size = small+(big-small)*r.random(n)**1.8
        near = np.abs(y[:, None]-TIES).min(1)
        tie = (near < .118+size*.45) & (np.abs(x) < 1.32)
        rail = np.abs(np.abs(x)-GAUGE) < .075+size*.6
        keep = ~tie & ~rail
        z = -.045+r.uniform(-.03, .022, n)-.018*smooth(.0, .5, np.abs(x))*0
        out.append(np.c_[x, y, z, size][keep])
    # some that lie on the wood
    n = 130
    k = r.integers(3, 40, n)
    x = r.uniform(-1.25, 1.25, n); y = TIES[k]+r.uniform(-.09, .09, n); size = r.uniform(.010, .026, n)
    ok = (np.abs(np.abs(x)-GAUGE) > .13) & ~((np.abs(x) < .27) & (k == 3))
    out.append(np.c_[x, y, size*.55, size][ok])
    P = np.vstack(out)
    turn = turns(r.normal(size=(len(P), 3)), r.uniform(0, tau, len(P)))
    tone = r.uniform(.05, .17, len(P))[:, None]*np.where(r.random((len(P), 1)) < .2, [[1.12, .98, .82]], [[.97, 1., .98]])
    kind = r.integers(0, len(STONES), len(P))
    out = []
    for name, shapes, here in (("near", STONES, P[:, 1] < 2.2), ("far", PEBBLES, P[:, 1] >= 2.2)):
        for k, shape in enumerate(shapes):
            q = here & (kind == k)
            out.append((f"ballast.{name}{k}", shape, freeze_all(P[q, :3]), freeze_all(turn[q]), freeze_all(P[q, 3]), freeze_all(tone[q])))
    return out


def freeze_all(a):
    a = np.array(a); a.flags.writeable = False
    return a


def _tie(seed, nx=420, bow=0., ny=44):
    """A creosoted beam, split along its grain. The bow is what the edge of an ultra-wide lens does to a straight line."""
    x = np.linspace(-1.32, 1.32, nx)
    prof = np.array([[-.125, -.18], [-.125, -.10], [-.124, -.03], [-.119, -.008]]+[[v, 0] for v in np.linspace(-.108, .108, ny)]+
                    [[.119, -.008], [.124, -.03], [.125, -.10], [.125, -.18]])
    X = np.broadcast_to(x[:, None], (nx, len(prof))); Y = np.broadcast_to(prof[:, 0], X.shape); Z = np.broadcast_to(prof[:, 1], X.shape)
    grain = fbm(X*2.2+seed, Y*60+.8*noise(X*3, Y*4, 0, seed), 0, seed, 3)
    split = smooth(.70, .86, noise(X*1.4+seed*3, Y*34+1.6*noise(X*2.2, 0*Y, 0, seed+2), 0, seed+4))
    worn = smooth(.55, .75, fbm(X*5, Y*9, 0, seed+7))
    calm = 1-.85*np.exp(-((X/.16)**2+(Y/.085)**2)**2)
    top = (Z > -.02)
    Zn = Z+top*(.006*(grain-.5)-.013*split-.007*worn)*calm
    Yn = Y+(~top)*.012*(fbm(X*6, Z*20, 0, seed+9)-.5)*np.sign(-Y)
    Yb = Yn+bow*X**2
    P = np.stack([X, Yb, Zn], -1)
    ends = [block((s*1.319, bow*1.74, -.095), (.004, .24, .165)) for s in (-1, 1)]
    return freeze(flip_up(join(sheet(P[:, ::-1]), *ends)))


def flip_up(mesh):
    up = mesh.normals[np.abs(mesh.normals[:, 2]) > .7, 2].sum()
    if up > 0: return mesh
    return Mesh(mesh.positions.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3), -mesh.normals.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3))


def _rail():
    half = [(.066, 0), (.066, .010), (.022, .024), (.009, .034), (.009, .108), (.030, .120), (.034, .128), (.034, .142), (.029, .150), (.018, .1535), (0, .1545)]
    prof = np.array(half+[(-x, z) for x, z in half[-2::-1]])[::-1]
    y = np.r_[np.arange(-10, 6, .25), np.arange(6, 131, 5.)]
    P = np.stack([np.broadcast_to(prof[:, 0], (len(y), len(prof))), np.broadcast_to(y[:, None], (len(y), len(prof))), np.broadcast_to(prof[:, 1]+.014, (len(y), len(prof)))], -1)
    return freeze(sheet(P, crisp=True))


def _clip():
    """A spring clip, a bolt and its plate, on the inside and the outside of a rail."""
    out = [block((0, 0, .008), (.30, .17, .014))]
    for s in (-1, 1):
        out.append(tube(spline([(s*.13, -.05, .02), (s*.10, -.055, .05), (s*.055, -.02, .038), (s*.06, .02, .038), (s*.10, .05, .055), (s*.135, .035, .035), (s*.12, 0, .022)], 26), .0085, 7))
        out.append(wheel_z((s*.118, -.02, .014), .017, .022, 6))
        out.append(wheel_z((s*.118, -.02, .034), .009, .014, 10))
    return freeze(join(*out))


def wheel_z(c, r, h, sides):
    a = np.arange(sides)*tau/sides
    P = np.stack([np.stack([q*np.cos(a), q*np.sin(a), 0*a+z], -1) for q, z in ((r, 0), (r, h), (r*.02, h))])
    m = sheet(P, wrap=True, crisp=True)
    return moved(flip(m, (0, 0, h/3)), c)


def _ropes():
    """Two steel ropes laid from strands, up to where strands can no longer be told apart."""
    roads = ([(.80, -.05), (.60, .30), (.45, .62), (.40, 1.0), (.50, 1.7), (.38, 2.7), (.47, 4.2), (.36, 6.5), (.42, 10), (.33, 17), (.36, 40)],
             [(.98, .05), (.70, .33), (.53, .60), (.50, .92), (.37, 1.6), (.49, 2.5), (.36, 4.0), (.46, 6.2), (.35, 10), (.41, 17), (.33, 40)])
    out = []
    for k, road in enumerate(roads):
        c = spline(np.c_[np.array(road), np.zeros(len(road))], 5000)
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]
        near = np.arange(0, 7, .011); far = np.linspace(7, s[-1], 260)
        def at(q):
            p = np.stack([np.interp(q, s, c[:, i]) for i in range(3)], -1)
            p[:, 2] = .026+.010*noise(p[:, 1]*2.4, k*7.)+.022*np.exp(-((p[:, 1]-1.32)/.12)**2)*k
            return p
        p = at(near)
        T = np.gradient(p, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
        N = np.cross(T, [0, 0, 1.]); N /= np.linalg.norm(N, axis=1, keepdims=True); B = np.cross(T, N)
        for j in range(6):
            a = near*tau/.115+j*tau/6
            out.append(tube(p+.0105*(np.cos(a)[:, None]*N+np.sin(a)[:, None]*B), .0062, 6))
        out.append(tube(at(far), .0155, 7))
    return freeze(join(*out))


def _wires():
    """What hangs along the walls like veins."""
    r = np.random.default_rng(9)
    y = np.r_[np.arange(-3, 16, .16), np.arange(16, 100, 1.2)]
    out = []
    for side, z0, n in ((-1, 2.62, 7), (1, 2.58, 6)):
        for i in range(n):
            sag = .035+.10*r.random(); ph = r.uniform(-.1, .1)
            hang = np.abs(np.sin(pi*(y+ph)/2.4))**1.4
            z = z0-.052*i-sag*hang+.02*(noise(y*1.3, i*3., side)-.5)
            x = side*(2.17-.03*(i % 3)-.05*hang*r.random())
            out.append(tube(np.c_[x, y, z], .013+.012*r.random(), 7))
    for side, y0, z0, drop in ((-1, 4.7, 2.4, 1.0), (-1, 5.1, 2.4, 1.35), (1, 5.9, 2.35, 1.1), (1, 2.45, 2.3, .8), (-1, 7.4, 2.4, .9), (1, 8.4, 2.3, 1.3), (1, 6.3, 2.35, .7)):
        out.append(tube(spline([(side*2.12, y0, z0), (side*2.0, y0+.08, z0-drop*.5), (side*2.06, y0+.15, z0-drop), (side*2.13, y0+.42, z0-drop*.55), (side*2.12, y0+.6, z0)], 40), .012, 7))
    for y0, x0, l in ((6.2, -1.1, .55), (6.35, -1.02, .8), (11.8, .9, .7), (8.1, 1.35, .45)):                 # torn ends from the ceiling
        out.append(tube(spline([(x0, y0, 3.95), (x0+.03, y0, 3.8), (x0-.02, y0+.03, 3.9-l*.6), (x0+.05, y0+.05, 3.9-l)], 24), .011, 6))
    return freeze(join(*out))


def _pipes():
    out = []
    for x, z, r in ((2.17, .62, .085), (2.2, .86, .05), (2.2, 2.12, .042), (-2.2, 2.9, .06)):
        out.append(tube(np.c_[np.full(60, x), np.linspace(-3, 100, 60), np.full(60, z)], r, 14))
        for k in np.arange(1.3, 40, 3.1):
            a = np.arange(16)*tau/16
            P = np.stack([np.stack([x+q*np.cos(a), 0*a+k+d, z+q*np.sin(a)], -1) for q, d in ((r, -.035), (r*1.38, -.035), (r*1.38, .035), (r, .035))])
            out.append(flip(sheet(P, wrap=True, crisp=True), (x, k, z)))
    for k in np.arange(.2, 60, 2.4):
        for s in (-1, 1): out.append(block((s*2.26, k, 2.42), (.16, .04, .46)))
    return freeze(join(*out))


def _railing():
    out = []
    for y in np.arange(1.75, 34, 1.45):
        out += [tube(np.c_[[-1.74]*2, [y]*2, [.5, 1.5]], .021, 9), block((-1.74, y, .565), (.10, .10, .012))]
    for z in (1.5, 1.04):
        yy = np.linspace(1.75, 33.6, 120)
        out.append(tube(np.c_[-1.74+.012*(noise(yy*.7, z)-.5), yy, z-.02*noise(yy*.5, 3+z)], .021, 10))
    return freeze(join(*out))


SHELL, RIB, BED, BALLAST = _shell(), _ribs(), _bed(), _ballast()
TIE_NEAR, TIE_NEXT, TIE_FAR = _tie(1, 560, -.055), _tie(2, 300, -.016), [_tie(s, 40, 0., 12) for s in (3, 4, 5)]
RAIL, CLIP, ROPES, WIRES, PIPES, RAILING = _rail(), _clip(), _ropes(), _wires(), _pipes(), _railing()
WALK = freeze(sheet(np.stack([np.stack([np.full(130, x), np.linspace(1.1, 70, 130), z+.02*(fbm(np.linspace(0, 130, 130), x*9, z*5, 6)-.5)], -1)
                              for x, z in ((-1.655, -.2), (-1.65, .2), (-1.65, .53), (-1.665, .55), (-2.0, .552), (-2.4, .555))][::-1], 1), crisp=False))
WALK_END = block((-2.0, 1.1, .17), (.70, .02, .75))


def _washer(r, hole, h):
    a = np.arange(30)*tau/30
    P = np.stack([np.stack([q*np.cos(a), q*np.sin(a), 0*a+z], -1) for q, z in ((hole, 0), (r, 0), (r, h), (hole, h), (hole, 0))])
    return sheet(P, wrap=True, crisp=True)


def _litter():
    r = np.random.default_rng(23)
    out = []
    for x, y, z, ang, R in ((.235, .665, .005, 6, .021), (.262, .70, .006, -9, .016), (-.155, .60, .004, 4, .018), (.17, .765, .006, 12, .014), (-.43, .72, .006, 5, .02), (.33, .625, .012, 24, .019)):
        m = _washer(R, R*.45, .0035); q = rx(ang)@ry(ang*.7)
        out.append(Mesh(m.positions@q.T+np.array([x, y, z]), m.normals@q.T))
    for k in range(15):                                                            # bent offcuts and nails
        x, y = r.uniform(-.55, .6), r.uniform(.44, 1.25)
        if np.hypot(x/.2, (y-.68)/.12) < 1: continue
        l, w = r.uniform(.03, .085), r.uniform(.006, .022)
        u = np.linspace(-1, 1, 9); v = np.linspace(-1, 1, 3)
        U, V = np.meshgrid(u, v, indexing="ij")
        P = np.stack([U*l/2, V*w/2*(1-.4*noise(U*3, k)), .012*(U**2)*r.uniform(-1, 1.6)+.003*V], -1)@rz(r.uniform(0, 360)).T
        lift = .012 if abs(y-.68) < .12 else .018
        out += [sheet(P+[x, y, lift], crisp=True), flipped(sheet(P+[x, y, lift-.002], crisp=True))]
    for x, y, a in ((.30, .60, 35), (-.22, .765, -20), (.40, .735, 80)):
        d = rz(a)@np.array([.035, 0, 0])
        out.append(tube(np.array([[x, y, .006]-d, [x, y, .008]+d]), .0032, 7)); out.append(ball(np.array([x, y, .008])+d, (.006, .006, .006), 6))
    return freeze(join(*out))


def flipped(m):
    return Mesh(m.positions.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3), -m.normals.reshape(-1, 3, 3)[:, ::-1].reshape(-1, 3))


def _paper():
    u, v = np.meshgrid(np.linspace(-1, 1, 34), np.linspace(-1, 1, 26), indexing="ij")
    r = np.random.default_rng(3); h = 0*u
    for _ in range(17):                                                            # each fold is a crease in some direction
        a, c = r.uniform(0, tau), r.uniform(-.8, .8)
        h += r.uniform(-.3, .3)*np.abs(u*cos(a)+v*sin(a)-c)
    h -= h.min()
    P = np.stack([u*.088*(1-.12*h), v*.064*(1-.16*h), .062*h], -1)
    P[..., 0] += .012*(noise(u*3, v*3, 0, 2)-.5)
    m = sheet(P, crisp=True)
    return freeze(join(m, moved(flipped(m), (0, 0, -.0006))))


LITTER, PAPER = _litter(), _paper()
PUDDLE_A = np.arange(110)*tau/110
PUDDLE_R = np.r_[.012, np.linspace(.03, .9, 58), .94, .97, .99, 1.]
EDGE = 1+.10*np.sin(2*PUDDLE_A+.6)+.075*np.sin(3*PUDDLE_A+2.)+.05*np.sin(5*PUDDLE_A+.4)+.03*np.sin(9*PUDDLE_A)


def pool(t):
    X = PUDDLE_R[:, None]*EDGE*.155*np.cos(PUDDLE_A); Y = PUDDLE_R[:, None]*EDGE*.079*np.sin(PUDDLE_A)
    r = np.hypot(X, Y)
    h = 0*r
    for at in DROPS:
        q = t-at
        if q < 0 or q > 3: continue
        front = .115*q+.012
        h += .0030*exp(-1.25*q)*np.sin(125*(r-.115*q))*smooth(front+.02, front-.01, r)/(1+14*r)
        h -= .0045*np.exp(-(r/.013)**2)*exp(-q/.07)
        h += .017*np.exp(-(r/.0055)**2)*max(0., sin(pi*np.clip((q-.09)/.24, 0, 1)))
    shake = .00042*smooth(2.2, 3.9, t)*(1-smooth(8.8, 9.7, t))
    if shake > 1e-6:                                                               # the ground tells it before the ear does
        h += shake*(np.sin(330*X+31*t)*np.sin(290*Y+23*t)+np.sin(250*r-47*t))
    rim = PUDDLE_R[:, None]
    Z = .0042*(1-rim**10)+h*(1-rim**6)
    return sheet(np.stack([X, Y, Z], -1)[::-1], wrap=True)


def _runs():
    """Blood that found its way over the front edge of the tie and into the cracks."""
    out = []
    for x, y, l, w in ((-.062, .606, .045, .55), (.018, .603, .10, 1.), (.036, .604, .03, .6), (.101, .618, .02, .5)):
        p = spline([(x-.004, y+.012, .000), (x, y-.012, .000), (x+.003, y-.040, -.003), (x+.004, y-.052, -.02), (x+.003, y-.054, -.02-l)], 30)
        out.append(tube(p, w*np.r_[np.linspace(.008, .0045, 22), .0045, .005, .0055, .006, .0062, .0055, .004, .001], 9))
    return freeze(join(*out))


RUNS = _runs()
TEAR = freeze(flip(sheet(np.stack([np.stack([r*np.cos(PUDDLE_A[::5]), r*np.sin(PUDDLE_A[::5]), 0*PUDDLE_A[::5]+z], -1)
                                   for r, z in [(max(.012, sin(q)*(1-.42*(1-cos(q))/2*1.2)), -cos(q)*(1+.85*(q/pi)**3)) for q in np.linspace(.03, pi-.02, 22)]]), wrap=True), (0, 0, 0)))


# ------------------------------------------------------------------ the train
def _front():
    """The flat steel face. Its own y = 0 is the face, z is height over the ties."""
    out = [block((0, .04, 1.47), (2.84, .08, 1.06))]
    for a, b in ((-1.42, -1.22), (-.5, -.27), (.27, .5), (1.22, 1.42)): out.append(block(((a+b)/2, .04, 2.4), (b-a, .08, .8)))
    out.append(moved(prism([(-1.42, 2.8), (1.42, 2.8), (1.42, 3.2), (1.22, 3.44), (.75, 3.55), (-.75, 3.55), (-1.22, 3.44), (-1.42, 3.2)], .08), (0, .04, 0)))
    for z in np.arange(1.02, 1.12, .035): out.append(block((0, -.012, z), (2.8, .03, .016)))
    for s in (-1, 1):
        for z in np.arange(1.5, 1.72, .045)[:0]: out.append(block((s*.9, -.006, z), (.9, .014, .02)))
        out += [block((s*.40, -.012, 1.95), (.035, .03, 1.9)), block((s*1.40, -.01, 2.0), (.04, .05, 1.95))]
        out.append(tube(spline([(s*.50, 0, 1.25), (s*.50, -.06, 1.29), (s*.50, -.06, 1.9), (s*.50, 0, 1.94)], 24), .013, 8))
    out += [block((0, -.012, 2.90), (.80, .03, .03)), block((0, -.010, 1.72), (2.82, .022, .018)), block((0, -.010, 1.965), (2.82, .022, .018))]
    return freeze(join(*out))


def _face_iron():
    """What is black and greasy on the face: gaskets, buffer beam, coupler, hoses, wipers."""
    out = []
    for a, b in ((-1.22, -.5), (-.27, .27), (.5, 1.22)):
        w = b-a; c = (a+b)/2
        out += [block((c, -.004, 2.02), (w, .05, .04)), block((c, -.004, 2.78), (w, .05, .04)), block((a+.02, -.004, 2.4), (.04, .05, .8)), block((b-.02, -.004, 2.4), (.04, .05, .8))]
    out += [block((0, -.02, .93), (2.7, .22, .13)), block((0, -.10, .985), (2.6, .10, .018)), block((0, -.10, .945), (2.6, .10, .018)), block((0, -.10, .905), (2.6, .10, .018))]
    out += [block((0, -.22, .70), (.17, .5, .15)), block((0, -.47, .70), (.27, .12, .23)), block((.09, -.55, .70), (.07, .12, .19)), block((0, .0, .80), (.5, .08, .22))]
    for x, d in ((-.42, .30), (-.33, .36), (.36, .33), (.62, .24), (-.75, .25)):
        out.append(tube(spline([(x, -.08, .92), (x, -.20, .88), (x+.03, -.24, .92-d), (x+.10, -.18, .96-d), (x+.14, -.08, .90)], 28), .019, 8))
    for s in (-1, 1):
        out.append(tube(np.array([[s*.62, -.04, 2.08], [s*.98, -.045, 2.52]]), .009, 6))
        out.append(block((s*1.05, .02, .66), (.05, .06, .42)))
    out.append(block((0, -.012, 3.14), (1.30, .05, .31)))
    return freeze(join(*out))


def _cracks():
    r = np.random.default_rng(31); out = []
    for cx, cz, x0, x1, n in ((.93, 2.5, .54, 1.18, 15), (-.62, 2.22, -1.18, -.54, 10), (.05, 2.62, -.23, .23, 7)):
        for k in range(n):
            a = tau*k/n+r.uniform(-.2, .2); p = np.array([cx, cz]); l = r.uniform(.15, .55); pts = [p.copy()]
            for _ in range(7):
                a += r.uniform(-.33, .33); p = p+l/7*np.array([cos(a), sin(a)])
                if not (x0 < p[0] < x1 and 2.05 < p[1] < 2.75): break
                pts.append(p.copy())
            if len(pts) < 3: continue
            q = np.array(pts); out.append(tube(np.c_[q[:, 0], np.full(len(q), .006), q[:, 1]], np.linspace(.0028, .0009, len(q)), 4))
    return freeze(join(*out))


def _under():
    """The belly of a car, 15.8 m long: everything that goes over the lens."""
    r = np.random.default_rng(77); out = []; L = CAR
    y = np.linspace(.12, L-.12, 240); x = np.linspace(-1.36, 1.36, 60)
    X, Y = np.meshgrid(x, y)
    floor_ = sheet(np.stack([X, Y, 1.10+.012*np.sign(np.sin(X*42))+.004*noise(X*5, Y*5)], -1))
    out.append(flipped(floor_))
    for k in np.arange(.5, L-.3, .74): out += [block((0, k, 1.03), (2.7, .07, .13)), block((0, k, .966), (2.7, .13, .012))]
    for s in (-1, 1): out += [block((s*1.36, L/2, .98), (.08, L-.2, .26)), block((s*.34, L/2, 1.0), (.07, L-.3, .16))]
    # bogies
    for c in (2.7, L-2.7):
        out += [block((0, c, .84), (1.9, .34, .16)), block((0, c, .74), (.5, .46, .10))]
        for s in (-1, 1):
            out += [block((s*1.0, c, .66), (.12, 2.0, .13)), block((s*1.0, c, .53), (.13, .7, .12)), block((s*1.0, c-1.02, .60), (.19, .28, .24)), block((s*1.0, c+1.02, .60), (.19, .28, .24))]
            for d in (-.2, 0, .2):                                                # springs
                q = np.linspace(0, 1, 70); out.append(tube(np.c_[s*1.0+.05*np.cos(q*tau*5), c+d+.05*np.sin(q*tau*5), .72+.13*q], .011, 6))
            out.append(tube(np.array([[s*.46, c-1.55, .63], [s*.46, c+1.55, .60]]), .018, 8))      # brake rods
            out.append(tube(np.array([[s*.20, c-1.35, .57], [s*.20, c+1.2, .66]]), .014, 8))
            for d in (-1.5, -.55, .55, 1.5): out.append(block((s*.72, c+d, .60), (.10, .06, .24), rx(12*np.sign(d))))
            out += [block((s*1.18, c, .40), (.26, .30, .035)), block((s*1.10, c, .50), (.10, .12, .18))]
        for d in (-1.02, 1.02):
            m = d/abs(d)
            out.append(tube(np.c_[np.linspace(-.42, .30, 2), [c+d-m*.36]*2, [.66]*2], .185, 22))    # motor
            for e in (-.42, .30): out.append(wheel([(.02, e), (.19, e-.004*np.sign(e+.06)), (.19, e+.03)], (0, c+d-m*.36, .66), 22))
            for k in range(7): out.append(wheel([(.185, -.36+k*.1), (.198, -.355+k*.1), (.198, -.34+k*.1), (.185, -.335+k*.1)], (0, c+d-m*.36, .66), 22))
            out.append(wheel([(.02, .34), (.22, .345), (.23, .37), (.23, .44), (.21, .47), (.02, .475)], (0, c+d-m*.12, .62), 24))
            out.append(tube(np.array([[-.95, c+d+m*.47, .60], [.95, c+d+m*.47, .60]]), .024, 8))    # brake beam
    # between them: tanks, chests, resistors
    def tank(x, y0, y1, z, rr, n=26):
        a = np.arange(n)*tau/n; rows = [(rr*.05, y0-.07), (rr*.6, y0-.055), (rr*.93, y0), (rr, y0+.05), (rr, y1-.05), (rr*.93, y1), (rr*.6, y1+.055), (rr*.05, y1+.07)]
        P = np.stack([np.stack([x+q*np.cos(a), 0*a+yy, z+q*np.sin(a)], -1) for q, yy in rows]); out.append(flip(sheet(P, wrap=True), (x, (y0+y1)/2, z)))
        for yy in (y0+.25, y1-.25):
            P = np.stack([np.stack([x+q*np.cos(a), 0*a+yy+e, z+q*np.sin(a)], -1) for q, e in ((rr, -.03), (rr+.012, -.03), (rr+.012, .03), (rr, .03))]); out.append(flip(sheet(P, wrap=True, crisp=True), (x, yy, z)))
    tank(-.72, 4.8, 6.3, .80, .19); tank(-.72, 6.7, 7.7, .82, .16); tank(.12, 8.7, 10.6, .78, .21); tank(.78, 9.6, 10.7, .84, .15)
    for x, yy, w, l, h in ((.72, 5.5, .95, 1.4, .42), (.70, 7.5, .85, 1.7, .36), (-.80, 9.1, .8, 1.6, .44), (-.75, 10.6, .7, .7, .3), (.0, 6.2, .42, .8, .26)):
        zc = 1.02-h/2; out += [block((x, yy, zc), (w, l, h)), block((x, yy, zc-h/2-.008), (w*.94, l*.95, .016))]
        for d in np.linspace(-l*.42, l*.42, 5): out.append(block((x, yy+d, zc-h/2-.02), (w*.96, .025, .012)))
    for k in range(26): out.append(block((-.02+.0*k, 11.2+.032*k, .86), (.62, .010, .24)))                    # resistor grid
    out += [block((-.35, 11.6, .86), (.03, .95, .30)), block((.31, 11.6, .86), (.03, .95, .30))]
    # conduits and hoses
    for x, z in ((-.15, .955), (-.10, .95), (.22, .955), (.27, .945), (-1.18, .93), (1.2, .93), (.05, .96)):
        q = np.linspace(.2, L-.2, 60); out.append(tube(np.c_[x+.02*(noise(q*.8, x*9)-.5), q, z-.03*noise(q*1.1, x*7)], .013+.008*r.random(), 7))
    for k in range(22):
        x, yy, d, l = r.uniform(-.9, .9), r.uniform(.3, L-.9), r.uniform(.16, .38), r.uniform(.25, .6)
        out.append(tube(spline([(x, yy, 1.0), (x+.02, yy+.02, 1.0-d*.7), (x+r.uniform(-.1, .1), yy+l/2, 1.0-d), (x+.03, yy+l, 1.0-d*.6), (x, yy+l, 1.0)], 26), r.uniform(.010, .021), 7))
    for k in range(9):                                                             # a loose end
        x, yy, d = r.uniform(-.55, .55), r.uniform(.4, L-.5), r.uniform(.28, .46)
        out.append(tube(spline([(x, yy, 1.0), (x, yy+.03, 1.0-d*.5), (x+r.uniform(-.05, .05), yy+.14, 1.0-d)], 16), .012, 7))
    return freeze(join(*out))


def _rivets():
    r = np.random.default_rng(4); P = []
    for k in np.arange(.5, CAR-.3, .74):
        for x in np.arange(-1.26, 1.3, .14):
            for d in (-.048, .048): P.append((x, k+d, .958))
    for x, yy, w, l, h in ((.72, 5.5, .95, 1.4, .42), (.70, 7.5, .85, 1.7, .36), (-.80, 9.1, .8, 1.6, .44), (-.75, 10.6, .7, .7, .3)):
        z = 1.02-h-.017
        for a in np.linspace(-.45, .45, 9): P += [(x+a*w, yy-l*.455, z), (x+a*w, yy+l*.455, z)]
        for a in np.linspace(-.45, .45, 13): P += [(x-w*.445, yy+a*l, z), (x+w*.445, yy+a*l, z)]
    return np.array(P)


WHEEL = freeze(join(*[wheel(p, (0, 0, 0), 44) for s in (-1, 1) for p in
                      [[(.05, s*.655), (.40, s*.655), (.446, s*.66), (.446, s*.685), (.420, s*.695), (.414, s*.79), (.36, s*.795), (.34, s*.76), (.15, s*.745), (.13, s*.80), (.02, s*.80)][::s]]],
                    wheel([(.072, -.66), (.072, .66)], (0, 0, 0), 20), wheel([(.12, -.12), (.125, -.10), (.125, -.03), (.12, -.01)], (0, 0, 0), 20),
                    *[block((s*.80, .25*cos(a), .25*sin(a)), (.012, .05, .05)) for s in (-1, 1) for a in np.arange(5)*tau/5]))
AXLES = np.array([(0, c+d, .168+.414) for c in (2.7, CAR-2.7) for d in (-1.02, 1.02)])
FRONT, FACE_IRON, CRACKS, UNDER, RIVETS = _front(), _face_iron(), _cracks(), _under(), _rivets()
RIVET = freeze(ball((0, 0, 0), (.011, .011, .009), 5))
DOT, BUBBLE = freeze(ball((0, 0, 0), (1, 1, 1), 5)), freeze(ball((0, 0, 0), (1, 1, 1), 12))
RAGS = [(r.uniform(-.85, .85), r.uniform(.6, CAR-.8), r.uniform(.78, .95), r.uniform(.22, .52), r.uniform(.02, .06), r.uniform(0, 9)) for r in [np.random.default_rng(12)] for _ in range(20)]


def rags(t):
    """Torn strips that stream back from the metal."""
    out = []; u = np.linspace(0, 1, 16)
    for x, y, z, l, w, ph in RAGS:
        a = .55+.30*np.sin(t*23+ph-u*5)
        c = np.c_[x+.05*u*np.sin(t*31+ph*2-u*6), y+np.cumsum(np.sin(a+.35))*l/16, z-np.cumsum(np.cos(a+.35))*l/16]
        edge = w*(1-.75*u**2)*(.75+.5*noise(u*7, ph))
        P = np.stack([c-np.c_[edge, .3*edge, 0*u]/2, c+np.c_[edge, .3*edge, 0*u]/2], 1)
        m = sheet(P); out += [m, flipped(m)]
    return join(*out)


def person(height, thin=1., arm=1., coat=False):
    """Somebody who stands and does nothing."""
    H = height
    def loft(rows, n=22):
        a = np.arange(n)*tau/n
        P = np.stack([np.stack([x+p*np.cos(a), y+q*np.sin(a), 0*a+z], -1) for z, x, y, p, q in rows])
        return flip(sheet(P, wrap=True), (rows[len(rows)//2][1], rows[len(rows)//2][2], rows[len(rows)//2][0]))
    t = thin
    out = [loft([(H*z, x, 0, H*p*t, H*q*t) for z, x, p, q in ((.40, 0, .066, .05), (.46, 0, .085, .055), (.52, 0, .080, .052), (.60, 0, .070, .048), (.68, .002, .085, .056), (.76, .003, .102, .056),
                 (.80, .003, .106, .050), (.825, .003, .085, .044), (.842, .004, .045, .034), (.87, .008, .027, .029), (.89, .010, .027, .030))]),
           ball((.010*H, -.012*H, .916*H), (.045*H, .054*H, .066*H)*np.array([1, 1, 1])*(.72+.28*min(1., t)), 14)]
    if coat:                                                                       # it hangs wet and heavy to the shins, longer on one side
        rows = [(H*z, x*H, 0, H*p*t, H*q*t) for z, x, p, q in ((.17, .010, .092, .060), (.175, .008, .100, .068), (.28, .004, .092, .062), (.42, 0, .090, .058), (.55, 0, .082, .054), (.66, .002, .092, .058), (.76, .003, .108, .058), (.80, .004, .104, .052))]
        m = loft(rows); p = m.positions.copy()
        low = p[:, 2] < .24*H
        p[low, 2] += (.030*H*np.sin(p[low, 0]*38+1)+.018*H*np.sin(p[low, 0]*97+p[low, 1]*60)).astype("f4")
        out.append(Mesh(p, m.normals))
    for s in (-1, 1):
        k = H*t; low = .80-.42*arm
        out.append(tube(spline([(s*.098*k, 0, .803*H), (s*.122*k, .005*H, .70*H), (s*.128*k, .008*H, .60*H), (s*.124*k, -.010*H, (.5*(.60+low))*H), (s*.120*k, -.02*H, low*H), (s*.116*k, -.022*H, (low-.055)*H)], 40),
                        np.interp(np.linspace(0, 1, 40), [0, .15, .5, .85, .9, 1], np.array([.030, .027, .021, .015, .019, .005])*H*(.5+.5*t)), 10))
        out.append(tube(spline([(s*.043*k, 0, .48*H), (s*.050*k, -.004*H, .28*H), (s*.052*k, .008*H, .05*H), (s*.055*k, .002*H, .012*H)], 30), np.interp(np.linspace(0, 1, 30), [0, .5, .9, 1], np.array([.050, .034, .022, .024])*H*(.4+.6*t)), 12))
        out.append(ball((s*.058*k, -.035*H, .013*H), (.024*H, .055*H, .015*H), 8))
    return freeze(join(*out))


FIGURE, DRIVER = person(2.62, .68, 1.16, True), person(1.74, 1.05, 1.)

# ------------------------------------------------------------------ what floats
_r = np.random.default_rng(88)
SPECKS = np.c_[_r.uniform(-1, 1, 260), _r.uniform(.22, 3.2, 260), _r.uniform(-.1, 1, 260)]
SPECK_S = _r.uniform(.00028, .00080, 260)*(.5+SPECKS[:, 1]*.45)
PUFFS = np.c_[_r.uniform(-2.2, -1.75, 26), _r.uniform(2.6, 13, 26), _r.uniform(.8, 2.9, 26), _r.uniform(.25, .7, 26), _r.uniform(0, 6, 26)]
RAIN = np.c_[_r.uniform(-.75, .75, 46), _r.uniform(.5, 3.4, 46), _r.uniform(0, 1, 46), _r.uniform(.0022, .0052, 46), _r.uniform(.24, .5, 46)]
CROWN = np.c_[_r.uniform(0, tau, 15), _r.uniform(.10, .30, 15), _r.uniform(.45, 1.05, 15), _r.uniform(.0011, .0030, 15)]
DISK = freeze(clean(np.array([[(0, 0, 0), (cos(a), 0, sin(a)), (cos(a+tau/48), 0, sin(a+tau/48))] for a in np.arange(48)*tau/48])))
TAG_U, TAG_V = np.linspace(0, 1, 26), np.linspace(0, 1, 12)


def tag(t):
    """Orange cloth on the railing. It hangs, it is torn at by the wind, it swings to rest."""
    w = wind(t); after = max(0., t-9.2)
    lean = 1.18*w+(1-w)*(.55*exp(-1.5*after)*cos(5.2*after) if t > 9.2 else .02*sin(1.1*t))
    U, V = np.meshgrid(TAG_U, TAG_V, indexing="ij")
    a = lean+w*(.42*np.sin(27*t-U*6+V)+.2*np.sin(41*t+V*3-U*9))*np.sqrt(U)+.10*np.sin(U*5+1)
    step = .40/25
    y, z = -np.cumsum(np.sin(a), 0)*step, -np.cumsum(np.cos(a), 0)*step
    width = .20*(1-.12*U)
    x = (V-.5)*width+.022*np.sin(V*9+U*4+w*19*t)*U**.5+.012*np.sin(V*14)
    torn = (.78+.22*noise(V*7, 2.))
    z, y = z*torn, y*torn
    m = sheet(np.stack([x, y, z], -1))
    knot = ball((0, 0, .005), (.035, .034, .036), 9, .8, 3)
    return join(m, flipped(m), knot)


def halo(s, name, at, size, rgb):
    """Light caught by the haze round something bright."""
    s.swarm(DISK, np.array([at], float), scale=size, name=name, color=np.array([rgb]), light=True, tag=9, shadow=False)


# ------------------------------------------------------------------ one moment
def build(s, t):
    t = still(t)
    front = train_at(t); rear = front+LENGTH; here = rear > -2.5
    away = -5-.002*t                              # below the bed: where things wait until they are needed
    over = float(smooth(4.2, 4.32, t)*(1-smooth(8.93, 9.02, t)))
    shake = float(smooth(4.05, 4.4, t)*(1-smooth(8.9, 9.2, t)))
    j = [shake*(sin(t*f+p)+.6*sin(t*f*1.73+p*2)) for f, p in ((83, 0), (97, 1.3), (71, 2.1), (89, .4))]
    eye = EYE+np.array([j[0]*.0022, 0, j[1]*.0030])
    s.camera(tuple(eye), (eye[0]+j[2]*.0030, 1., eye[2]+.072+j[3]*.0035), 74, near=.03, far=200, focus=1.25)
    s.scene.aperture_mm = 2.6
    s.light((0, .2, 1), power=0, ambient=.035, fog=.020, horizon=(.010, .013, .012), zenith=(.012, .016, .014), air=.5)

    # ---- light
    tube_on, first, weak = fluorescent(t), ceiling(0, t), (.55*flick(t, 12, 14, .5) if t < 5 else .30*flick(t, 13, 14, .8) if 10.8 < t < 11.35 else 0.)
    glow = red(t)
    signal = .55+.05*sin(t*7) if t < 11.7 else .55*float(1-smooth(11.7, 11.95, t))
    s.add("cylinder", "#dfeee0", (-2.10, 2.35, 2.18), (.036, .036, 1.2), (-90, 0, 0), name="fluorescent tube", emission=.012+7*tube_on, shadow=False, traced=False)
    if tube_on > .01: s.lamp((-2.06, 2.4, 2.15), "#d3ecd0", 7*tube_on, .03, to=(-2.06, 3.5, 2.15), air=.5)
    if first > .01: s.lamp((0, LAMP_Y[0], 3.60), "#d8e6c8", 11*first, .09, air=.8)
    for k in (1, 3):
        if (on := ceiling(k, t)) > .01: s.lamp((0, LAMP_Y[k], 3.60), "#cfdcc0", (9 if k == 1 else 14)*on, .1, air=.7)
    if weak > .01: s.lamp((1.93, 2.86, 2.28), "#e0b98a", 1.5*weak, .035, air=.5)
    s.lamp((-1.70, 5.25, 2.02), "#ff1a0c", .8*signal, .06, air=1.)
    fill = .55*tube_on*(1-over)+.10*first
    if fill > .01: s.lamp((-.9, -.7, 1.7), "#b4c4b4", fill, .35, air=0)               # what the pale walls behind the lens give back
    s.swarm("sphere", np.c_[0*LAMP_Y, LAMP_Y, 0*LAMP_Y+3.66], scale=(.17, .11, .045), name="ceiling lights", color="#dfe8cc",
            emission=np.array([.02+9*ceiling(k, t) for k in range(LIGHTS)]), shadow=False, traced=False)
    s.add("sphere", "#f0c89a", (1.99, 2.90, 2.30), (.036, .036, .05), name="dying lamp", emission=.03+6*weak, shadow=False, traced=False)

    # ---- the tunnel
    s.add(SHELL, "#6d736b", name="tunnel walls", roughness=.86, tag=1)
    s.swarm(RIB, np.c_[np.zeros(20), 4.95+5.6*np.arange(-2, 18), np.zeros(20)], name="tunnel ribs", color="#5f655e", roughness=.88, tag=1)
    s.add(WALK, "#5c615a", name="walkway", roughness=.88, tag=1)
    s.add(WALK_END, "#5c615a", name="walkway end", roughness=.88, tag=1)
    s.add(BED, "#17181a", name="track bed", roughness=.95, tag=2)
    for name, shape, p, turn, size, tone in BALLAST:
        s.swarm(shape, p, turn, size, tone, name=name, roughness=.88, tag=2)
    s.add(TIE_NEAR, "#4a3a2c", (0, TIES[3], 0), name="nearest tie", roughness=.8, tag=3)
    s.add(TIE_NEXT, "#41352a", (0, TIES[4], -.002), name="second tie", roughness=.82, tag=3)
    rest = TIES[5:]
    for k, m in enumerate(TIE_FAR):
        y = rest[k::3]
        s.swarm(m, np.c_[0*y, y, -.004-.008*((y*7.3) % 1)], name=f"ties.{k}", color="#3d3228", roughness=.84, tag=3)
    for side, name in ((-1, "left rail"), (1, "right rail")):
        s.add(RAIL, "#5a3a26", (side*GAUGE, 0, 0), name=name, roughness=.7, metallic=.5, tag=4)
    y = TIES[3:50]
    bow = np.where(np.arange(len(y)) == 0, -.055*GAUGE**2, 0)
    s.swarm(CLIP, np.vstack([np.c_[0*y+q*GAUGE, y+bow, 0*y] for q in (-1, 1)]), name="rail clips", color="#4e2f1d", roughness=.85, metallic=.35, tag=7)
    s.add(ROPES, "#4b4a48", name="steel cables", roughness=.42, metallic=.8, tag=12)
    s.add(WIRES, "#0b0c0c", name="wall cables", roughness=.48)
    s.add(PIPES, "#4c2d1c", name="rusty pipes", roughness=.85, metallic=.3, tag=7)
    s.add(RAILING, "#54483b", name="railing", roughness=.6, metallic=.6, tag=7)
    s.add(tag(t), "#b4501a", (-1.735, 2.98, 1.50), name="orange tag", roughness=.9, tag=13)
    s.box("#23211e", (-2.17, 2.92, 2.215), (.13, 1.34, .05), name="fluorescent fixture", roughness=.6, metallic=.4, tag=7)
    for k, y in enumerate((2.30, 3.55)): s.box("#23211e", (-2.13, y, 2.13), (.09, .035, .10), name=f"fluorescent socket {k}", roughness=.6)
    # signal
    s.box("#0f0f0f", (-1.92, 5.72, 1.62), (.25, .16, .62), name="signal box", roughness=.6)
    s.box("#0f0f0f", (-2.0, 5.78, .55), (.06, .06, 1.1), name="signal post", roughness=.6, metallic=.3, tag=7)
    s.add("sphere", "#ff1408", (-1.92, 5.635, 2.04), (.082, .034, .082), name="signal lens", emission=.2+11*signal, shadow=False, traced=False)
    s.add("sphere", "#160606", (-1.92, 5.635, 1.80), (.074, .03, .074), name="dead signal lens", roughness=.2)
    halo(s, "signal haze", (-1.92, 5.55, 2.04), .55, (.16*signal, .008*signal, .003*signal))
    # sign
    s.box("#0a0b0b", (1.80, 3.62, 1.44), (.84, .035, .60), name="sign board", roughness=.5, tag=14)
    s.box("#2a2520", (1.80, 3.63, 1.425), (.88, .03, .63), name="sign frame", roughness=.7, metallic=.5, tag=7)
    s.box("#2a2520", (2.2, 3.66, 1.98), (.5, .03, .04), name="sign arm", roughness=.7, metallic=.5, tag=7)
    s.text("B17", (1.80, 3.602, 1.70), .235, font="Helvetica Neue Bold", depth=.02, bevel=0, color="#a9aba0", roughness=.8, name="sign letters", tag=14)
    s.text("270 + 42", (1.80, 3.602, 1.53), .088, font="Helvetica Neue Bold", depth=.03, bevel=0, color="#8f9188", roughness=.8, name="sign numbers", tag=14)
    s.box("#1c1a18", (2.08, 2.93, 2.33), (.26, .05, .05), name="dying lamp arm", roughness=.7, metallic=.4)

    # ---- what lies there
    s.add(LITTER, "#5b3622", name="washers and scraps", roughness=.62, metallic=.6, tag=7)
    s.add(pool(t), "#3a0204", tuple(POOL-[0, 0, .003]), name="blood pool", roughness=.045, reflection=.55, tag=10)
    s.add(RUNS, "#380204", (0, .005, 0), name="blood runs", roughness=.09, tag=10)
    go = float(np.clip((t-3.72)/.62, 0, 1))
    if go < 1:
        k = go*go
        a = 1-k
        flutter = .02*sin(t*60)*smooth(3.1, 3.7, t)
        where = (-.315*a**1.3+.02*k, .70-.72*k, .012+.30*sin(min(1., go*1.15)*pi/2)*go+abs(flutter)*.3)
        s.add(PAPER, "#a79c84", where, 1., (-150*k+60*flutter*8, 95*k+300*flutter, 24+130*k), name="bloodstained paper", roughness=.9, tag=8)

    # ---- drops from the ceiling
    height = min([.012+1.55*(at-t)+.9*(at-t)**2 for at in DROPS if 0 <= at-t < FALL], default=away)
    s.add(TEAR, "#420305", (.0, POOL[1], height), (.0078, .0078, .0135), name="blood drop", roughness=.05, reflection=.4, tag=18)
    q = min([t-at for at in DROPS if t > at], default=9.)
    z = .008+CROWN[:, 2]*q-3.6*q*q
    z = np.where((z > .006) & (q < .42), z, away)
    q = min(q, .42)
    P = np.c_[CROWN[:, 1]*q*np.cos(CROWN[:, 0])+.008*np.cos(CROWN[:, 0]), POOL[1]+(CROWN[:, 1]*q+.008)*np.sin(CROWN[:, 0]), z]
    s.swarm(BUBBLE, P, scale=CROWN[:, 3], name="blood splash", color="#420305", roughness=.05, tag=18)

    # ---- dust
    drift = np.array([.015*t, -.02*t, -.012*t])
    blow = max(0., t-2.6)
    P = SPECKS+drift+.02*np.c_[np.sin(t*.7+SPECKS[:, 1]*9), np.cos(t*.5+SPECKS[:, 0]*8), np.sin(t*.6+SPECKS[:, 0]*7)]
    P[:, 1] -= 1.5*wind(t)*blow
    P = np.c_[(P[:, 0]+1) % 2-1, (P[:, 1]-.22) % 3+.22, (P[:, 2]+.1) % 1.1-.1]
    P[:, 0] *= .35+P[:, 1]*.75
    lit = .10*tube_on+.10*first+.16*float(smooth(3, 4.2, t)*(1-over))+.05*over
    s.swarm(DOT, P, scale=SPECK_S, name="dust specks", light=True, color=np.tile([[.9*lit+.8*glow, .92*lit+.03*glow, .8*lit+.02*glow]], (len(P), 1)), shadow=False)
    puff = float(smooth(2.7, 3.6, t)*(1-smooth(4.25, 4.6, t)))
    if t < 4.6:
        q = max(0., t-2.7)
        P = np.c_[PUFFS[:, 0]+.75*q*(.4+.6*np.sin(PUFFS[:, 4])**2), PUFFS[:, 1]-1.9*q*q*.6, PUFFS[:, 2]+.22*np.sin(q*4+PUFFS[:, 4])]
        a = puff*.075*np.ones(len(P))
        s.swarm(BUBBLE, P, scale=PUFFS[:, 3]*(.55+.6*q), name="wall dust", light=True, tag=11, color=np.c_[a, a*.97, a*.86], shadow=False)

    # ---- the train
    if here:
        cars = front+np.arange(CARS)*(CAR+GAP)
        heads = float(smooth(1.98, 2.06, t))*(.35+.65*flick(t, 21, 30, .8) if t < 2.35 else 1.)
        if front > -.6:
            s.add(FRONT, "#8b8f8c", (0, front, 0), name="train.front", roughness=.42, metallic=.75, tag=5)
            s.add(FACE_IRON, "#0d0c0b", (0, front, 0), name="train.iron", roughness=.55, metallic=.4, tag=6)
            s.add(CRACKS, "#b9c4bd", (0, front, 0), name="train.cracks", roughness=.35, shadow=False)
            s.swarm("box", np.array([(x, front+.03, 2.02) for x in (-.86, 0, .86)]), scale=np.array([(w, .006, .76) for w in (.70, .5, .70)]), name="train.dirty glass",
                    color=np.full((3, 3), .0035)*[1, 1.05, .95], light=True, tag=15, shadow=False)
            s.box("#5d6f5e", (0, front+1.45, 1.1), (2.7, .03, 2.3), name="train.cab wall", emission=.55*(.6+.4*flick(t, 33, 18, .5)), roughness=.9, tag=16)
            for x, n in ((-1.38, 0), (1.38, 1)): s.box("#0c0d0c", (x, front+.75, 1.0), (.04, 1.4, 2.4), name=f"train.cab side{n}", roughness=.9)
            s.box("#5d6f5e", (0, front+.75, 3.36), (2.7, 1.4, .04), name="train.cab roof", roughness=.9, emission=.50*(.6+.4*flick(t, 33, 18, .5)), tag=16)
            s.add(DRIVER, "#030303", (-.84, front+.52, .93), name="train.driver", roughness=1)
            amber = 5.5*flick(t, 41, 19, .75) if t > 2.1 else -.25
            s.text("7 EXPRESS", (0, front-.04, 3.075), .148, font="Helvetica Neue Bold", depth=.03, bevel=0, spacing=.06, color="#ff8a12", emission=.25+amber, name="train.destination", shadow=False)
            s.text("718", (0, front-.004, 1.42), .20, font="Helvetica Neue Bold", depth=.05, bevel=0, spacing=.05, color="#85806f", roughness=.8, name="train.number", tag=17)
            for k, x in enumerate((-1.02, 1.02)):
                s.add("ring", "#77756e", (x, front-.012, 1.31), (.150, .150, .150), (90, 0, 0), tube=.16, name=f"train.bezel{k}", metallic=.8, roughness=.45, tag=7)
                s.add("sphere", "#fff3d6", (x, front-.005, 1.31), (.135, .035, .135), name=f"train.headlight{k}", emission=16*heads, shadow=False, traced=False)
                far = float(np.clip(front/40, 0, 1))
                b = (.22+.5*far)*heads
                halo(s, f"train.halo{k}", (x, front-.25, 1.31), .55+2.4*far, (b, .92*b, .74*b))
                if front > .15 and heads > .01: s.lamp((x, front-.12, 1.31), "#ffedc8", (26+44*smooth(6, 30, front))*heads, .09, aim=(x*.7, front-9, .35), spread=74, air=.55)
        if t > 3.2:
            show = cars[(cars < 26) & (cars > -CAR-1.5)]
            if len(show):
                O = np.c_[0*show, show, 0*show]
                s.swarm(UNDER, O, name="train.undercarriage", color="#1d1a17", roughness=.36, metallic=.45, tag=6)
                body = O+np.array([0, CAR/2, 0]); first_ = np.isclose(show, front)
                s.swarm("box", body+np.c_[0*show, .75*first_, 0*show+1.12], scale=np.c_[0*show+2.82, CAR-.2-1.5*first_, 0*show+2.36], name="train.cars", color="#6b6e6b", roughness=.5, metallic=.6)
                W = (AXLES[None]+O[:, None]).reshape(-1, 3)
                s.swarm(WHEEL, W, np.broadcast_to(rx(np.degrees(front/.414) % 360), (len(W), 3, 3)), name="train.wheels", color="#2b2623", roughness=.34, metallic=.7, tag=6)
                near = (RIVETS[None]+O[:, None]).reshape(-1, 3); near = near[(near[:, 1] > .1) & (near[:, 1] < 7)]
                if len(near): s.swarm(RIVET, near, name="train.rivets", color="#2b2521", roughness=.35, metallic=.6, tag=6, shadow=False, traced=False)
                s.swarm(rags(t), O, name="train.torn cloth", color="#0e0a0a", roughness=.95)
        if over <= .01: s.swarm(TEAR, np.array([(0, 1, away)]), scale=.004, name="flying drops", color="#4a0406", roughness=.06, tag=18, ids=np.array([99]), shadow=False)
        else:
            # light that leaks in from the sides, cut up by wheels and frames, and arcs from the shoes
            s.lamp((-1.58, 1.5, .33), "#cfe0cf", 5.5*over*(.6+.4*tube_on), .03, air=.08)
            s.lamp((1.60, 3.4, .36), "#d8d2b4", 6.5*over, .03, air=.08)
            gaps = front+CAR+GAP/2+np.arange(CARS-1)*(CAR+GAP)
            slit = float(np.exp(-((gaps-1.6)/1.5)**2).sum())                      # a gap between two cars lets the tunnel in
            s.lamp((.10, 2.3, .10), "#c9d6c4", over*(.55+.25*flick(t, 51, 30, .5)+3.*slit), .16, air=0)
            s.lamp((-.25, .45, .06), "#bccabb", over*(.10+.5*slit), .10, air=0)
            arc = chance(floor(t*15), 77)
            if arc > .70: s.lamp((1.28 if arc > .85 else -1.28, 2.1+6*chance(floor(t*15), 5), .30), "#bcd4ff", 16*over*(.3+.7*chance(floor(t*60), 3)), .02, air=.4)
            q = (t*2.4+RAIN[:, 2]*7) % 1
            P = np.c_[RAIN[:, 0], RAIN[:, 1]+.6-3.2*q*.42, .95-.85*q**1.5]
            good = P[:, 1] > .16
            s.swarm(TEAR, P[good], np.broadcast_to(rx(-62), (int(good.sum()), 3, 3)), np.c_[RAIN[good, 3], RAIN[good, 3], RAIN[good, 3]*6], name="flying drops", color="#4a0406", roughness=.06, tag=18, ids=np.flatnonzero(good),
                    born=np.floor(t*2.4+RAIN[good, 2]*7), shadow=False)

    # ---- the red
    if glow > .004:
        yr = rear+.25
        back = min(yr, -.7)
        for x in (-.95, .95): s.lamp((x, back, 1.45), "#ff0a06", 58*glow*(1+.03*back**2), .10, air=.5)
        halo(s, "red haze", (0, 15, 1.75), 2.9, (.62*glow, .014*glow, .008*glow))
    s.add(FIGURE, "#050202", (.04, 10.2, 0 if glow > .004 else away), name="the figure", roughness=1)


# ------------------------------------------------------------------ surfaces
COMMON = """
// where blood has run down the inner side of a rail
inline float bloodRun(float3 p) {
    float lane = coreGrain(float3((p.y+.004f*sin(p.z*70.f))*46.f,p.x > 0.f ? 4.f : 1.f,0.f)), len = coreGrain(float3(p.y*30.f,9.f,p.x > 0.f ? 4.f : 1.f));
    return smoothstep(.76f,.82f,lane-.10f*smoothstep(.15f,.03f,p.z))*smoothstep(-.004f,.004f,p.z-.165f+.19f*len);
}
inline float fb(float3 p) { return coreGrain(p)*.52f+coreGrain(p*2.07f)*.27f+coreGrain(p*4.3f)*.14f+coreGrain(p*8.9f)*.07f; }
inline float3 bump(float3 n, float3 p, float f, float k) {
    float e = .35f/f; float c = coreGrain(p*f);
    float3 g = float3(coreGrain((p+float3(e,0,0))*f)-c, coreGrain((p+float3(0,e,0))*f)-c, coreGrain((p+float3(0,0,e))*f)-c);
    return normalize(n-k*(g-n*dot(g,n)));
}
"""

MATERIAL = """
const float3 dried = float3(.040f,.0095f,.0055f), fresh = float3(.036f,.0008f,.0012f), rust = float3(.150f,.052f,.020f);
if (tag == 1.f) {
    float big = fb(p*float3(.7f,.55f,.7f)), mid = fb(p*3.1f+4.f), fine = fb(p*17.f);
    base *= .42f+.95f*mid; base *= .72f+.56f*fine;
    float side = p.x > 0.f ? 7.f : 0.f, y_ = p.y+.21f*p.x;
    float streak = smoothstep(.50f,.80f,coreGrain(float3(y_*5.5f,p.z*.28f,p.x*.45f))*.62f+coreGrain(float3(y_*17.f,p.z*.5f,p.x*.8f))*.38f);
    base *= 1.f-.80f*streak*smoothstep(.2f,2.4f,p.z);
    float mould = smoothstep(.50f,.66f,big*.62f+mid*.38f+.05f*smoothstep(1.4f,3.4f,p.z)+.07f*smoothstep(1.1f,.1f,p.z));
    base = mix(base,float3(.008f,.010f,.008f)*(.6f+fine),.93f*mould);
    float seep = smoothstep(.70f,.80f,coreGrain(float3(y_*2.6f+31.f,p.z*.16f,p.x*.3f)));
    base = mix(base,rust*.55f,.55f*seep*(1.f-mould));
    if (abs(p.x) > 1.9f) {
        float patch_ = floor(p.y/1.9f), id = fract(sin(patch_*17.3f+side*3.1f)*437.5f);
        float u = (fract(p.y/1.9f)-.5f)*1.9f, h = p.z-(1.0f+1.0f*id)-(1.1f+1.3f*id)*u*(fract(id*7.f)>.5f ? 1.f : -1.f)-.10f*coreGrain(float3(p.y*2.6f,patch_,1.f));
        float finger = floor(h/.055f), own = fract(sin(finger*91.7f+patch_*13.1f)*317.3f);     // four fingers, each let go somewhere else
        float line = abs(fract(h/.055f)-.5f)*.055f, end_ = .26f+.22f*own;
        float cut_ = (1.f-smoothstep(.001f,.006f*(.35f+fine),line))*step(abs(h),.11f)*(1.f-smoothstep(end_*.55f,end_,abs(u+.06f*own)))*step(.35f,id)*smoothstep(.28f,.52f,coreGrain(float3(p.y*13.f,p.z*13.f,finger)));
        base = mix(base,float3(.23f,.235f,.215f)*(.4f+fine),.60f*cut_); n = normalize(n+float3(0.f,0.f,.5f*cut_));
    }
    n = bump(n,p,26.f,.55f-.38f*streak); n = bump(n,p,95.f,.35f-.20f*streak);
    roughness = mix(.92f,.56f+.20f*smoothstep(2.9f,3.3f,p.z),streak*smoothstep(.55f,.7f,big+.12f)*smoothstep(1.1f,2.1f,p.z));
}
if (tag == 2.f) {
    float a = fb(p*42.f), b = coreGrain(p*230.f);
    base *= .62f+.85f*a; base *= .8f+.4f*b;
    float soot = smoothstep(.45f,.7f,fb(p*2.3f)); base *= 1.f-.5f*soot;
    float d = length((p.xy-float2(0.f,.62f))*float2(.85f,1.25f));
    float spat = smoothstep(.60f,.655f,coreGrain(p*34.f+9.f)*.6f+coreGrain(p*83.f)*.4f+.24f*exp(-d*2.4f)-.05f);
    float pat = smoothstep(.62f,.66f,fb(p*float3(3.f,3.f,9.f)+2.f)+.12f*exp(-d));
    float red_ = saturate(spat*exp(-d*.55f)*1.2f+pat*.8f);
    base = mix(base,dried*(.7f+.7f*b),.90f*red_); roughness = mix(.90f,.72f,red_);
    n = bump(n,p,150.f,.40f);
}
if (tag == 3.f) {
    float g = coreGrain(float3(p.x*5.f,p.y*150.f,p.z*90.f)), g2 = coreGrain(float3(p.x*14.f,p.y*420.f,p.z*200.f)), w = fb(p*float3(3.f,9.f,5.f));
    base = mix(float3(.026f,.018f,.012f),float3(.118f,.090f,.064f),saturate(g*.65f+g2*.35f)*w*1.5f);
    base *= .75f+.5f*g2;
    float2 q = (p.xy-float2(0.f,.68f))*float2(1.f,1.9f); float d = length(q)+.05f*(fb(p*24.f)-.5f);
    float stain = 1.f-smoothstep(.175f,.30f,d); float wet = 1.f-smoothstep(.150f,.195f,d);
    base = mix(base,dried*.8f,.88f*stain); base = mix(base,fresh*.8f,.7f*wet);
    float dots = smoothstep(.70f,.74f,coreGrain(p*float3(46.f,46.f,1.f)+3.f)+.10f*exp(-d*3.f))*exp(-d*1.6f);
    base = mix(base,dried,.9f*saturate(dots));
    roughness = mix(.84f,.30f,wet); n = bump(n,float3(p.x*.06f,p.y,p.z),190.f,.55f);
}
if (tag == 4.f) {
    float w = fb(p*float3(20.f,5.f,20.f)), f = coreGrain(p*float3(190.f,60.f,190.f));
    base = mix(float3(.028f,.013f,.008f),rust*.95f,w*.75f+f*.45f); metalness = .12f; roughness = .86f;
    float crown_ = smoothstep(.163f,.1665f,p.z)*smoothstep(.55f,.9f,n.z);
    n = bump(n,p,110.f,.6f*(1.f-crown_));
    float polished = crown_*smoothstep(.30f,.55f,fb(p*float3(60.f,1.6f,60.f))+.12f);
    base = mix(base,float3(.40f,.385f,.36f),polished); metalness = mix(metalness,.95f,polished); roughness = mix(roughness,.27f,polished);
    if (p.x*n.x < 0.f && abs(n.x) > .25f && p.z > .02f) {
        float run = bloodRun(p);
        base = mix(base,fresh*(.55f+.5f*f),run); metalness *= 1.f-run; roughness = mix(roughness,.20f,run); n = normalize(mix(n,in.normal,.8f*run)); n = bump(n,p,70.f,.45f*run);
    }
}
if (tag == 5.f) {
    float3 q = in.local; float a = fb(q*2.3f), b = fb(q*float3(11.f,11.f,2.2f)), f = coreGrain(q*float3(260.f,60.f,8.f));
    base = float3(.33f,.34f,.325f)*(.75f+.3f*f);
    float band = smoothstep(1.735f,1.74f,q.z)*(1.f-smoothstep(1.945f,1.95f,q.z)); float worn = smoothstep(.36f,.56f,fb(q*float3(7.f,7.f,13.f)));
    base = mix(base,float3(.30f,.022f,.016f)*(.6f+.7f*b),band*worn*.92f); metalness = mix(.75f,.05f,band*worn);
    float drip = smoothstep(.52f,.74f,coreGrain(float3(q.x*13.f,q.z*.7f,2.f))*.7f+b*.3f);
    float dirt = saturate(smoothstep(.36f,.66f,a*.6f+b*.4f)+.55f*drip+.55f*smoothstep(1.6f,1.0f,q.z))*(1.f-.55f*band*worn);
    base = mix(base,float3(.022f,.018f,.013f)*(.6f+b),.88f*dirt); metalness *= 1.f-.8f*dirt; roughness = mix(.36f,.84f,dirt);
    float rusty = smoothstep(.58f,.70f,fb(q*5.f+8.f)); base = mix(base,rust*.6f,.75f*rusty); metalness *= 1.f-.7f*rusty;
    float gore = smoothstep(.56f,.60f,fb(q*float3(4.2f,4.f,1.5f)+float3(12.f,0.f,3.f))+.10f*smoothstep(2.1f,1.1f,q.z)-.02f);
    base = mix(base,dried*.9f,.93f*gore); metalness *= 1.f-gore; roughness = mix(roughness,.62f,gore); n = bump(n,q,60.f,.22f);
}
if (tag == 6.f) {
    float3 q = in.local; float a = fb(q*3.7f), b = fb(q*19.f), f = coreGrain(q*120.f);
    base = mix(float3(.022f,.019f,.017f),float3(.170f,.125f,.092f),smoothstep(.35f,.75f,a)); base *= .55f+.9f*b;
    float grease = smoothstep(.42f,.60f,fb(q*2.1f+5.f)); roughness = mix(.62f,.20f,grease); metalness = mix(.25f,.55f,1.f-grease);
    float wet = smoothstep(.56f,.63f,fb(q*float3(9.f,4.f,3.f)+17.f)+.10f*(f-.5f)); base = mix(base,fresh*(.6f+.8f*b),.93f*wet); metalness *= 1.f-wet; roughness = mix(roughness,.10f,wet);
    float old = smoothstep(.52f,.66f,fb(q*6.f+30.f)+.16f*(b-.5f)+.10f*(coreGrain(q*61.f)-.5f))*(1.f-wet); base = mix(base,dried*(.25f+1.5f*b*(.55f+.9f*coreGrain(q*74.f))),.78f*old); roughness = mix(roughness,.70f+.2f*f,old);
    n = bump(n,q,42.f,.35f); n = bump(n,q,130.f,.22f*(1.f-wet));
}
if (tag == 7.f) {
    float a = fb(p*11.f), b = fb(p*60.f);
    base = mix(base*.22f,rust*1.05f,smoothstep(.34f,.70f,a)*(.4f+b)); base *= .7f+.6f*b;
    metalness *= 1.f-.8f*smoothstep(.35f,.6f,a); roughness = mix(.55f,.92f,smoothstep(.3f,.6f,a)); n = bump(n,p,140.f,.55f);
}
if (tag == 8.f) {
    float3 q = in.local; float a = fb(q*38.f); base *= .55f+.65f*a;
    float lines_ = (1.f-smoothstep(.0006f,.0012f,abs(fract(q.y/.0085f)-.5f)*.0085f))*step(abs(q.x),.07f)*step(.32f,coreGrain(float3(q.x*240.f,floor(q.y/.0085f),1.f)));
    base = mix(base,float3(.03f),.55f*lines_);
    float blot = smoothstep(.50f,.53f,fb(q*17.f+float3(3.f,1.f,0.f))+.16f*smoothstep(-.03f,.06f,q.x)-.03f), edge_ = smoothstep(.45f,.51f,fb(q*17.f+float3(3.f,1.f,0.f))+.16f*smoothstep(-.03f,.06f,q.x)-.03f);
    base = mix(base,float3(.085f,.024f,.012f),.7f*edge_); base = mix(base,float3(.055f,.004f,.004f),.93f*blot); roughness = mix(.92f,.40f,blot);
}
if (tag == 9.f) { float r = length(in.local); float g = saturate(1.f-r); base *= g*g*g*(.8f+.4f*coreGrain(float3(p.xz*1.2f,t*.4f))); }
if (tag == 10.f || tag == 18.f) { metalness = 0.f; base = fresh*1.35f; }
if (tag == 11.f) { float f = pow(abs(dot(n,v)),2.4f); base *= f*smoothstep(.28f,.72f,fb(p*3.2f+float3(0.f,t*1.7f,0.f))); }
if (tag == 12.f) { float a = fb(p*28.f); base = mix(float3(.20f,.195f,.185f),rust*.55f,smoothstep(.34f,.62f,a)); metalness = mix(.85f,.15f,smoothstep(.34f,.62f,a)); roughness = mix(.34f,.85f,smoothstep(.34f,.62f,a)); }
if (tag == 13.f) { float a = fb(p*22.f); base = float3(.40f,.105f,.022f)*(.45f+.85f*a); base = mix(base,float3(.02f,.012f,.008f),.8f*smoothstep(.52f,.66f,fb(p*9.f+4.f))); n = bump(n,p,900.f,.3f); }
if (tag == 14.f) { float a = fb(p*6.f), b = fb(p*float3(22.f,9.f,5.f)); float d = smoothstep(.40f,.72f,a*.55f+b*.45f); base = mix(base,float3(.030f,.024f,.017f),.86f*d); base *= .7f+.5f*b; roughness = mix(.42f,.9f,d); }
if (tag == 15.f) { float a = fb(p.xzz*float3(3.f,4.f,4.f)); base *= .75f+.4f*a; }
if (tag == 16.f) { base *= .35f+.9f*fb(in.local*4.f); }
if (tag == 17.f) { base *= .5f+fb(p*14.f); base = mix(base,float3(.10f,.095f,.085f),.75f*smoothstep(.50f,.62f,fb(in.local*9.f))); }
"""

SURFACE = """
if (tag == 4.f && p.x*n.x < .3f && p.z > .02f) {
    // the same on the rails: there it is a film that has begun to dry, and no lamp shows white in it
    float l = min(1.f,max(rgb.r,max(rgb.g,rgb.b)));
    rgb = mix(rgb,float3(.012f+.24f*l,.002f+.030f*l,.004f+.036f*l),bloodRun(p)*step(.03f,p.z));
}
if (tag == 18.f) {
    // a drop is thin enough for the tunnel to shine through its edge
    float l = max(rgb.r,max(rgb.g,rgb.b)), hot = smoothstep(.60f,1.05f,l), edge_ = 1.f-saturate(dot(n,v));
    rgb = mix(float3(.17f+.60f*l+.22f*edge_,.008f+.035f*l,.012f+.045f*l),rgb,hot);
}
if (tag == 10.f) {
    // blood is thick: what it mirrors comes back dark red, only the lamps themselves stay white
    float l = max(rgb.r,max(rgb.g,rgb.b)), hot = smoothstep(.60f,1.05f,l);
    rgb = mix(float3(.022f+.50f*l,.003f+.035f*l,.005f+.045f*l),rgb,hot);
}
"""

POST = """
// a bleak print: hard toe, colour drained from everything but blood
float g = dot(color,float3(.30f,.59f,.11f));
float warm = smoothstep(.50f,.34f,max(color.g,color.b)/max(color.r,.02f))*smoothstep(.02f,.08f,color.r);
color = mix(mix(float3(g),color,.64f)*float3(.96f,1.01f,.975f),color*float3(1.03f,.90f,.90f),warm);
color = max(color-.018f,0.f)*1.02f; color = mix(color,color*color*(3.f-2.f*color),.45f);
float2 c = (uv-.5f)*float2(1.f,.92f); color *= 1.f-1.05f*smoothstep(.12f,.62f,dot(c,c)*1.35f);
float grain_ = studioHash(float3(floor(float2(xy)*1080.f/view.viewportAndFlags.y),floor(t*24.f)))-.5f;
color += grain_*(.016f+.020f*sqrt(saturate(g)));
"""


# ------------------------------------------------------------------ sound
RATE = 48000


@cache
def _mix():
    n = RATE*DURATION; t = np.arange(n)/RATE; r = np.random.default_rng(6)
    F = np.fft.rfftfreq(n, 1/RATE)

    def band(lo, hi, seed, slope=0.):
        w = np.fft.rfft(np.random.default_rng(seed).normal(size=n))
        w *= 1/(1+(lo/np.maximum(F, 1))**6)/(1+(F/hi)**6)*np.maximum(F, 20)**slope
        x = np.fft.irfft(w, n)
        return x/np.std(x)

    def env(points):
        p = np.array(points); return np.interp(t, p[:, 0], p[:, 1])
    L, R = np.zeros(n), np.zeros(n)

    def put(x, pan=0., gain=1.):
        L[:] += gain*x*np.sqrt(.5*(1-pan)); R[:] += gain*x*np.sqrt(.5*(1+pan))
    calm = env([(0, 0), (.4, 1), (3.6, 1), (4.2, 0), (9.1, 0), (10.4, .8), (11.8, .8), (12, 0)])
    drone = sum(np.sin(tau*f*t+a*np.sin(tau*.11*t+f)) for f, a in ((36.7, 1.), (38.9, 1.4), (55.3, .8), (73.1, 2.)))
    put(calm*.020*drone); put(calm*.010*band(60, 260, 1, -.6)*(1+.5*np.sin(tau*.17*t)))
    # a groan somewhere in the metal
    q = np.clip(t-1.05, 0, None); f = 96-13*q+3*np.sin(tau*.9*q); ph = tau*np.cumsum(f)/RATE
    put(.035*sum(np.sin(k*ph+k)/k**1.2 for k in range(1, 8))*env([(1.05, 0), (1.6, 1), (2.2, .6), (2.9, 0)])*(1+.4*band(3, 14, 2)*.4), .4)
    # drops, close and wet
    for at in DROPS:
        q = t-at; on = q >= 0; q = np.where(on, q, 0)
        thud = np.sin(tau*(62*q+22*(1-np.exp(-q*26))/26*3))*np.exp(-q*17)
        plop = np.sin(tau*(330*q+520*q*q*4))*np.exp(-q*38)*(1-np.exp(-q*900))
        slap = band(500, 3200, int(at*100))*np.exp(-q*75)*.33
        tail = band(200, 1500, int(at*100)+1)*np.exp(-q*3.6)*.018
        spit = band(2500, 8000, int(at*100)+2)*np.exp(-((q-.17)/.03)**2)*.02
        x = on*(.60*thud+.24*plop+slap+tail+spit)
        put(x*(1. if at < 10 else 1.15), 0, .52)
    # the train: rumble, clatter, squeal
    loud = env([(1.9, 0), (2.4, .05), (3.0, .16), (3.6, .40), (4.2, .85), (4.35, 1), (8.92, 1), (9.02, .16), (9.12, 0), (12, 0)])
    put(loud*.30*band(24, 95, 11, -.3)); put(loud*.12*band(90, 420, 12, -.4), -.2); put(loud*.12*band(90, 420, 13, -.4), .2)
    put(loud**1.6*.075*band(900, 6500, 14, -.4), -.5); put(loud**1.6*.075*band(900, 6500, 15, -.4), .5)
    ring = np.zeros(n)
    y0 = np.array([train_at(v) for v in np.arange(0, 12, .005)]); ts = np.arange(0, 12, .005)
    for car in range(CARS):
        for a in AXLES[:, 1]:
            for joint, g in ((1.0, 1.), (-6., .45), (8., .5)):                      # each axle over each joint of the rail
                at = np.interp(-(joint-car*(CAR+GAP)-a), -y0, ts)
                if not 3.4 < at < 8.98: continue
                i = int(at*RATE); m = min(n-i, int(.30*RATE)); q = np.arange(m)/RATE
                ring[i:i+m] += g*(np.sin(tau*71*q)*np.exp(-q*24)*1.3+sum(np.sin(tau*f*q+f)*np.exp(-q*d)*w for f, d, w in ((417, 30, .5), (893, 36, .4), (1637, 45, .3), (2791, 60, .22)))+r.normal(size=m)*np.exp(-q*110)*.7)
    put(ring*np.clip(loud*1.2, 0, 1), 0, .27)
    # wheels against the rail, nearly a voice
    f = 905+env([(3.2, -260), (4.1, 60), (5.2, 240), (6.3, 90), (7.2, 330), (8.3, 60), (8.95, -160), (12, -160)])+22*np.sin(tau*5.7*t)+9*band(6, 30, 21)
    ph = tau*np.cumsum(f)/RATE
    voice = sum(np.sin(k*ph+.3*k)*w for k, w in ((1, .75), (2, 1.), (3, .8), (4, .35), (5, .26), (6, .12)))+.35*np.sin(1.503*ph)
    scream = env([(3.3, 0), (4.0, .30), (4.5, .8), (5.1, .35), (5.9, .95), (6.6, .4), (7.3, 1), (8.4, .55), (8.92, .8), (8.99, 0), (12, 0)])
    put(scream*voice*(1+.30*band(20, 90, 22)), .15, .062)
    # after: the ear rings, one breath, the last drop
    after = env([(8.98, 0), (9.03, 1), (10.4, .42), (11.9, .12), (12, 0)])
    put(after*(np.sin(tau*6210*t)*.014+np.sin(tau*4387*t)*.010)); put(after*.02*band(30, 90, 31)*env([(9, 1), (9.7, 0), (12, 0)]))
    breath = env([(9.55, 0), (9.95, .65), (10.12, .75), (10.22, .04), (10.32, .05), (10.45, .9), (10.85, .35), (10.98, 0), (12, 0)])
    air = band(420, 1500, 41, -.2)+.45*band(1900, 3400, 42, -.2)+.35*band(90, 260, 43)
    put(breath*air*(1+.25*band(18, 45, 44)*(t > 10.3)), -.12, .062)
    put(calm*.004*band(3000, 9000, 51))
    fade = np.clip(t/.05, 0, 1)*np.clip((12-t)/.12, 0, 1)
    return np.tanh(np.c_[L, R]*1.25)*fade[:, None]*.93


def score(t):
    m = _mix()
    return m[np.clip(np.round(np.asarray(t)*RATE).astype(int), 0, len(m)-1)]
