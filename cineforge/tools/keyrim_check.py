import numpy as np, sys
S = dict(keysOut=31.7, reach=34.1, keyIn=36.1, seatHome=38.1)
IGN = np.array([0.15, 1.012, 0.638]); KEY_A = np.array([IGN[0] + 0.003, IGN[1] - 0.003, IGN[2] - 0.052 - 0.025])
C = np.array([0.40, 1.045, 0.37]); n = np.array([0, 0.255, -0.62]); n /= np.linalg.norm(n); R = 0.1765
ss = lambda a, b, t: (lambda x: x * x * (3 - 2 * x))(np.clip((t - a) / (b - a), 0, 1))
ios = lambda x: -(np.cos(np.pi * x) - 1) / 2
oc = lambda x: 1 - (1 - x) ** 3
lerp = lambda a, b, k: a + (b - a) * k
def Rxyz(rx, ry, rz):
    cx, sx, cy, sy, cz, sz = np.cos(rx), np.sin(rx), np.cos(ry), np.sin(ry), np.cos(rz), np.sin(rz)
    X = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]); Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); Z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return X @ Y @ Z
def state(t, new):
    e = lambda a, b: ios(ss(a, b, t))
    if t < S['reach']:
        r = e(S['keysOut'] + 0.35, S['keysOut'] + 1.4)
        if new:
            ox = e(S['keysOut'] + 1.75, S['keysOut'] + 2.2); oy = e(S['keysOut'] + 1.85, S['keysOut'] + 2.4); oz = e(S['keysOut'] + 1.95, S['keysOut'] + 2.4)
            P = [lerp(lerp(0.30, NEW_R[0], r), NEW_P0[0], ox), lerp(lerp(0.80, NEW_R[1], r), NEW_P0[1], oy), lerp(lerp(0.10, NEW_R[2], r), NEW_P0[2], oz)]
        else:
            o = e(S['keysOut'] + 1.9, S['keysOut'] + 2.4)
            P = [lerp(lerp(0.30, 0.27, r), 0.22, o), lerp(lerp(0.80, 0.975, r), 1.0, o), lerp(lerp(0.10, 0.32, r), 0.48, o)]
            ox = o
        wob = 1 - r * 0.6; o = e(S['keysOut'] + 1.9, S['keysOut'] + 2.4)
        return np.array(P), (0.5 * wob, -0.8 * wob, 0.6 * (1 - o) + 0.1)
    if t < S['keyIn']:
        k = oc(ss(S['reach'] + 0.2, S['reach'] + 1.6, t)); P0 = np.array(NEW_P0 if new else [0.22, 1.0, 0.48])
        return lerp(P0, KEY_A, k), (lerp(0.15, 0.03, k), lerp(-0.4, -0.04, k), lerp(0.4, 0.17, k))
    return np.array([IGN[0], IGN[1], IGN[2] - 0.052]), (0, 0, 0)
NEW_R = [0.235, 0.93, 0.21]; NEW_P0 = [0.163, 1.0, 0.47]
hp = np.array([-0.0647, 0.0275, -0.1334]); hR = Rxyz(0.2736, 0.1162, 0.2796)
pts = []  # hand-local samples: glove + sleeve surface, plus key (key-local)
for z in np.linspace(-0.385, 0.07, 40):
    rad = (0.058, 0.046) if z < -0.02 else (0.045, 0.03)
    for a in np.linspace(0, 2 * np.pi, 12, endpoint=False): pts.append(('h', np.array([rad[0] * np.cos(a), rad[1] * np.sin(a), z])))
for x in np.linspace(-0.02, 0.06, 9):
    for y in (-0.012, 0.012): pts.append(('k', np.array([0.0, y, x])))
def rimdist(p):
    q = p - C; a = q @ n; rr = q - a * n; return np.hypot(a, np.linalg.norm(rr) - R)
def run(new):
    worst = (9, None, None)
    for t in np.arange(S['keysOut'], S['keyIn'] + 0.3, 0.02):
        P, (rx, ry, rz) = state(t, new); K = Rxyz(rx, ry, rz)
        for kind, p in pts:
            w = P + K @ (hp + hR @ p) if kind == 'h' else P + K @ p
            d = rimdist(w)
            if d < worst[0]: worst = (d, t, kind, w.round(3))
    return worst
print('old', run(False)); print('new', run(True))
