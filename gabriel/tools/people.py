#!/usr/bin/env python3
# Makes given/people/head.bin, the head that every person in a film is bent from.
#   git clone --depth 1 https://github.com/USC-ICT/ICT-FaceKit ~/ICT-FaceKit
#   python3 tools/people.py ~/ICT-FaceKit/FaceXModel given/people/head.bin
# The kit is under the MIT License, © 2020 USC Institute for Creative Technologies. Its data does not live in this repository.
import sys, json, struct
from array import array
from concurrent.futures import ProcessPoolExecutor
D, OUT = sys.argv[1], sys.argv[2]
def verts(f):
    v = array('f')
    for l in open(f'{D}/{f}.obj'):
        if l.startswith('v '): v.extend([float(x) * .01 for x in l.split()[1:4]])
    return v
def shape(f):
    b, v = verts('generic_neutral_mesh'), verts(f); assert len(b) == len(v), f
    d = [q - p for p, q in zip(b, v)]; s = max(max(map(abs, d)), 1e-9)
    return struct.pack('<f', s) + array('h', [round(x / s * 32767) for x in d]).tobytes(), (sum(x * x for x in d) / len(d) * 3) ** .5 * 1000
def main():
    ex = json.load(open(f'{D}/vertex_indices.json'))['expressions']; ids = [f'identity{k:03d}' for k in range(100)]
    b = verts('generic_neutral_mesh'); vt, fv, ft, tri = array('f'), array('I'), array('I'), 0
    for l in open(f'{D}/generic_neutral_mesh.obj'):
        if l.startswith('vt '): vt.extend([float(x) for x in l.split()[1:3]])
        elif l.startswith('f '):
            c = [x.split('/') for x in l.split()[1:]]
            if len(c) == 3: c.append(c[-1]); tri += 1
            assert len(c) == 4; fv.extend([int(x[0]) - 1 for x in c]); ft.extend([int(x[1]) - 1 for x in c])
    with ProcessPoolExecutor(8) as P: V = list(P.map(shape, ids + ex, chunksize=4))
    n = len(b) // 3
    with open(OUT, 'wb') as o:
        o.write(struct.pack('<6I', 0x4e535250, n, len(fv) // 4, len(vt) // 2, len(ids), len(ex)))
        for a in (b, fv, ft, vt): o.write(a.tobytes())
        for v, _ in V: o.write(v)
        for e in ex: o.write(e.encode().ljust(24, b'\0'))
    print(n, 'points', len(fv) // 4, 'faces', tri, 'triangles', len(ex), 'expressions')
    for nm, p, q in (('scleraL', 21451, 22221), ('irisL', 22221, 23021), ('scleraR', 23021, 23791), ('socketL', 13294, 13678), ('face', 0, 9409), ('head', 9409, 11248)):
        print(nm, [(round(min(b[3 * p + a:3 * q:3]) * 1000, 1), round(max(b[3 * p + a:3 * q:3]) * 1000, 1)) for a in range(3)])
    print('mm', [round(V[k][1], 2) for k in (0, 1, 2, 3, 5, 10, 20, 50, 99)])
if __name__ == '__main__': main()
