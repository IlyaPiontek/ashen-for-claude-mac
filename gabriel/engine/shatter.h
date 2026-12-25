// GABRIEL · how a blow becomes shards.
// 1. A solid is divided in advance by a tree of cracks. A crack runs until it meets an older one, which is why broken
//    crockery is full of T-junctions and has no honeycomb in it.
// 2. The grains between the cracks are held together by thousands of small welds as stiff and as strong as the material.
// 3. The blow sends waves of stress through them, in steps of a fraction of a microsecond. Where the pull is more than the
//    material can hold, a weld breaks, and its load falls on the next one: that is a crack, and it runs by itself.
// 4. What is still welded together in the end is one shard, and it leaves with the speed the waves have given it.
#pragma once
#include "fracture.h"
#include <array>
#include <map>
#include <numeric>

namespace gab {
struct Cracks {
    template <class K> void keep(K &k) { k & cut & root & grains & amp & wave; }
    enum Kind { BRITTLE, ALONG, ACROSS };  // through clay · between the fibres of wood · through the fibres
    struct Cut {
        f3 o, n, t;  // a point on it, the way it faces, the way it runs
        float bend = 0, rough = 1;
        uint32_t seed = 0;
        int kid[2] = {~0, ~0};  // the tree behind either side; a grain is ~number
        Kind kind = BRITTLE;
    };
    std::vector<Cut> cut;
    int root = ~0, grains = 1;
    f3 amp = V(.50f, .11f, .030f) * .001f, wave = V(15, 2.8f, .75f) * .001f;
    // The furthest a crack strays from its plane.
    float reach(const Cut &c) const {
        return c.kind == ACROSS ? .021f * c.rough : c.kind == ALONG ? .0033f * c.rough : (amp.x + amp.y + amp.z) * c.rough;
    }
    static constexpr float STEEP = .30f;  // splinters are long and thin: across them distances shrink by about this much
    // On which side of a crack is p, and how far? The fine waves only matter close by.
    float side(const Cut &c, f3 p, bool smooth = false) const {
        const f3 d = p - c.o;
        const float s = dot(d, c.t), v = (dot(d, c.n) + c.bend * s * s) / std::sqrt(1 + 4 * c.bend * c.bend * s * s);
        if (smooth || std::fabs(v) > 4e-3f + reach(c)) return c.kind == ACROSS && !smooth ? v * STEEP : v;
        const f3 o = V(hash1(int(c.seed)), hash1(int(c.seed) + 7), hash1(int(c.seed) + 13)) * 90;
        if (c.kind == BRITTLE)
            return v + c.rough * (noise(p / wave.x + o) * amp.x + noise(p / wave.y + o) * amp.y + noise(p / wave.z + o) * amp.z);
        const f3 q = p * 1000.f;  // the fibres run along x
        if (c.kind == ALONG)      // follows them: long waves, and ridges that hardly change along the way
            return v + c.rough * .001f *
                           (noise(V(q.x / 95, q.y / 60, q.z / 60) + o) * 2.0f + noise(V(q.x / 34, q.y / 4.2f, q.z / 4.2f) + o) * .85f +
                               noise(V(q.x / 15, q.y / 1.5f, q.z / 1.5f) + o) * .34f);
        // tears them one by one, each at another place
        const float a = noise(V(q.x / 60, q.y / 7.5f, q.z / 7.5f) + o), b = noise(V(q.x / 40, q.y / 3.1f, q.z / 3.1f) + o),
                    e = noise(V(q.x / 26, q.y / 1.35f, q.z / 1.35f) + o);
        return (v + c.rough * .001f * (a * 11 + b * 6.5f + e * 3.0f)) * STEEP;
    }
    int grain(f3 p) const {
        int k = root;
        while (k >= 0) k = cut[k].kid[side(cut[k], p) > 0];
        return ~k;
    }
    // Signed distance to the border of a shard, negative inside. A shard is every grain of its group.
    float border(f3 p, const std::vector<int> &group, int g, float far) const {
        float in = far, out = far;
        auto walk = [&](auto &self, int k, float m) -> void {
            if (k < 0) {
                float &b = group[~k] == g ? in : out;
                b = std::min(b, m);
                return;
            }
            const float s = side(cut[k], p);
            for (int j : {s > 0, s <= 0}) {
                const float w = std::max(m, j ? -s : s);
                if (w < far && w < std::max(in, out)) self(self, cut[k].kid[j], w);
            }
        };
        walk(walk, root, -far);
        return in < 0 ? -out : in;
    }
    // The part of the tree that matters inside a ball, without the cracks that never opened there.
    Cracks near(f3 c, float r, const std::vector<int> &group, int g) const {
        Cracks o = *this;
        o.cut.clear();
        auto copy = [&](auto &self, int k) -> int {
            if (k < 0) return k;
            const float s = side(cut[k], c, true), m = r * 1.25f + 2 * reach(cut[k]);
            if (s > m) return self(self, cut[k].kid[1]);
            if (s < -m) return self(self, cut[k].kid[0]);
            const int a = self(self, cut[k].kid[0]), b = self(self, cut[k].kid[1]);
            if (a < 0 && b < 0 && (group[~a] == g) == (group[~b] == g)) return a;
            Cut q = cut[k];
            q.kid[0] = a;
            q.kid[1] = b;
            o.cut.push_back(q);
            return int(o.cut.size()) - 1;
        };
        o.root = copy(copy, root);
        return o;
    }
};

// Grows the tree of cracks over a shell given as a cloud of points on it. Around the places where the load enters, cracks run
// outwards like the rays of a star; farther out a piece breaks across its longest side, until it is as small as the
// energy at that distance demands.
struct Shell {
    std::vector<f3> p, n;  // points spread evenly over the middle of the wall, and which way it faces there
    float area = 0;        // surface each of them stands for
};
inline Cracks crackle(const Shell &S, const std::vector<f3> &hits, const std::function<float(f3)> &size, uint32_t seed) {
    Cracks K;
    Rng R(seed);
    struct Job {
        std::vector<int> id;
        int parent, kid;
    };
    std::vector<Job> todo(1);
    todo[0].id.resize(S.p.size());
    std::iota(todo[0].id.begin(), todo[0].id.end(), 0);
    todo[0].parent = -1;
    int grains = 0;
    auto link = [&](const Job &j, int k) { (j.parent < 0 ? K.root : K.cut[j.parent].kid[j.kid]) = k; };
    while (!todo.empty()) {
        Job j = std::move(todo.back());
        todo.pop_back();
        f3 c = V(0), m = V(0);
        for (int i : j.id) c += S.p[i], m += S.n[i];
        c /= float(j.id.size());
        m /= float(j.id.size());
        const float A = S.area * j.id.size(), want = size(c) * std::exp(.28f * R.g());
        bool done = A < want * want || j.id.size() < 24;
        for (int go = 0; go < 9 && !done; go++) {
            Cracks::Cut q;
            q.seed = R.u() >> 8;
            const bool round = len(m) < .45f;  // a whole cup faces everywhere at once: halve it first
            const f3 up = round ? V(0, 1, 0) : unit(m), u = unit(cross(up, std::fabs(up.y) < .9f ? V(0, 1, 0) : V(1, 0, 0))),
                     w = cross(up, u);
            float xx = 0, xy = 0, yy = 0;
            for (int i : j.id) {
                const float x = dot(S.p[i] - c, u), y = dot(S.p[i] - c, w);
                xx += x * x, xy += x * y, yy += y * y;
            }
            float ang = .5f * std::atan2(2 * xy, xx - yy);  // the long side
            f3 e = u * std::cos(ang) + w * std::sin(ang);
            float lo = 1e9f, hi = -1e9f;
            for (int i : j.id) {
                const float x = dot(S.p[i] - c, e);
                lo = std::min(lo, x), hi = std::max(hi, x);
            }
            const f3 *hit = nullptr;
            float span = 0, from = 0;
            for (auto &h : hits) {  // does the star of this load still have room for a ray through this piece?
                float d = 1e9f;
                std::vector<float> a;
                for (int i : j.id) {
                    const f3 r = S.p[i] - h;
                    d = std::min(d, len(r));
                    a.push_back(std::atan2(dot(r, w), dot(r, u)));
                }
                if (d > 4e-3f) continue;
                std::sort(a.begin(), a.end());
                float gap = a[0] + TAU - a.back(), start = a[0];
                for (size_t k = 1; k < a.size(); k++)
                    if (a[k] - a[k - 1] > gap) gap = a[k] - a[k - 1], start = a[k];
                if (TAU - gap > 48 * DEG && TAU - gap > span) hit = &h, span = TAU - gap, from = start;
            }
            if (hit) {
                const float a = from + span * R.f(.36f, .64f);
                q.o = *hit;
                q.t = u * std::cos(a) + w * std::sin(a);
                q.n = cross(up, q.t);
                q.bend = R.f(-1, 1) * 2.2f;
                q.rough = 1.15f;
            } else {
                const float a = R.g() * 17 * DEG;
                q.o = c + e * (hi - lo) * R.f(-.13f, .13f);
                q.n = unit(e * std::cos(a) + cross(up, e) * std::sin(a));
                q.t = cross(up, q.n);
                q.bend = R.f(-1, 1) * .30f / std::max(6e-3f, hi - lo);
                q.n = unit(q.n + up * R.f(-.22f, .22f));  // not quite square through the wall
            }
            Job s[2];
            for (int i : j.id) s[K.side(q, S.p[i]) > 0].id.push_back(i);
            const size_t least = std::max<size_t>(8, j.id.size() / 8);
            if (s[0].id.size() < least || s[1].id.size() < least) continue;
            const int me = int(K.cut.size());
            link(j, me);
            K.cut.push_back(q);
            for (int k = 0; k < 2; k++) {
                s[k].parent = me;
                s[k].kid = k;
                todo.push_back(std::move(s[k]));
            }
            goto next;
        }
        link(j, ~grains++);
    next:;
    }
    K.grains = grains;
    return K;
}

// Points spread as far from each other as possible: corners and rims first, which is where a shard touches the world.
inline std::vector<f3> farthest(const Mesh &m, int n) {
    std::vector<f3> o;
    if (m.p.empty()) return o;
    std::vector<float> d(m.p.size(), 1e9f);
    size_t b = 0;
    for (size_t i = 0; i < m.p.size(); i++)
        if (simd_length_squared(m.p[i]) > simd_length_squared(m.p[b])) b = i;
    for (int k = 0; k < n; k++) {
        o.push_back(m.p[b]);
        float mx = -1;
        for (size_t i = 0; i < m.p.size(); i++) {
            d[i] = std::min(d[i], simd_length_squared(m.p[i] - o.back()));
            if (d[i] > mx) mx = d[i], b = i;
        }
        if (mx < 1e-9f) break;
    }
    return o;
}

// Meshes what is inside `sd` and inside `edge`, both in metres, negative inside, trusted up to `far`. The same method as
// cutMesh, but empty and full regions are skipped in blocks, and the rest runs on all cores.
inline CutResult carve(const std::function<float(f3)> &sd, const std::function<float(f3)> &edge, uint8_t skin, uint8_t torn, f3 lo, f3 hi,
    float h, float density, float far, const std::function<f3(f3, int)> &attr, const std::function<f3(f3)> &normal = {}) {
    CutResult R;
    const int nx = int(std::ceil((hi.x - lo.x) / h)) + 2, ny = int(std::ceil((hi.y - lo.y) / h)) + 2,
              nz = int(std::ceil((hi.z - lo.z) / h)) + 2;
    std::vector<float> g(size_t(nx) * ny * nz);
    auto at = [&](int x, int y, int z) { return (size_t(z) * ny + y) * nx + x; };
    auto con = [&](int k, f3 p) { return k ? edge(p) : sd(p); };
    auto top = [&](f3 p, int &k) {
        const float a = sd(p), b = a > far ? -far : edge(p);
        k = b > a;
        return std::max(a, b);
    };
    const int K = 6, bz = (nz + K - 1) / K;
    const float safe = h * K * .87f * 1.35f;
    parallel(bz, [&](size_t Z) {
        for (int Y = 0; Y < ny; Y += K)
            for (int X = 0; X < nx; X += K) {
                const int z0 = int(Z) * K, z1 = std::min(nz, z0 + K), y1 = std::min(ny, Y + K), x1 = std::min(nx, X + K);
                int k;
                const float m = far > safe ? top(lo + V(X + K * .5f - .5f, Y + K * .5f - .5f, z0 + K * .5f - .5f) * h, k) : 0;
                const bool skip = std::fabs(m) > safe;
                for (int z = z0; z < z1; z++)
                    for (int y = Y; y < y1; y++)
                        for (int x = X; x < x1; x++) g[at(x, y, z)] = skip ? m : top(lo + V(x, y, z) * h, k);
            }
    });
    for (int z = 0; z < nz; z++)
        for (int y = 0; y < ny; y++)
            for (int x = 0; x < nx; x++) {
                if (x == 2 && y > 1 && z > 1 && y < ny - 1 && z < nz - 1) x = nx - 1;
                R.open += g[at(x, y, z)] < 0;
            }
    // mass properties by summing soft voxels
    struct Sum {
        double m = 0, x = 0, y = 0, z = 0, xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, zx = 0;
    };
    std::vector<Sum> part(nz);
    parallel(nz, [&](size_t z) {
        Sum &s = part[z];
        for (int y = 0; y < ny; y++)
            for (int x = 0; x < nx; x++) {
                const double w = sat(.5f - g[at(x, y, int(z))] / h);
                if (w <= 0) continue;
                const f3 p = V(x, y, z) * h;
                s.m += w, s.x += w * p.x, s.y += w * p.y, s.z += w * p.z;
                s.xx += w * p.x * p.x, s.yy += w * p.y * p.y, s.zz += w * p.z * p.z;
                s.xy += w * p.x * p.y, s.yz += w * p.y * p.z, s.zx += w * p.z * p.x;
            }
    });
    Sum t;
    for (auto &s : part)
        t.m += s.m, t.x += s.x, t.y += s.y, t.z += s.z, t.xx += s.xx, t.yy += s.yy, t.zz += s.zz, t.xy += s.xy, t.yz += s.yz, t.zx += s.zx;
    if (t.m > 0) {
        const double x = t.x / t.m, y = t.y / t.m, z = t.z / t.m, k = double(h) * h * h * density, e = t.m * h * h / 6;
        const double xx = t.xx - t.m * x * x, yy = t.yy - t.m * y * y, zz = t.zz - t.m * z * z, xy = t.xy - t.m * x * y,
                     yz = t.yz - t.m * y * z, zx = t.zx - t.m * z * x;
        R.mass.m = float(t.m * k);
        R.mass.c = lo + V(float(x), float(y), float(z));
        R.mass.I.columns[0] = V((yy + zz + e) * k, -xy * k, -zx * k);
        R.mass.I.columns[1] = V(-xy * k, (xx + zz + e) * k, -yz * k);
        R.mass.I.columns[2] = V(-zx * k, -yz * k, (xx + yy + e) * k);
    }
    {
        const int s = std::max(1, int(std::lround(.001f / h)));
        Field &F = R.field;
        F.lo = lo;
        F.h = h * s;
        F.nx = (nx - 1) / s + 1, F.ny = (ny - 1) / s + 1, F.nz = (nz - 1) / s + 1;
        F.d.resize(size_t(F.nx) * F.ny * F.nz);
        for (int z = 0; z < F.nz; z++)
            for (int y = 0; y < F.ny; y++)
                for (int x = 0; x < F.nx; x++) F.d[(size_t(z) * F.ny + y) * F.nx + x] = g[at(x * s, y * s, z * s)];
    }
    // one vertex in every cell that the surface passes through
    std::vector<std::vector<std::pair<size_t, f3>>> found(nz);
    parallel(nz - 1, [&](size_t Z) {
        const int z = int(Z);
        for (int y = 0; y + 1 < ny; y++)
            for (int x = 0; x + 1 < nx; x++) {
                float c[8];
                int s = 0;
                for (int k = 0; k < 8; k++) c[k] = g[at(x + (k & 1), y + ((k >> 1) & 1), z + (k >> 2))], s += c[k] < 0;
                if (s == 0 || s == 8) continue;
                f3 q = V(0);
                int m = 0;
                for (int e = 0; e < 3; e++)
                    for (int k = 0; k < 8; k++)
                        if (!(k & (1 << e))) {
                            const float a = c[k], b = c[k | (1 << e)];
                            if ((a < 0) == (b < 0)) continue;
                            f3 A = V(k & 1, (k >> 1) & 1, k >> 2);
                            A[e] += a / (a - b);
                            q += A;
                            m++;
                        }
                found[z].push_back({at(x, y, z), lo + (V(x, y, z) + q / float(m)) * h});
            }
    });
    std::vector<int> id(g.size(), -1);
    std::vector<f3> P;
    for (auto &f : found)
        for (auto &q : f) id[q.first] = int(P.size()), P.push_back(q.second);
    auto grad = [&](int k, f3 p, float e) {
        const f3 o[4] = {V(1, -1, -1), V(-1, -1, 1), V(-1, 1, -1), V(1, 1, 1)};
        f3 r = V(0);
        for (auto q : o) r += q * con(k, p + q * e);
        return r / (4 * e);
    };
    const size_t B = 256;
    parallel((P.size() + B - 1) / B, [&](size_t c) {
        for (size_t i = c * B; i < std::min(P.size(), (c + 1) * B); i++) {
            const f3 p0 = P[i];
            f3 p = p0;
            for (int it = 0; it < 6; it++) {
                float v[2] = {sd(p), edge(p)};
                const float mx = std::max(v[0], v[1]);
                float moved = 0;
                for (int k = 0; k < 2; k++)
                    if (v[k] > mx - .8f * h && std::fabs(v[k]) < 1.3f * h) {
                        const f3 G = grad(k, p, h * .12f);
                        f3 st = G * ((moved > 0 ? con(k, p) : v[k]) / std::max(.05f, simd_length_squared(G)));
                        const float l = len(st);
                        if (l > .6f * h) st *= .6f * h / l;
                        p -= st;
                        moved += l;
                    }
                if (moved < h * .004f) break;
            }
            P[i] = len(p - p0) > 1.5f * h ? p0 : p;
        }
    });
    struct Tri {
        int v[3], k;
    };
    std::vector<std::vector<Tri>> tri(nz);
    parallel(nz - 1, [&](size_t Z) {
        const int z = int(Z), d[3][3] = {{1, 0, 0}, {0, 1, 0}, {0, 0, 1}};
        if (!z) return;
        auto put = [&](int a, int b, int c) {
            const f3 fn = cross(P[b] - P[a], P[c] - P[a]);
            if (simd_length_squared(fn) < 1e-20f) return;
            int k;
            top((P[a] + P[b] + P[c]) / 3.f, k);
            tri[z].push_back({{a, b, c}, k});
        };
        for (int y = 1; y + 1 < ny; y++)
            for (int x = 1; x + 1 < nx; x++) {
                const bool a = g[at(x, y, z)] < 0;
                for (int e = 0; e < 3; e++) {
                    if (a == (g[at(x + d[e][0], y + d[e][1], z + d[e][2])] < 0)) continue;
                    const int u = (e + 1) % 3, w = (e + 2) % 3;
                    auto cl = [&](int i, int j) {
                        return id[at(x - i * d[u][0] - j * d[w][0], y - i * d[u][1] - j * d[w][1], z - i * d[u][2] - j * d[w][2])];
                    };
                    int A = cl(1, 1), Q = cl(0, 1), C = cl(0, 0), D = cl(1, 0);
                    if (A < 0 || Q < 0 || C < 0 || D < 0) continue;
                    if (!a) std::swap(Q, D);
                    if (simd_length_squared(P[A] - P[C]) < simd_length_squared(P[Q] - P[D])) put(A, Q, C), put(A, C, D);
                    else put(Q, C, D), put(Q, D, A);
                }
            }
    });
    // one vertex per surface that uses it: the glaze keeps its smooth normal right up to the broken edge
    std::vector<int> name(P.size() * 2, -1);
    std::vector<std::pair<int, int>> uses;
    Mesh &M = R.mesh;
    for (auto &z : tri)
        for (auto &q : z) {
            uint32_t v[3];
            for (int i = 0; i < 3; i++) {
                int &n = name[size_t(q.v[i]) * 2 + q.k];
                if (n < 0) n = int(uses.size()), uses.push_back({q.v[i], q.k});
                v[i] = uint32_t(n);
            }
            M.mat = q.k ? torn : skin;
            M.t(v[0], v[1], v[2]);
        }
    M.p.resize(uses.size());
    M.n.resize(uses.size());
    M.a.resize(uses.size());
    parallel((uses.size() + B - 1) / B, [&](size_t c) {
        for (size_t i = c * B; i < std::min(uses.size(), (c + 1) * B); i++) {
            const f3 p = P[uses[i].first];
            const int k = uses[i].second;
            M.p[i] = p;
            M.n[i] = !k && normal ? normal(p) : unit(grad(k, p, h * .3f));
            M.a[i] = attr(p, k);
        }
    });
    return R;
}

// What a material can take, asked for the direction a weld faces: stiffness, strength in tension, in shear, and crushing.
struct Stuff {
    float rho, E, pull, shear, crush;
};
struct Weld {
    int a, b;
    f3 ra, rb, n;  // from the centre of either grain; from a to b
    float area, kn, kt, pull, shear, crush, broke = 1e9f, give = 0, damp = 0;
    bool gone = false;
};
struct Bonded {
    struct Grain {
        Mass m;
        f3 x, v = {0, 0, 0}, w = {0, 0, 0}, f, q;
        quat r = simd_quaternion(0.f, 0.f, 0.f, 1.f);
        simd_float3x3 R = matrix_identity_float3x3, iI;
        f3 lo = {1e9f, 1e9f, 1e9f}, hi = {-1e9f, -1e9f, -1e9f};
        bool fixed = false;
    };
    std::vector<Grain> g;
    std::vector<Weld> w;
    std::vector<int> into;  // slivers that were joined to a neighbour: the grain each one now belongs to
    struct Foot {
        int g;
        f3 r;
        float k, gap = 0;   // how far it may sink before it finds something below
        bool held = false;  // a screw: it pulls back in every direction
        float grip = 0;     // friction
        float most = 1e9f;  // what is below carries no more than that, and then it gives way
    };
    std::vector<Foot> foot;  // what it stands on
    struct Press {           // where the load touches
        int g;               // the grain, and the spot on it, seen from its centre
        f3 r;
        float k;            // how stiff the touch is
        f3 at;              // the same spot, seen from the centre of the load
        f3 n = {0, -1, 0};  // which way the load pushes there
        float gap = 0;      // how far the two are still apart
        float give = 1;     // how much stiffer it is on the way back: crushed rubble returns little of what went into it
        float sunk = 0;
    };
    std::vector<Press> press;
    struct Load {                                   // what comes down: a stiff body that falls, slides and tips in one upright plane
        float kg = 0, heft = 1, rub = 0, calm = 0;  // its mass, how hard it is to turn, its friction, and what slows it down besides
        // Friction inside what carries it: the share of the force that holds it wherever it stops. A torn board does not throw back what
        // broke it, because its strips are wedged into each other.
        float dry = 0;
        f3 x = {0, 0, 0}, v = {0, 0, 0}, axis = {0, 0, 1};
        float turn = 0, spin = 0;
    } load;
    float t = 0, dt = 1e-7f;
    float weigh = 0, calm = 0;               // gravity on the grains; what the air and the material swallow, per second
    double lost = 0, peak = 0, pushing = 0;  // energy that went into new surface, highest force, force on the load right now
    float Gc = 30;                           // energy that a square metre of crack costs

    // Samples the solid on a grid: every voxel belongs to a grain, every face between two grains is a piece of weld.
    void build(const std::function<float(f3)> &sd, const std::function<int(f3)> &grain, int grains, f3 lo, f3 hi, float h, f3 clump,
        const std::function<Stuff(f3)> &stuff, float sliver = 1.6e-8f) {
        const int nx = int((hi.x - lo.x) / h) + 1, ny = int((hi.y - lo.y) / h) + 1, nz = int((hi.z - lo.z) / h) + 1;
        std::vector<int> id(size_t(nx) * ny * nz, -1);
        auto at = [&](int x, int y, int z) { return (size_t(z) * ny + y) * nx + x; };
        auto pos = [&](int x, int y, int z) { return lo + V(x, y, z) * h; };
        parallel(nz, [&](size_t z) {
            for (int y = 0; y < ny; y++)
                for (int x = 0; x < nx; x++) {
                    const f3 p = pos(x, y, int(z));
                    if (sd(p) < 0) id[at(x, y, int(z))] = grain(p);
                }
        });
        std::vector<size_t> count(grains, 0);
        for (int k : id)
            if (k >= 0) count[k]++;
        // slivers would need steps too small to pay for: each joins the neighbour it shares most of its wall with
        into.resize(grains);
        std::iota(into.begin(), into.end(), 0);
        const size_t least = std::max<size_t>(4, size_t(sliver / (h * h * h)));
        std::vector<std::map<int, int>> touch(grains);
        auto faces = [&](const std::function<void(int, int, f3, int)> &f) {
            for (int z = 0; z < nz; z++)
                for (int y = 0; y < ny; y++)
                    for (int x = 0; x < nx; x++) {
                        const int a = id[at(x, y, z)];
                        if (a < 0) continue;
                        const int n[3] = {x + 1 < nx ? id[at(x + 1, y, z)] : -1, y + 1 < ny ? id[at(x, y + 1, z)] : -1,
                            z + 1 < nz ? id[at(x, y, z + 1)] : -1};
                        for (int k = 0; k < 3; k++)
                            if (n[k] >= 0 && n[k] != a) f(a, n[k], pos(x, y, z) + V(k == 0, k == 1, k == 2) * h * .5f, k);
                    }
        };
        faces([&](int a, int b, f3, int) { touch[a][b]++, touch[b][a]++; });
        for (int k = 0; k < grains; k++)
            if (count[k] && count[k] < least) {
                int best = -1, n = 0;
                for (auto &q : touch[k])
                    if (q.second > n && count[q.first] >= least) best = q.first, n = q.second;
                if (best >= 0) into[k] = best;
            }
        for (int &k : id)
            if (k >= 0) k = into[k];
        g.assign(grains, Grain());
        struct Sum {
            double m = 0, x = 0, y = 0, z = 0, xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, zx = 0;
        };
        std::vector<Sum> s(grains);
        for (int z = 0; z < nz; z++)
            for (int y = 0; y < ny; y++)
                for (int x = 0; x < nx; x++) {
                    const int k = id[at(x, y, z)];
                    if (k < 0) continue;
                    const f3 p = pos(x, y, z);
                    Sum &q = s[k];
                    g[k].lo = simd_min(g[k].lo, p), g[k].hi = simd_max(g[k].hi, p);
                    q.m++, q.x += p.x, q.y += p.y, q.z += p.z;
                    q.xx += double(p.x) * p.x, q.yy += double(p.y) * p.y, q.zz += double(p.z) * p.z;
                    q.xy += double(p.x) * p.y, q.yz += double(p.y) * p.z, q.zx += double(p.z) * p.x;
                }
        const float rho = stuff(V(1, 0, 0)).rho;
        for (int k = 0; k < grains; k++) {
            Sum &q = s[k];
            if (q.m < 1) continue;
            const double u = double(h) * h * h * rho, x = q.x / q.m, y = q.y / q.m, z = q.z / q.m, e = q.m * h * h / 6;
            const double xx = q.xx - q.m * x * x, yy = q.yy - q.m * y * y, zz = q.zz - q.m * z * z, xy = q.xy - q.m * x * y,
                         yz = q.yz - q.m * y * z, zx = q.zx - q.m * z * x;
            Mass &m = g[k].m;
            m.m = float(q.m * u);
            m.c = V(x, y, z);
            m.I.columns[0] = V((yy + zz + e) * u, -xy * u, -zx * u);
            m.I.columns[1] = V(-xy * u, (xx + zz + e) * u, -yz * u);
            m.I.columns[2] = V(-zx * u, -yz * u, (xx + yy + e) * u);
            const float tr = (m.I.columns[0].x + m.I.columns[1].y + m.I.columns[2].z) / 3;
            g[k].iI = simd_mul(1 / tr, simd_inverse(simd_mul(1 / tr, m.I)));
            g[k].x = m.c;
        }
        // the sum of the faces between two grains is the area of the crack between them, however crooked the voxels are
        struct Clump {
            f3 p = {0, 0, 0}, s = {0, 0, 0};
            int n = 0;
        };
        std::map<std::array<int, 5>, Clump> cl;
        faces([&](int a, int b, f3 p, int k) {
            f3 s = V(k == 0, k == 1, k == 2) * h * h;
            if (a > b) std::swap(a, b), s = -s;
            Clump &c = cl[{a, b, int(std::floor(p.x / clump.x)), int(std::floor(p.y / clump.y)), int(std::floor(p.z / clump.z))}];
            c.p += p;
            c.s += s;
            c.n++;
        });
        for (auto &[key, c] : cl) {
            const float A = len(c.s);
            if (A < .3f * h * h) continue;
            Weld q;
            q.a = key[0];
            q.b = key[1];
            const f3 p = c.p / float(c.n);
            q.n = c.s / A;
            q.ra = p - g[q.a].x;
            q.rb = p - g[q.b].x;
            q.area = A;
            const Stuff m = stuff(q.n);
            const float L = std::max(1.5e-3f, std::fabs(dot(g[q.b].x - g[q.a].x, q.n)));
            q.kn = m.E * A / L;
            q.kt = .4f * q.kn;
            q.pull = m.pull * A;
            q.shear = m.shear * A;
            q.crush = m.crush * A;
            w.push_back(q);
        }
    }
    void flaws(uint32_t seed, float modulus) {  // no two spots are equally strong (Weibull)
        Rng R(seed);
        for (auto &q : w) {
            const float s = std::pow(-std::log(std::max(1e-6f, R.f())), 1 / modulus);
            q.pull *= s;
            q.shear *= s;
        }
    }
    // The step must be shorter than the time a wave needs to cross the smallest grain. Grains too light for `least` seconds are
    // given just enough mass to allow it.
    void prepare(float safety = .32f, float least = 0) {
        std::vector<double> k(g.size(), 0);
        for (auto &q : w) k[q.a] += q.kn, k[q.b] += q.kn;
        for (auto &f : foot) k[f.g] += f.k;
        for (auto &p : press) k[p.g] += p.k;
        double best = 1;
        if (least > 0)
            for (size_t i = 0; i < g.size(); i++) {
                Mass &m = g[i].m;
                const float need = float(k[i] * sq_(least / safety));
                if (m.m <= 0 || m.m >= need) continue;
                const float up = need / m.m;
                m.m = need;
                m.I = simd_mul(up, m.I);
                g[i].iI = simd_mul(1 / up, g[i].iI);
            }
        for (size_t i = 0; i < g.size(); i++)
            if (g[i].m.m > 0 && k[i] > 0 && !g[i].fixed) best = std::min(best, std::sqrt(g[i].m.m / k[i]));
        dt = float(best * safety);
        for (auto &q : w) q.damp = .10f * std::sqrt(q.kn * g[q.a].m.m * g[q.b].m.m / (g[q.a].m.m + g[q.b].m.m));
    }
    // Part of the bend stays, at each spot as much as `part` says: torn fibres jam and do not find their way back. That share of the
    // strain is forgotten, in the welds that hold, in the torn faces that are wedged into each other, and in what stopped it all from below.
    void set(const std::function<float(f3)> &part) {
        for (auto &q : w) {
            if (q.gone) continue;
            const Grain &a = g[q.a], &b = g[q.b];
            const f3 d = (b.x + simd_mul(b.R, q.rb)) - (a.x + simd_mul(a.R, q.ra));
            const float s = part(a.m.c + q.ra);
            if (q.broke <= t) {
                const float in = dot(d, simd_mul(a.R, q.n)) + q.give;
                if (in < 0) q.give -= in * s;
                continue;
            }
            q.ra += simd_mul(simd_transpose(a.R), d * (s * .5f));
            q.rb -= simd_mul(simd_transpose(b.R), d * (s * .5f));
        }
        for (auto &p : foot) {
            const Grain &a = g[p.g];
            const float y = (a.x + simd_mul(a.R, p.r)).y - (a.m.c + p.r).y + p.gap;
            if (p.gap > 0 && y < 0) p.gap -= y * part(a.m.c + p.r);
        }
    }
    struct Share {
        std::vector<f3> F;
        int cracks = 0;
        double lost = 0;
    };
    std::vector<Share> share;
    float slip = .12e-3f;  // how deep two broken faces may press into each other before they count as slid past
    int step() {
        int cracks = 0;
        t += dt;
        // Every core adds up its own share of the forces; the shares are then summed in a fixed order.
        const int parts = w.size() > 9000 ? 5 : 1;
        if (int(share.size()) != parts) share.resize(parts);
        auto work = [&](size_t c) {
            Share &S = share[c];
            S.F.assign(g.size() * 2, V(0));
            S.cracks = 0;
            S.lost = 0;
            for (size_t i = w.size() * c / parts, e = w.size() * (c + 1) / parts; i < e; i++) {
                Weld &q = w[i];
                if (q.gone) continue;
                const bool whole = q.broke > t;
                const Grain &a = g[q.a], &b = g[q.b];
                const f3 pa = simd_mul(a.R, q.ra), pb = simd_mul(b.R, q.rb), d = (b.x + pb) - (a.x + pa), n = simd_mul(a.R, q.n);
                const float along = dot(d, n), dn = along + q.give;
                if (!whole && dn >= 0) continue;
                const f3 off = d - n * along;
                // two broken faces that have slid past each other no longer meet: the pile solver takes over from here
                if (!whole && (dn < -slip || simd_length_squared(off) > .25f * q.area)) {
                    q.gone = true;
                    continue;
                }
                const f3 u = (b.v + cross(b.w, pb)) - (a.v + cross(a.w, pa));
                const float un = dot(u, n);
                float fn = q.kn * dn;
                f3 ft = off * q.kt;
                if (whole) {
                    const float s = std::max(0.f, fn) / q.pull, r = simd_length_squared(ft) / (q.shear * q.shear);
                    if (s * s + r > 1) {
                        q.broke = t;
                        S.cracks++;
                        S.lost += Gc * q.area;
                        continue;
                    }
                } else {
                    const float l = len(ft), most = .55f * std::fabs(fn);
                    if (l > most) ft *= most / l;
                }
                if (fn < -q.crush) q.give += (-fn - q.crush) / q.kn, fn = -q.crush;  // crushed for good
                float N = fn + q.damp * un;
                if (!whole) N = std::min(N, 0.f);  // broken faces can push, never pull
                const f3 F = n * N + ft + (u - n * un) * (whole ? .6f * q.damp : 0.f);
                S.F[q.a * 2] += F;
                S.F[q.b * 2] -= F;
                S.F[q.a * 2 + 1] += cross(pa, F);
                S.F[q.b * 2 + 1] -= cross(pb, F);
            }
        };
        if (parts > 1) parallel(parts, work);
        else work(0);
        for (size_t i = 0; i < g.size(); i++) {
            g[i].f = g[i].q = V(0);
            for (auto &S : share) g[i].f += S.F[i * 2], g[i].q += S.F[i * 2 + 1];
        }
        for (auto &S : share) cracks += S.cracks, lost += S.lost;
        for (auto &p : foot) {
            Grain &a = g[p.g];
            const f3 r = simd_mul(a.R, p.r);
            if (p.held) {
                const f3 F = ((a.m.c + p.r) - (a.x + r)) * p.k - (a.v + cross(a.w, r)) * (.10f * std::sqrt(p.k * a.m.m));
                a.f += F;
                a.q += cross(r, F);
                continue;
            }
            float y = (a.x + r).y - (a.m.c + p.r).y + p.gap;
            if (y >= 0) continue;
            if (-y * p.k > p.most) p.gap -= y + p.most / p.k, y = -p.most / p.k;
            const f3 v = a.v + cross(a.w, r), side = V(v.x, 0, v.z);
            f3 F = V(0, -y * p.k - .05f * std::sqrt(p.k * a.m.m) * v.y, 0);
            F -= side * std::min(.10f * std::sqrt(p.k * a.m.m) + p.grip * F.y / std::max(.02f, len(side)), .3f * a.m.m / dt);
            a.f += F;
            a.q += cross(r, F);
        }
        double sum = 0;
        const float co = std::cos(load.turn), si = std::sin(load.turn);
        f3 back = V(0), twist = V(0);
        for (auto &p : press) {
            Grain &a = g[p.g];
            const f3 r = simd_mul(a.R, p.r), up = load.axis * dot(load.axis, p.at),
                     arm = up + (p.at - up) * co + cross(load.axis, p.at) * si;
            const float in = dot(p.n, load.x + arm - p.at - (a.x + r - a.m.c - p.r)) - p.gap;
            p.sunk = std::max(p.sunk, in);
            const float f = std::min(in, p.give * (in - p.sunk * (1 - 1 / p.give))) * p.k;
            if (f <= 0) continue;
            f3 F = p.n * f;
            if (load.rub > 0) {
                f3 u = load.v + cross(load.axis, arm) * load.spin - a.v - cross(a.w, r);
                u -= p.n * dot(p.n, u);
                F += u * (load.rub * f / std::max(.02f, len(u)));
            }
            sum += f;
            a.f += F;
            a.q += cross(r, F);
            back -= F;
            twist -= cross(arm, F);
        }
        peak = std::max(peak, sum);
        pushing = sum;
        if (load.dry > 0) {
            const float most = load.dry * float(sum), arm = .035f, creep = .002f;  // slower than this it counts as held
            back -= load.v * (most / std::max(creep, len(load.v)));
            twist -= load.axis * (load.spin * most * arm / std::max(creep / arm, std::fabs(load.spin)));
        }
        if (load.kg > 0) {
            load.v += (back / load.kg - V(0, 9.81f, 0) - load.v * load.calm) * dt;
            load.spin += (dot(load.axis, twist) / load.heft - load.spin * load.calm) * dt;
        }
        load.x += load.v * dt;
        load.turn += load.spin * dt;
        const float keep = 1 - calm * dt;
        for (auto &a : g) {
            if (a.m.m <= 0 || a.fixed) continue;
            a.v = a.v * keep + a.f * (dt / a.m.m);
            a.v.y -= weigh * dt;
            a.w *= keep;
            a.x += a.v * dt;
            a.w += simd_mul(a.R, simd_mul(a.iI, simd_mul(simd_transpose(a.R), a.q))) * dt;
            if (len(a.w) * dt > 1e-9f) {
                a.r = simd_normalize(simd_add(a.r, simd_mul(.5f * dt, simd_mul(simd_quaternion(a.w.x, a.w.y, a.w.z, 0.f), a.r))));
                a.R = simd_matrix3x3(a.r);
            }
        }
        return cracks;
    }
    // Which grains still hold together? Returns the shard of every grain; two grains part when most of what joined them is gone.
    std::vector<int> shards(int &n, float hold = .4f) const {
        std::map<std::pair<int, int>, std::pair<float, float>> j;
        for (auto &q : w) {
            auto &s = j[{q.a, q.b}];
            s.first += q.area;
            if (q.broke > t) s.second += q.area;
        }
        std::vector<int> up(g.size());
        std::iota(up.begin(), up.end(), 0);
        std::function<int(int)> top = [&](int k) { return up[k] == k ? k : up[k] = top(up[k]); };
        for (auto &[k, s] : j)
            if (s.second > hold * s.first) up[top(k.first)] = top(k.second);
        std::vector<int> name(g.size(), -1), o(g.size(), -1);
        n = 0;
        for (size_t k = 0; k < g.size(); k++) {
            const int r = top(int(into[k]));
            if (g[into[k]].m.m <= 0) continue;
            if (name[r] < 0) name[r] = n++;
            o[k] = name[r];
        }
        return o;
    }
    // One shard as a rigid body: where its centre went, how it turned, how fast it leaves.
    struct Flight {
        f3 c, x, turn, v, w;
        float m = 0;
    };
    std::vector<Flight> flight(const std::vector<int> &of, int n) const { return flight(g, of, n); }
    static std::vector<Flight> flight(const std::vector<Grain> &g, const std::vector<int> &of, int n) {
        std::vector<Flight> o(n);
        std::vector<simd_float3x3> I(n, simd_diagonal_matrix(V(0)));
        for (auto &q : o) q.c = q.x = q.turn = q.v = q.w = V(0);
        for (size_t k = 0; k < g.size(); k++)
            if (g[k].m.m > 0) {
                Flight &q = o[of[k]];
                q.m += g[k].m.m;
                q.c += g[k].m.c * g[k].m.m;
                q.x += g[k].x * g[k].m.m;
                q.v += g[k].v * g[k].m.m;
            }
        for (auto &q : o) q.c /= q.m, q.x /= q.m, q.v /= q.m;
        for (size_t k = 0; k < g.size(); k++)
            if (g[k].m.m > 0) {
                Flight &q = o[of[k]];
                const float m = g[k].m.m;
                const f3 d = g[k].m.c - q.c, e = g[k].x - q.x;
                const float a = simd_length_squared(d);
                simd_float3x3 J = g[k].m.I;
                for (int c = 0; c < 3; c++) {
                    f3 u = -d * d[c];
                    u[c] += a;
                    J.columns[c] += u * m;
                }
                I[of[k]] = simd_add(I[of[k]], J);
                const float s = std::min(1.f, 2 * std::acos(std::min(1.f, std::fabs(g[k].r.vector.w)))), l = len(g[k].r.vector.xyz);
                const f3 th = l > 1e-9f ? g[k].r.vector.xyz * (s / l * (g[k].r.vector.w < 0 ? -1 : 1)) : V(0);
                q.turn += cross(d, e - d) * m + simd_mul(g[k].m.I, th);
                q.w += cross(e, g[k].v - q.v) * m + simd_mul(g[k].m.I, g[k].w);
            }
        for (int k = 0; k < n; k++) {
            const float u = (I[k].columns[0].x + I[k].columns[1].y + I[k].columns[2].z) / 3;
            const simd_float3x3 J = simd_mul(1 / u, simd_inverse(simd_mul(1 / u, I[k])));
            o[k].turn = simd_mul(J, o[k].turn);
            o[k].w = simd_mul(J, o[k].w);
        }
        return o;
    }
};
}  // namespace gab
