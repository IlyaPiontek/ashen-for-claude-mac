"""Round things look round. Ashen gives the triangles of s.mesh(points, faces) one flat side each, so a hull, a balloon or a vase from a
script looks like cut paper. A scene that says SMOOTH = 35 has them shaded round wherever two neighbours meet at less than 35 degrees.
Edges stay edges. A closed body whose faces look inwards is turned inside out, or light would fall on it from behind. New scenes from the app say it. Older ones stay as they were made."""
from collections import OrderedDict
from functools import wraps

import numpy as np

from studio.direct import Stage
from ashen_core.scene import Mesh

kept = OrderedDict()


def rounded(mesh, degrees):
    """The same triangles with a normal for each corner, out of all faces around it that lie nearly the same way."""
    key = id(mesh), degrees
    if (old := kept.get(key)) and old[0] is mesh:
        kept.move_to_end(key)
        return old[1]
    p = np.asarray(mesh.positions, float).reshape(-1, 3, 3)
    n = len(p)
    out = mesh
    if 3 < n <= 600000:
        across = np.cross(p[:, 1]-p[:, 0], p[:, 2]-p[:, 0])
        area = np.linalg.norm(across, axis=1)
        middle = p.mean((0, 1))
        full = float(((p[:, 0]-middle)*np.cross(p[:, 1]-middle, p[:, 2]-middle)).sum())
        if full < -1e-4*float(np.ptp(p.reshape(-1, 3), axis=0).max())**3 and np.linalg.norm(across.sum(0)) < 1e-3*area.sum():
            p, across = p[:, [0, 2, 1]], -across
        face = across/np.maximum(area, 1e-20)[:, None]
        # How wide each corner is, so that two halves of a square do not count twice
        e = p[:, [1, 2, 0]]-p
        e /= np.maximum(np.linalg.norm(e, axis=2), 1e-12)[:, :, None]
        wide = np.arccos(np.clip(-(e*e[:, [2, 0, 1]]).sum(2), -1, 1)).ravel()
        flat = p.reshape(-1, 3)
        step = max(1e-7, 2e-6*float(np.ptp(flat, axis=0).max()))
        cell = np.round((flat-flat.min(0))/step).astype(np.int64)
        name = (cell[:, 0]*73856093) ^ (cell[:, 1]*19349663) ^ (cell[:, 2]*83492791)
        order = np.argsort(name, kind="stable")
        starts = np.flatnonzero(np.r_[True, np.diff(name[order]) != 0])
        many = np.diff(np.r_[starts, 3*n])
        owner = np.repeat(np.arange(3*n)//3, 1)
        normal = np.repeat(face, 3, 0)
        total = normal*wide[:, None]
        near = np.cos(np.radians(degrees))
        for k in np.unique(many):
            if k < 2 or k > 64: continue               # the tip of a cone with a hundred sides has no normal that is right
            rows = order[starts[many == k][:, None]+np.arange(k)]      # corners that lie in one place
            for a in range(0, len(rows), 200000//k):
                some = rows[a:a+200000//k]
                f = normal[some]
                alike = np.einsum("iax,ibx->iab", f, f) > near
                total[some.ravel()] = np.einsum("iab,ibx->iax", alike*wide[some][:, None, :], f).reshape(-1, 3)
        long = np.linalg.norm(total, axis=1)
        total = np.where(long[:, None] > 1e-9, total/np.maximum(long, 1e-12)[:, None], normal).astype("f4")
        out = Mesh(flat.astype("f4"), total)
    kept[key] = mesh, out
    while len(kept) > 200: kept.popitem(last=False)
    return out


def round_mesh(own):
    @wraps(own)
    def mesh(self, vertices, faces, *args, **how):
        from studio import direct
        degrees = getattr(getattr(getattr(self, "script", None), "build", None), "__globals__", {}).get("SMOOTH")
        if not degrees: return own(self, vertices, faces, *args, **how)
        return self.add(rounded(direct.triangles(vertices, faces), float(degrees)), *args, **how)
    mesh.gabriel = own
    return mesh


if not hasattr(Stage.mesh, "gabriel"):
    sign = Stage.mesh.__signature__
    Stage.mesh = round_mesh(Stage.mesh)
    Stage.mesh.__signature__ = sign
