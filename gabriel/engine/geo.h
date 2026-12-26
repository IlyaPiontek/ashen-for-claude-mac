// GABRIEL · geometry. Every surface is built here from numbers: no model files, no UVs.
#pragma once
#include "core.h"

namespace gab {

struct Mesh {
    std::string name;
    std::vector<f3> p, n, a;  // position, normal, attributes 0..1
    std::vector<uint32_t> i;
    std::vector<uint8_t> m;  // material per triangle
    uint8_t mat = 0;         // material for the next triangles
    float ball = 0;          // radius, if this is one ball of solid glass and nothing else: see glassBall
    size_t tris() const { return i.size() / 3; }
    uint32_t v(f3 P, f3 N, f3 A = V(0)) {
        p.push_back(P);
        n.push_back(N);
        a.push_back(A);
        return uint32_t(p.size() - 1);
    }
    void t(uint32_t x, uint32_t y, uint32_t z) {
        if (x == y || y == z || x == z) return;
        i.push_back(x);
        i.push_back(y);
        i.push_back(z);
        m.push_back(mat);
    }
    void q(uint32_t x, uint32_t y, uint32_t z, uint32_t w) {
        t(x, y, z);
        t(x, z, w);
    }
    void add(const Mesh &o, const m4 &xf = ident()) {
        uint32_t b = uint32_t(p.size());
        // Normals need the inverse transpose once a scale is not uniform.
        m4 it = simd_transpose(simd_inverse(xf));
        for (size_t k = 0; k < o.p.size(); k++) {
            p.push_back(pt(xf, o.p[k]));
            n.push_back(unit(simd_mul(it, simd_make_float4(o.n[k], 0)).xyz));
            a.push_back(o.a[k]);
        }
        bool flip = simd_determinant(xf) < 0;
        for (size_t k = 0; k < o.i.size(); k += 3) {
            i.push_back(b + o.i[k]);
            i.push_back(b + o.i[k + (flip ? 2 : 1)]);
            i.push_back(b + o.i[k + (flip ? 1 : 2)]);
        }
        m.insert(m.end(), o.m.begin(), o.m.end());
    }
    void smoothNormals() {
        std::fill(n.begin(), n.end(), V(0));
        for (size_t k = 0; k < i.size(); k += 3) {
            f3 A = p[i[k]], B = p[i[k + 1]], C = p[i[k + 2]], N = cross(B - A, C - A);
            n[i[k]] += N;
            n[i[k + 1]] += N;
            n[i[k + 2]] += N;
        }
        for (auto &x : n) x = unit(x);
    }
    // Which part of the surface is missing. Air that presses on a closed thing from all sides neither pushes nor turns it, whatever
    // its shape. If it does, there is a hole of that size.
    float hole() const {
        simd_double3 push = {}, turn = {};
        double all = 0;
        for (size_t k = 0; k < i.size(); k += 3) {
            const simd_double3 A = simd_double(p[i[k]]), B = simd_double(p[i[k + 1]]), C = simd_double(p[i[k + 2]]),
                               N = simd_cross(B - A, C - A) * .5;
            push += N;
            all += simd_length(N);
            turn += simd_cross((A + B + C) / 3, N);
        }
        float reach = 1e-6f;
        for (f3 q : p) reach = std::max(reach, len(q));
        return float(std::max(simd_length(push), simd_length(turn) / reach) / std::max(all, 1e-30));
    }
};

// Rounded box: the inset box offset by r. `div` adds interior rows for displacement.
inline void rbox(Mesh &m, const m4 &xf, f3 size, float r, int q = 3, int divU = 1, int divV = 1) {
    f3 h = size * .5f;
    r = std::min(r, .999f * simd_reduce_min(h));
    f3 in = h - V(r);
    Mesh b;
    b.mat = m.mat;
    const f3 ax[3] = {V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)};
    for (int k = 0; k < 3; k++)
        for (int s = -1; s <= 1; s += 2) {
            f3 N = ax[k] * float(s), U = ax[(k + 1) % 3], W = cross(N, U);
            float hu = std::fabs(dot(U, h)), hw = std::fabs(dot(W, h)), hn = std::fabs(dot(N, h));
            auto line = [&](float e, int d) {
                std::vector<float> c;
                for (int j = 0; j <= q; j++) c.push_back(-e + r * float(j) / q);
                for (int j = 1; j < d; j++) c.push_back(-e + r + (2 * e - 2 * r) * j / d);
                for (int j = q; j >= 0; j--) c.push_back(e - r * float(j) / q);
                return c;
            };
            auto cu = line(hu, divU), cw = line(hw, divV);
            std::vector<uint32_t> id(cu.size() * cw.size());
            for (size_t x = 0; x < cu.size(); x++)
                for (size_t y = 0; y < cw.size(); y++) {
                    f3 d = N * hn + U * cu[x] + W * cw[y], c = simd_clamp(d, -in, in), nn = unit(d - c);
                    id[x * cw.size() + y] = b.v(c + nn * r, nn);
                }
            for (size_t x = 1; x < cu.size(); x++)
                for (size_t y = 1; y < cw.size(); y++)
                    b.q(id[(x - 1) * cw.size() + y - 1], id[x * cw.size() + y - 1], id[x * cw.size() + y], id[(x - 1) * cw.size() + y]);
        }
    m.add(b, xf);
}

// Surface of revolution about Y. Profile runs bottom to top on the outside; corners sharper than `crease` stay sharp.
inline void lathe(Mesh &m, const m4 &xf, const std::vector<f2> &prof, int seg = 64, float crease = 40 * DEG) {
    Mesh b;
    b.mat = m.mat;
    size_t n = prof.size();
    std::vector<f2> t(n > 0 ? n - 1 : 0);
    for (size_t k = 0; k + 1 < n; k++) t[k] = simd_normalize(prof[k + 1] - prof[k] + simd_make_float2(1e-12f, 0));
    auto ring = [&](f2 P, f2 T) {
        f2 N = simd_make_float2(T.y, -T.x);
        uint32_t s = uint32_t(b.p.size());
        for (int j = 0; j <= seg; j++) {
            float a = TAU * j / seg, c = std::cos(a), d = std::sin(a);
            b.v(V(P.x * c, P.y, P.x * d), unit(V(N.x * c, N.y, N.x * d)));
        }
        return s;
    };
    uint32_t prev = 0;
    for (size_t k = 0; k < n; k++) {
        bool ends = k == 0 || k + 1 == n, sharp = !ends && std::acos(std::clamp(simd_dot(t[k - 1], t[k]), -1.f, 1.f)) > crease;
        uint32_t in = 0, out = 0;
        if (ends) in = out = ring(prof[k], k == 0 ? t[0] : t[n - 2]);
        else if (sharp) {
            in = ring(prof[k], t[k - 1]);
            out = ring(prof[k], t[k]);
        } else in = out = ring(prof[k], simd_normalize(t[k - 1] + t[k]));
        if (k)
            for (int j = 0; j < seg; j++) b.q(prev + j, in + j, in + j + 1, prev + j + 1);
        prev = out;
    }
    m.add(b, xf);
}

// Smooth curve through points (Catmull-Rom), n samples per span.
// A ball around the origin. Made of solid glass (Scene::glass) it gathers the sun: the engine knows its shape from `ball`.
inline Mesh glassBall(float r, uint8_t mat, int n = 256) {
    Mesh m;
    m.mat = mat;
    m.ball = r;
    std::vector<f2> pr;
    for (int k = 0; k <= n; k++) pr.push_back(simd_make_float2(std::max(1e-6f * r, r * std::sin(PI * k / n)), -r * std::cos(PI * k / n)));
    lathe(m, ident(), pr, n * 2);
    for (size_t k = 0; k < m.p.size(); k++) m.n[k] = unit(m.p[k]);
    return m;
}
inline std::vector<f3> curve(const std::vector<f3> &c, int n) {
    std::vector<f3> o;
    int N = int(c.size());
    for (int k = 0; k + 1 < N; k++)
        for (int j = 0; j < n; j++) {
            f3 a = c[std::max(0, k - 1)], b = c[k], d = c[k + 1], e = c[std::min(N - 1, k + 2)];
            float t = float(j) / n;
            o.push_back(.5f * ((2 * b) + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (3 * b - a - 3 * d + e) * t * t * t));
        }
    o.push_back(c.back());
    return o;
}
inline std::vector<f2> curve2(const std::vector<f2> &c, int n) {
    std::vector<f3> k;
    for (auto x : c) k.push_back(V(x.x, x.y, 0));
    std::vector<f2> o;
    for (auto x : curve(k, n)) o.push_back(simd_make_float2(x.x, x.y));
    return o;
}

// Tube along a path with a radius per point; `flat` squashes the section into an oval.
inline void tube(Mesh &m, const m4 &xf, const std::vector<f3> &path, const std::function<float(float)> &rad, int seg = 16, float flat = 1,
    bool caps = true) {
    Mesh b;
    b.mat = m.mat;
    size_t n = path.size();
    f3 T = unit(path[1] - path[0]), U = unit(cross(T, std::fabs(T.y) < .9f ? V(0, 1, 0) : V(1, 0, 0)));
    std::vector<uint32_t> start;
    for (size_t k = 0; k < n; k++) {
        f3 t = unit(path[std::min(n - 1, k + 1)] - path[k ? k - 1 : 0]);
        U = unit(U - t * dot(U, t));
        f3 W = cross(t, U);
        float r = rad(float(k) / (n - 1));
        start.push_back(uint32_t(b.p.size()));
        for (int j = 0; j <= seg; j++) {
            float a = TAU * j / seg;
            f3 d = U * std::cos(a) + W * std::sin(a) * flat;
            b.v(path[k] + d * r, unit(U * std::cos(a) * flat + W * std::sin(a)));
        }
        if (k)
            for (int j = 0; j < seg; j++) b.q(start[k - 1] + j, start[k - 1] + j + 1, start[k] + j + 1, start[k] + j);
    }
    if (caps)
        for (int e = 0; e < 2; e++) {
            size_t k = e ? n - 1 : 0;
            f3 N = unit(e ? path[n - 1] - path[n - 2] : path[0] - path[1]);
            uint32_t c = b.v(path[k], N), s = uint32_t(b.p.size());
            for (int j = 0; j <= seg; j++) b.v(b.p[start[k] + j], N);
            for (int j = 0; j < seg; j++) e ? b.t(c, s + j, s + j + 1) : b.t(c, s + j + 1, s + j);
        }
    m.add(b, xf);
}

// Star-shaped outline in XY pushed along Z with a rounded rim.
inline void slab(Mesh &m, const m4 &xf, const std::vector<f2> &o, float depth, float r, int q = 3) {
    Mesh b;
    b.mat = m.mat;
    size_t n = o.size();
    f2 c = simd_make_float2(0, 0);
    for (auto x : o) c += x / float(n);
    std::vector<f2> nn(n);
    for (size_t k = 0; k < n; k++) {
        f2 t = simd_normalize(o[(k + 1) % n] - o[(k + n - 1) % n]);
        nn[k] = simd_make_float2(t.y, -t.x);
    }
    std::vector<uint32_t> rows;
    float h = depth * .5f;
    for (int e = 0; e < 2; e++)
        for (int j = 0; j <= q; j++) {
            float a = PI * .5f * (e ? j : q - j) / q, z = e ? h - r + r * std::sin(a) : -h + r - r * std::sin(a),
                  in = r * (1 - std::cos(a));
            rows.push_back(uint32_t(b.p.size()));
            for (size_t k = 0; k <= n; k++) {
                f2 P = o[k % n] - nn[k % n] * in, N = nn[k % n] * std::cos(a);
                b.v(V(P.x, P.y, z), V(N.x, N.y, e ? std::sin(a) : -std::sin(a)));
            }
        }
    for (size_t w = 1; w < rows.size(); w++)
        for (size_t k = 0; k < n; k++)
            b.q(rows[w - 1] + uint32_t(k), rows[w - 1] + uint32_t(k) + 1, rows[w] + uint32_t(k) + 1, rows[w] + uint32_t(k));
    for (int e = 0; e < 2; e++) {
        uint32_t s = e ? rows.back() : rows.front(), mid = b.v(V(c.x, c.y, e ? h : -h), V(0, 0, e ? 1 : -1));
        for (uint32_t k = 0; k < n; k++) e ? b.t(mid, s + k, s + k + 1) : b.t(mid, s + k + 1, s + k);
    }
    m.add(b, xf);
}

// ---- signed distance surfaces -----------------------------------------------------------------
using Sdf = std::function<float(f3)>;
inline f3 sdfGrad(const Sdf &f, f3 p, float e) {
    const f3 a = V(1, -1, -1), b = V(-1, -1, 1), c = V(-1, 1, -1), d = V(1, 1, 1);
    return a * f(p + a * e) + b * f(p + b * e) + c * f(p + c * e) + d * f(p + d * e);
}
// Surface nets with the vertices pulled onto the surface, so flats stay flat and bevels stay crisp.
inline Mesh sdfMesh(const Sdf &f, f3 lo, f3 hi, float h, uint8_t mat = 0, float ne = 0) {
    int nx = int(std::ceil((hi.x - lo.x) / h)) + 1, ny = int(std::ceil((hi.y - lo.y) / h)) + 1, nz = int(std::ceil((hi.z - lo.z) / h)) + 1;
    std::vector<float> g(size_t(nx) * ny * nz);
    auto at = [&](int x, int y, int z) { return size_t(z) * ny * nx + size_t(y) * nx + x; };
    parallel(nz, [&](size_t z) {
        for (int y = 0; y < ny; y++)
            for (int x = 0; x < nx; x++) g[at(x, y, int(z))] = f(lo + V(x, y, z) * h);
    });
    std::vector<int> id(g.size(), -1);
    Mesh m;
    m.mat = mat;
    std::vector<f3> P;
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
                int n = 0;
                for (int e = 0; e < 3; e++)
                    for (int k = 0; k < 8; k++)
                        if (!(k & (1 << e))) {
                            float a = c[k], b = c[k | (1 << e)];
                            if ((a < 0) == (b < 0)) continue;
                            f3 A = V(k & 1, (k >> 1) & 1, k >> 2);
                            A[e] += a / (a - b);
                            q += A;
                            n++;
                        }
                id[at(x, y, z)] = int(P.size());
                P.push_back(lo + (V(x, y, z) + q / float(n)) * h);
            }
    std::vector<f3> N(P.size());
    if (ne <= 0) ne = h * .35f;
    parallel((P.size() + 1023) / 1024, [&](size_t b) {
        for (size_t k = b * 1024; k < std::min(P.size(), (b + 1) * 1024); k++) {
            f3 q = P[k];
            for (int it = 0; it < 3; it++) {
                float d = f(q);
                f3 gr = unit(sdfGrad(f, q, h * .2f));
                f3 st = gr * d;
                float l = len(st);
                if (l > h * .5f) st *= h * .5f / l;
                q -= st;
            }
            if (len(q - P[k]) < h * 1.1f) P[k] = q;
            N[k] = unit(sdfGrad(f, P[k], ne));
        }
    });
    for (size_t k = 0; k < P.size(); k++) m.v(P[k], N[k]);
    for (int z = 1; z + 1 < nz; z++)
        for (int y = 1; y + 1 < ny; y++)
            for (int x = 1; x + 1 < nx; x++) {
                bool a = g[at(x, y, z)] < 0;
                const int d[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
                for (int e = 0; e < 3; e++) {
                    bool b = g[at(x + d[e][0], y + d[e][1], z + d[e][2])] < 0;
                    if (a == b) continue;
                    int u = (e + 1) % 3, w = (e + 2) % 3;
                    auto cell = [&](int i, int j) {
                        return id[at(x - i * d[u][0] - j * d[w][0], y - i * d[u][1] - j * d[w][1], z - i * d[u][2] - j * d[w][2])];
                    };
                    int A = cell(1, 1), B = cell(0, 1), C = cell(0, 0), D = cell(1, 0);
                    if (A < 0 || B < 0 || C < 0 || D < 0) continue;
                    if (!a) std::swap(B, D);
                    if (simd_length_squared(m.p[A] - m.p[C]) < simd_length_squared(m.p[B] - m.p[D])) {
                        m.t(A, B, C);
                        m.t(A, C, D);
                    } else {
                        m.t(B, C, D);
                        m.t(B, D, A);
                    }
                }
            }
    return m;
}

// ---- distance helpers -------------------------------------------------------------------------
inline float sdBox(f3 p, f3 b) {
    f3 q = simd_abs(p) - b;
    return len(simd_max(q, V(0))) + std::min(simd_reduce_max(q), 0.f);
}
inline float sdBox2(float x, float y, float a, float b) {
    x = std::fabs(x) - a;
    y = std::fabs(y) - b;
    return std::hypot(std::max(x, 0.f), std::max(y, 0.f)) + std::min(std::max(x, y), 0.f);
}
// Box section with straight 45 degree bevels of width c.
inline float sdBevel2(float x, float y, float a, float b, float c) {
    return std::max(sdBox2(x, y, a, b), (std::fabs(x) + std::fabs(y) - (a + b - c)) * .70710678f);
}
}  // namespace gab
