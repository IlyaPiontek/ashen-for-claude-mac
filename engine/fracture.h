// GABRIEL · brittle fracture. A solid is a set of distance constraints; a shard is that solid cut by the cells of
// its seeds. Neighbouring shards evaluate the same cutting surface with opposite sign, so they fit without a gap
// until the moment they part. Edges are found by projecting onto every surface that meets there: they come out sharp.
#pragma once
#include "geo.h"
#include <functional>
#include <unordered_map>

namespace gab {
struct Fracture {
    std::vector<f3> seed;
    std::vector<int> group;
    int groups = 0;
    float warpBig = 2.4f, warpSmall = .42f, scaleBig = 11, scaleSmall = 2.1f, tilt = .55f;  // millimetres
    f3 warp(f3 p) const {
        f3 q = p * 1000.f;
        return p + (noise3(q / scaleBig) * warpBig + noise3(q / scaleSmall + V(5, 9, 2)) * warpSmall) * .001f;
    }
    // Signed distance to the border of a group, negative inside. `depth` slants the break through the wall.
    float cell(f3 p, int g, float depth, int *other = nullptr) const {
        f3 w = warp(p);
        float a = 1e9f, b = 1e9f;
        int ia = -1, ib = -1;
        for (size_t i = 0; i < seed.size(); i++) {
            float d = simd_length_squared(w - seed[i]);
            if (group[i] == g) {
                if (d < a) {
                    a = d;
                    ia = int(i);
                }
            } else if (d < b) {
                b = d;
                ib = int(i);
            }
        }
        if (ib < 0) return -1;
        if (other) *other = group[ib];
        float s = len(seed[ia] - seed[ib]) + 1e-6f,
              k = (hash1(std::min(ia, ib) * 131 + std::max(ia, ib)) - .5f) * 2 * tilt * (ia < ib ? 1 : -1);
        return (a - b) / (2 * s) + k * depth;
    }
    int owner(f3 p) const {
        f3 w = warp(p);
        float a = 1e9f;
        int o = 0;
        for (size_t i = 0; i < seed.size(); i++) {
            float d = simd_length_squared(w - seed[i]);
            if (d < a) {
                a = d;
                o = group[i];
            }
        }
        return o;
    }
};
struct Mass {
    float m = 0;
    f3 c = {0, 0, 0};
    simd_float3x3 I = {};
};  // mass, centre, inertia about the centre

// Grid of signed distances kept for shard-against-shard contacts.
struct Field {
    f3 lo = {0, 0, 0};
    float h = 1;
    int nx = 0, ny = 0, nz = 0;
    std::vector<float> d;
    float at(f3 p) const {
        f3 q = (p - lo) / h;
        int x = int(std::floor(q.x)), y = int(std::floor(q.y)), z = int(std::floor(q.z));
        if (x < 0 || y < 0 || z < 0 || x + 1 >= nx || y + 1 >= ny || z + 1 >= nz) return 1;
        f3 f = q - V(x, y, z);
        auto g = [&](int a, int b, int c) { return d[(size_t(z + c) * ny + y + b) * nx + x + a]; };
        return mix(mix(mix(g(0, 0, 0), g(1, 0, 0), f.x), mix(g(0, 1, 0), g(1, 1, 0), f.x), f.y),
            mix(mix(g(0, 0, 1), g(1, 0, 1), f.x), mix(g(0, 1, 1), g(1, 1, 1), f.x), f.y), f.z);
    }
};

// Meshes the region where every constraint is negative. constraint(p, out) fills `n` values; region(k) gives the material.
struct CutResult {
    Mesh mesh;
    Mass mass;
    Field field;
    int open =
        0;  // spots of the solid in the outermost cells of the box, which get no triangles: if there are any, the mesh has a hole there
};
inline CutResult cutMesh(const std::function<void(f3, float *)> &con, int n, const std::vector<uint8_t> &mats, f3 lo, f3 hi, float h,
    float density, const std::function<f3(f3, int, f3)> &attr) {
    CutResult R;
    int nx = int(std::ceil((hi.x - lo.x) / h)) + 2, ny = int(std::ceil((hi.y - lo.y) / h)) + 2, nz = int(std::ceil((hi.z - lo.z) / h)) + 2;
    std::vector<float> g(size_t(nx) * ny * nz);
    auto at = [&](int x, int y, int z) { return (size_t(z) * ny + y) * nx + x; };
    auto top = [&](f3 p, int *k = nullptr) {
        float c[8];
        con(p, c);
        int b = 0;
        for (int i = 1; i < n; i++)
            if (c[i] > c[b]) b = i;
        if (k) *k = b;
        return c[b];
    };
    for (int z = 0; z < nz; z++)
        for (int y = 0; y < ny; y++)
            for (int x = 0; x < nx; x++) {
                const float d = g[at(x, y, z)] = top(lo + V(x, y, z) * h);
                R.open += d < 0 && (x < 2 || y < 2 || z < 2 || x == nx - 1 || y == ny - 1 || z == nz - 1);
            }
    double ms = 0;
    simd_double3 mc = {0, 0, 0};
    double xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, zx = 0;  // mass properties by summing soft voxels
    for (int z = 0; z < nz; z++)
        for (int y = 0; y < ny; y++)
            for (int x = 0; x < nx; x++) {
                float w = sat(.5f - g[at(x, y, z)] / h);
                if (w <= 0) continue;
                f3 p = lo + V(x, y, z) * h;
                ms += w;
                mc += simd_make_double3(p.x, p.y, p.z) * double(w);
                xx += double(w) * p.x * p.x;
                yy += double(w) * p.y * p.y;
                zz += double(w) * p.z * p.z;
                xy += double(w) * p.x * p.y;
                yz += double(w) * p.y * p.z;
                zx += double(w) * p.z * p.x;
            }
    if (ms > 0) {
        mc /= ms;
        double k = double(h) * h * h * density;
        xx -= ms * mc.x * mc.x;
        yy -= ms * mc.y * mc.y;
        zz -= ms * mc.z * mc.z;
        xy -= ms * mc.x * mc.y;
        yz -= ms * mc.y * mc.z;
        zx -= ms * mc.z * mc.x;
        double e = ms * h * h / 6;
        R.mass.m = float(ms * k);
        R.mass.c = V(mc.x, mc.y, mc.z);
        R.mass.I.columns[0] = V((yy + zz + e) * k, -xy * k, -zx * k);
        R.mass.I.columns[1] = V(-xy * k, (xx + zz + e) * k, -yz * k);
        R.mass.I.columns[2] = V(-zx * k, -yz * k, (xx + yy + e) * k);
    }
    {
        int s = std::max(1, int(std::lround(1.0f * .001f / h)));
        R.field.lo = lo;
        R.field.h = h * s;
        R.field.nx = (nx - 1) / s + 1;
        R.field.ny = (ny - 1) / s + 1;
        R.field.nz = (nz - 1) / s + 1;
        R.field.d.resize(size_t(R.field.nx) * R.field.ny * R.field.nz);
        for (int z = 0; z < R.field.nz; z++)
            for (int y = 0; y < R.field.ny; y++)
                for (int x = 0; x < R.field.nx; x++) R.field.d[(size_t(z) * R.field.ny + y) * R.field.nx + x] = g[at(x * s, y * s, z * s)];
    }
    std::vector<int> id(g.size(), -1);
    std::vector<f3> P;
    auto grad = [&](f3 p, int k, float e) {
        float c[8];
        f3 r = V(0);
        const f3 o[4] = {V(1, -1, -1), V(-1, -1, 1), V(-1, 1, -1), V(1, 1, 1)};
        for (auto q : o) {
            con(p + q * e, c);
            r += q * c[k];
        }
        return r / (4 * e);
    };
    for (int z = 0; z + 1 < nz; z++)
        for (int y = 0; y + 1 < ny; y++)
            for (int x = 0; x + 1 < nx; x++) {
                float c[8];
                int s = 0;
                for (int k = 0; k < 8; k++) {
                    c[k] = g[at(x + (k & 1), y + ((k >> 1) & 1), z + (k >> 2))];
                    s += c[k] < 0;
                }
                if (s == 0 || s == 8) continue;
                f3 q = V(0);
                int m = 0;
                for (int e = 0; e < 3; e++)
                    for (int k = 0; k < 8; k++)
                        if (!(k & (1 << e))) {
                            float a = c[k], b = c[k | (1 << e)];
                            if ((a < 0) == (b < 0)) continue;
                            f3 A = V(k & 1, (k >> 1) & 1, k >> 2);
                            A[e] += a / (a - b);
                            q += A;
                            m++;
                        }
                f3 p0 = lo + (V(x, y, z) + q / float(m)) * h, p = p0;
                float v[8];
                for (int it = 0; it < 7; it++) {
                    con(p, v);
                    float mx = v[0];
                    for (int k = 1; k < n; k++) mx = std::max(mx, v[k]);
                    float moved = 0;
                    for (int k = 0; k < n; k++)
                        if (v[k] > mx - .8f * h && std::fabs(v[k]) < 1.3f * h) {
                            f3 G = grad(p, k, h * .12f);
                            float g2 = std::max(.2f, simd_length_squared(G));
                            float cc[8];
                            con(p, cc);
                            f3 st = G * (cc[k] / g2);
                            float l = len(st);
                            if (l > .6f * h) st *= .6f * h / l;
                            p -= st;
                            moved += l;
                        }
                    if (moved < h * .003f) break;
                }
                if (len(p - p0) > 1.5f * h) p = p0;
                id[at(x, y, z)] = int(P.size());
                P.push_back(p);
            }
    // one vertex per surface that uses it: glaze keeps its smooth normal right up to the broken edge
    std::unordered_map<uint64_t, uint32_t> seen;
    Mesh &M = R.mesh;
    auto vert = [&](int v, int k) {
        uint64_t key = uint64_t(v) << 3 | k;
        auto f = seen.find(key);
        if (f != seen.end()) return f->second;
        f3 N = unit(grad(P[v], k, h * .3f));
        uint32_t i = M.v(P[v], N, attr(P[v], k, N));
        seen[key] = i;
        return i;
    };
    auto tri = [&](int a, int b, int c) {
        f3 ce = (P[a] + P[b] + P[c]) / 3.f, fn = cross(P[b] - P[a], P[c] - P[a]);
        if (simd_length_squared(fn) < 1e-20f) return;
        int k;
        top(ce, &k);
        M.mat = mats[k];
        M.t(vert(a, k), vert(b, k), vert(c, k));
    };
    const int d[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
    for (int z = 1; z + 1 < nz; z++)
        for (int y = 1; y + 1 < ny; y++)
            for (int x = 1; x + 1 < nx; x++) {
                bool a = g[at(x, y, z)] < 0;
                for (int e = 0; e < 3; e++) {
                    if (a == (g[at(x + d[e][0], y + d[e][1], z + d[e][2])] < 0)) continue;
                    int u = (e + 1) % 3, w = (e + 2) % 3;
                    auto cl = [&](int i, int j) {
                        return id[at(x - i * d[u][0] - j * d[w][0], y - i * d[u][1] - j * d[w][1], z - i * d[u][2] - j * d[w][2])];
                    };
                    int A = cl(1, 1), B = cl(0, 1), C = cl(0, 0), D = cl(1, 0);
                    if (A < 0 || B < 0 || C < 0 || D < 0) continue;
                    if (!a) std::swap(B, D);
                    if (simd_length_squared(P[A] - P[C]) < simd_length_squared(P[B] - P[D])) {
                        tri(A, B, C);
                        tri(A, C, D);
                    } else {
                        tri(B, C, D);
                        tri(B, D, A);
                    }
                }
            }
    return R;
}
}  // namespace gab
