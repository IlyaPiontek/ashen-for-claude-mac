// GABRIEL · people. A head from the ICT face kit (average of scans, 100 ways to differ, 53 expressions), made smooth, creased, coloured
// and grown over with hair. Everything that is painted or grown is placed on the average head, `home`, so it fits every person.
//   tools/people.py makes given/people/head.bin from the kit.  Metres, y up, the face looks along +z.
#pragma once
#include "gabriel.h"
#include <map>
#include <unordered_map>

namespace gab {
struct Kit {
    uint32_t n = 0, nf = 0, nt = 0, ids = 0, exs = 0;
    std::vector<f3> base;
    std::vector<uint32_t> f;  // four corners each; a triangle repeats its last one
    std::vector<float> scale;
    std::vector<int16_t> d;
    std::map<std::string, int> ex;
    enum { FACE = 9230, HEAD = 11144, MOUTH = 13226, SOCKETS = 14034, GUMS = 17006, TEETH = 21496, FLUID = 24692, FLUID_END = 25018 };  // where each part of the quads ends
    bool load(const std::string &path) {
        FILE *o = fopen(path.c_str(), "rb");
        if (!o) return fprintf(stderr, "no head at %s: tools/people.py makes it\n", path.c_str()), false;
        uint32_t h[6];
        bool ok = fread(h, 4, 6, o) == 6 && h[0] == 0x4e535250;
        n = h[1], nf = h[2], nt = h[3], ids = h[4], exs = h[5];
        ok = ok && n < 1000000 && nf < 1000000 && nt < 1000000 && ids + exs < 1000;
        if (ok) {
            std::vector<float> b(3 * n);
            ok = fread(b.data(), 4, b.size(), o) == b.size();
            for (uint32_t k = 0; k < n; k++) base.push_back(V(b[3 * k], b[3 * k + 1], b[3 * k + 2]));
            f.resize(4 * nf);
            ok = ok && fread(f.data(), 4, f.size(), o) == f.size() && !fseek(o, 16l * nf + 8l * nt, SEEK_CUR);
            scale.resize(ids + exs), d.resize(size_t(3) * n * (ids + exs));
            for (uint32_t k = 0; ok && k < ids + exs; k++) ok = fread(&scale[k], 4, 1, o) == 1 && fread(&d[size_t(3) * n * k], 2, 3 * n, o) == 3 * n;
            for (uint32_t k = 0; ok && k < exs; k++) {
                char c[25] = {};
                ok = fread(c, 1, 24, o) == 24;
                ex[c] = int(ids + k);
            }
            for (uint32_t c : f) ok = ok && c < n;
        }
        fclose(o);
        if (!ok) fprintf(stderr, "%s is not a head\n", path.c_str()), n = 0;
        return ok;
    }
    void bend(std::vector<f3> &p, int k, float w) const {
        const int16_t *q = &d[size_t(3) * n * k];
        const float s = w * scale[k] / 32767;
        for (uint32_t i = 0; i < n; i++) p[i] += V(q[3 * i], q[3 * i + 1], q[3 * i + 2]) * s;
    }
    std::vector<f3> person(const std::vector<float> &who, const std::vector<std::pair<const char *, float>> &face = {}) const {
        std::vector<f3> p = base;
        for (size_t k = 0; k < who.size() && k < ids; k++) if (who[k] != 0) bend(p, int(k), who[k]);
        for (auto &e : face) {
            auto it = ex.find(e.first);
            if (it == ex.end()) fprintf(stderr, "no expression %s\n", e.first);
            else bend(p, it->second, e.second);
        }
        return p;
    }
};

// A net of quads whose points carry where they are and where they would be on the average head.
struct Net {
    std::vector<f3> p, home;
    std::vector<uint32_t> f;
    void take(const std::vector<f3> &P, const std::vector<f3> &H, const std::vector<uint32_t> &F, size_t a, size_t b) {
        std::unordered_map<uint32_t, uint32_t> id;
        for (size_t k = 4 * a; k < 4 * b; k++) {
            const size_t q = k & ~size_t(3);
            if (F[q] == F[q + 1] && F[q] == F[q + 2]) continue;  // cut away
            auto r = id.try_emplace(F[k], uint32_t(p.size()));
            if (r.second) p.push_back(P[F[k]]), home.push_back(H[F[k]]);
            f.push_back(r.first->second);
        }
    }
    // Catmull and Clark: every quad becomes four, and the whole gets round. Open edges stay where they are.
    void smooth() {
        const size_t nf = f.size() / 4, nv = p.size();
        struct E { uint64_t k; uint32_t at; };
        std::vector<E> e(4 * nf);
        parallel(nf, [&](size_t q) {
            for (int c = 0; c < 4; c++) {
                const uint64_t a = f[4 * q + c], b = f[4 * q + (c + 1) % 4];
                e[4 * q + c] = {a == b ? ~0ull : a < b ? a << 32 | b : b << 32 | a, uint32_t(4 * q + c)};
            }
        });
        std::sort(e.begin(), e.end(), [](const E &a, const E &b) { return a.k < b.k; });
        std::vector<uint32_t> of(4 * nf, 0);
        std::vector<std::pair<uint32_t, uint32_t>> ends;
        std::vector<uint8_t> open;
        for (size_t i = 0; i < e.size() && e[i].k != ~0ull;) {
            size_t j = i;
            while (j < e.size() && e[j].k == e[i].k) of[e[j++].at] = uint32_t(ends.size());
            ends.push_back({uint32_t(e[i].k >> 32), uint32_t(e[i].k)}), open.push_back(j - i != 2), i = j;
        }
        const size_t ne = ends.size();
        std::vector<uint32_t> g;
        g.reserve(16 * nf);
        for (size_t q = 0; q < nf; q++)
            for (int c = 0; c < 4; c++) {
                const uint32_t *v = &f[4 * q];
                if (v[c] == v[(c + 1) % 4]) continue;  // the empty side of a triangle
                int b = (c + 3) % 4;
                if (v[b] == v[c]) b = (b + 3) % 4;
                g.insert(g.end(), {v[c], uint32_t(nv + of[4 * q + c]), uint32_t(nv + ne + q), uint32_t(nv + of[4 * q + b])});
            }
        auto round = [&](std::vector<f3> &x) {
            std::vector<f3> y(nv + ne + nf, V(0)), F(nv, V(0)), R(nv, V(0)), O(nv, V(0));
            std::vector<float> n(nv, 0), o(nv, 0);
            for (size_t q = 0; q < nf; q++) {
                f3 s = V(0);
                float w = 0;
                for (int c = 0; c < 4; c++) if (f[4 * q + c] != f[4 * q + (c + 1) % 4]) s += x[f[4 * q + c]], w++;
                y[nv + ne + q] = s / w;
                for (int c = 0; c < 4; c++) if (f[4 * q + c] != f[4 * q + (c + 1) % 4]) F[f[4 * q + c]] += s / w, y[nv + of[4 * q + c]] += s / w;
            }
            for (size_t k = 0; k < ne; k++) {
                const uint32_t a = ends[k].first, b = ends[k].second;
                const f3 m = (x[a] + x[b]) * .5f;
                R[a] += m, R[b] += m, n[a]++, n[b]++;
                if (open[k]) O[a] += m, O[b] += m, o[a]++, o[b]++, y[nv + k] = m;
                else y[nv + k] = (x[a] + x[b] + y[nv + k]) * .25f;
            }
            for (size_t v = 0; v < nv; v++) y[v] = o[v] == 2 ? x[v] * .5f + O[v] * .25f : o[v] > 0 || n[v] < 2 ? x[v] : (F[v] / n[v] + 2 * R[v] / n[v] + (n[v] - 3) * x[v]) / n[v];
            x = std::move(y);
        };
        round(p), round(home);
        f = std::move(g);
    }
    std::vector<f3> normals() const {
        std::vector<f3> n(p.size(), V(0));
        for (size_t q = 0; q < f.size(); q += 4) {
            const f3 N = cross(p[f[q + 2]] - p[f[q]], p[f[q + 3]] - p[f[q + 1]]);
            for (int c = 0; c < 4; c++) n[f[q + c]] += N;
        }
        for (auto &x : n) x = unit(x);
        return n;
    }
    Mesh mesh(uint8_t mat, const std::function<f3(size_t)> &a = nullptr) const {
        Mesh m;
        m.mat = mat, m.p = p, m.n = normals(), m.a.assign(p.size(), V(0));
        if (a) parallel((p.size() + 4095) / 4096, [&](size_t b) { for (size_t k = b * 4096; k < std::min(p.size(), (b + 1) * 4096); k++) m.a[k] = a(k); });
        m.i.reserve(f.size() * 3 / 2), m.m.reserve(f.size() / 2);
        for (size_t q = 0; q < f.size(); q += 4) {
            const uint32_t *v = &f[q];
            if (simd_length_squared(p[v[0]] - p[v[2]]) < simd_length_squared(p[v[1]] - p[v[3]])) m.t(v[0], v[1], v[2]), m.t(v[0], v[2], v[3]);
            else m.t(v[1], v[2], v[3]), m.t(v[1], v[3], v[0]);
        }
        return m;
    }
};

// ---- skin ------------------------------------------------------------------------------------------------------------------------
// Millimetres on the average head from here on: x to its left, y up (nostrils at 0, mouth at -34, eyes at 35), z to the front.
inline float blob(f3 q, f3 c, f3 r) { return std::exp(-simd_length_squared((q - c) / r)); }
inline f3 sided(f3 q) { return V(std::fabs(q.x), q.y, q.z); }
struct Cells { float near, next; f3 at; uint32_t id; };
inline Cells cells(f3 p) {  // the two nearest of points strewn over space, one in each cube
    const int X = int(std::floor(p.x)), Y = int(std::floor(p.y)), Z = int(std::floor(p.z));
    Cells c = {9, 9, V(0), 0};
    for (int x = X - 1; x <= X + 1; x++)
        for (int y = Y - 1; y <= Y + 1; y++)
            for (int z = Z - 1; z <= Z + 1; z++) {
                const uint32_t h = hash3(x, y, z);
                const f3 q = V(x + (h & 1023) / 1024.f, y + ((h >> 10) & 1023) / 1024.f, z + (h >> 20) / 4096.f);
                const float d = simd_length_squared(q - p);
                if (d < c.near) c.next = c.near, c.near = d, c.at = q, c.id = h;
                else if (d < c.next) c.next = d;
            }
    c.near = std::sqrt(c.near), c.next = std::sqrt(c.next);
    return c;
}
// Lines that a life has drawn, as strokes on the average face.
struct Lines {
    struct Seg { f3 a, b; float wa, wb, da, db; int id; };
    std::vector<Seg> s;
    std::unordered_map<uint64_t, std::vector<int>> at;
    std::vector<f3> front;
    int strokes = 0;
    static constexpr float C = 8;
    static uint64_t key(int x, int y, int z) { return uint64_t(x + 512) << 40 | uint64_t(y + 512) << 20 | uint64_t(z + 512); }
    void face(const Net &n) { for (f3 q : n.home) if (q.z > 0) front.push_back(q * 1000); }
    f3 lift(float x, float y) const {
        f3 b = V(x, y, 0);
        float m = 1e9f;
        for (f3 q : front) {
            const float d = sq_(q.x - x) + sq_(q.y - y) - .02f * q.z;
            if (d < m) m = d, b = q;
        }
        return V(x, y, b.z);
    }
    // depth and half width in millimetres; `both`: the other half of the face has one too, a little different
    void stroke(std::vector<std::pair<float, float>> p, float depth, float width, bool both = true, uint32_t seed = 1) {
        for (int side = 0; side < (both ? 2 : 1); side++) {
            Rng R(seed * 31 + side + strokes * 7);
            Track X, Y;
            const float jx = R.f(-.9f, .9f), jy = R.f(-.9f, .9f), k = R.f(.75f, 1.15f), ph = R.f(0, 50);
            for (size_t i = 0; i < p.size(); i++) X.k.push_back({float(i), p[i].first + jx}), Y.k.push_back({float(i), p[i].second + jy + R.f(-.5f, .5f)});
            float L = 0;
            for (size_t i = 1; i < p.size(); i++) L += std::hypot(p[i].first - p[i - 1].first, p[i].second - p[i - 1].second);
            const int n = std::max(4, int(L / 1.2f));
            f3 last = V(0);
            float lw = 0, ld = 0;
            for (int i = 0; i <= n; i++) {
                const float t = float(i) / n, u = t * (p.size() - 1), w = std::sin(PI * std::pow(mix(.06f, .97f, t), .8f)), m = 1 + .35f * noise(V(t * L * .16f, ph, 3));
                const float wob = noise(V(t * L * .10f, ph, 0)) * .9f;
                f3 q = lift((side ? -1 : 1) * X(u) + wob * .5f, Y(u) + wob);
                const float d = depth * k * m * std::sqrt(std::max(w, 0.f)), ww = width * mix(.55f, 1.f, w);
                if (i) {
                    const int id = int(s.size());
                    s.push_back({last, q, lw, ww, ld, d, strokes});
                    const f3 lo = simd_min(last, q) - V(C), hi = simd_max(last, q) + V(C);
                    for (int x = int(std::floor(lo.x / C)); x <= int(std::floor(hi.x / C)); x++)
                        for (int y = int(std::floor(lo.y / C)); y <= int(std::floor(hi.y / C)); y++)
                            for (int z = int(std::floor(lo.z / C)); z <= int(std::floor(hi.z / C)); z++) at[key(x, y, z)].push_back(id);
                }
                last = q, lw = ww, ld = d;
            }
            strokes++;
        }
    }
    float operator()(f3 q) const {  // how far the skin lies above (or below) itself, mm
        auto it = at.find(key(int(std::floor(q.x / C)), int(std::floor(q.y / C)), int(std::floor(q.z / C))));
        if (it == at.end()) return 0;
        float h = 0, best = 1e9f, bh = 0;
        int id = -1;
        for (int k : it->second) {
            const Seg &g = s[k];
            if (g.id != id) h += bh, best = 1e9f, bh = 0, id = g.id;
            const f3 d = g.b - g.a;
            const float t = sat(dot(q - g.a, d) / std::max(dot(d, d), 1e-6f)), r = len(q - g.a - d * t), w = mix(g.wa, g.wb, t);
            if (r / w < best) best = r / w, bh = mix(g.da, g.db, t) * (-.42f * std::exp(-sq_(best / .55f)) - .58f * std::exp(-sq_(best / 1.7f)) + .16f * std::exp(-sq_((best - 3.6f) / 1.5f)));
        }
        return h + bh;
    }
};
inline float lipMask(f3 q) {  // 1 on the red of the lips
    const float u = std::fabs(q.x) / 24;
    if (u > 1 || q.z < 80) return 0;
    const float top = -26.6f - 7.2f * u * u - 1.2f * std::exp(-sq_(q.x / 3.2f)), low = -44.5f + 10.f * std::pow(u, 2.4f), e = .7f + .5f * noise(q * .5f);
    return step01(-e, e, top - q.y) * step01(-e, e, q.y - low);
}
struct SkinLook { float blood = 1, brown = 1, age = 1; uint32_t seed = 7; };
// Height in mm, and the attributes of TEX_SKIN: blood, melanin, wetness.
inline float relief(f3 q, const Lines &L, const SkinLook &k) {
    const f3 a = sided(q);
    const float lip = lipMask(q), lid = blob(a, V(32.5f, 35, 92), V(15, 9, 14)), nose = blob(a, V(0, 8, 118), V(20, 20, 18)), cheek = blob(a, V(40, 2, 88), V(24, 22, 26)),
                brow = blob(a, V(0, 78, 95), V(60, 24, 40)), neck = step01(-78, -100, q.y);
    float h = L(q) * k.age * (1 - lip);
    const f3 warp = q + .35f * noise3(q * .45f);
    h += .16f * noise(warp * .17f) + .10f * noise(warp * .42f) + .05f * noise(warp * .95f);
    // pores: open on nose and cheeks, hardly any on the lids
    const float open = (.35f + .9f * nose + .75f * cheek + .3f * brow) * (1 - lip) * (1 - .85f * lid) * (1 - .6f * neck);
    const Cells p = cells(warp * mix(1.25f, .95f, nose));
    h -= open * .15f * (.4f + 1.2f * ((p.id >> 5) & 255) / 255.f) * std::exp(-sq_(p.near / .24f));
    // and the net of fine lines between them, coarser with age
    const f3 st = V(1, 1 + .5f * brow + .3f * neck, 1);
    const Cells n1 = cells(warp * st * 1.55f + V(9)), n2 = cells(warp * st * 3.1f + V(3));
    const float net = (.55f + .45f * noise(q * .12f)) * (1 - lip);
    h -= net * (.060f * k.age * step01(.20f, 0, n1.next - n1.near) + .024f * step01(.20f, 0, n2.next - n2.near));
    if (lip > 0) h += lip * (-.16f * std::pow(sat(.5f + .7f * noise(V(q.x * .95f + .6f * noise(q * .3f), q.y * .13f, 5))), 3.f) + .03f * noise(q * 1.7f));
    return h;
}
inline f3 tint(f3 q, float rim, const SkinLook &k) {
    const f3 a = sided(q);
    const float lip = lipMask(q), nose = blob(a, V(0, 4, 122), V(19, 14, 18)), cheek = blob(a, V(42, 4, 84), V(20, 17, 26)), ear = blob(a, V(84, 8, -4), V(12, 30, 20)),
                socket = blob(a, V(31, 33, 90), V(19, 12, 16)), under = blob(a, V(30, 25, 92), V(13, 5, 12)), chin = blob(a, V(0, -60, 100), V(16, 12, 20)), brow = blob(a, V(0, 80, 95), V(56, 24, 40));
    float blood = .8f + .95f * nose + .75f * cheek + 1.0f * ear + .25f * chin + .15f * socket + .45f * under + .10f * brow;
    const float veins = step01(.10f, 0, std::fabs(noise(q * .75f + 2.f * noise3(q * .22f)))) * (.8f * nose + .55f * cheek);
    blood *= 1 + .5f * veins + .30f * noise(q * .09f) + .16f * noise(q * .35f);
    float brown = .85f + .25f * brow + .30f * socket + .2f * noise(q * .06f + V(k.seed)) + .12f * noise(q * .4f);
    const Cells f = cells(q * .20f + V(k.seed * 3.f));  // spots the sun has left
    if ((f.id & 3) == 0) brown *= 1 + (.35f + .5f * ((f.id >> 4) & 15) / 15.f) * step01(.26f, .14f, f.near + .05f * noise(q * 1.1f));
    blood = mix(blood, 2.6f, .85f * lip), brown = mix(brown, .95f, lip);
    blood = mix(blood, 1.9f, rim), brown = mix(brown, .45f, rim);
    return V(sat(.25f * blood * k.blood), sat(.25f * brown * k.brown), std::max(.14f * lip, .60f * rim));
}

// ---- eyes --------------------------------------------------------------------------------------------------------------------------
struct Eye { f3 c; float r; };  // centre, and the radius of the white
inline Eye eyeOf(const std::vector<f3> &p, bool left) {  // the ball that fits the back of the white best
    const int a = left ? 21451 : 23021, b = a + 770;
    float z0 = 1e9f;
    for (int i = a; i < b; i++) z0 = std::min(z0, p[i].z);
    simd_double4x4 A = {};
    simd_double4 y = {};
    f3 m = V(0);
    for (int i = a; i < b; i++) m += p[i] / 770.f;
    for (int i = a; i < b; i++)
        if (p[i].z < z0 + .014f) {
            const f3 q = (p[i] - m) * 100;
            const simd_double4 v = simd_make_double4(q.x, q.y, q.z, 1);
            for (int j = 0; j < 4; j++) A.columns[j] += v * v[j];
            y += v * double(simd_length_squared(q));
        }
    const simd_double4 s = simd_mul(simd_inverse(A), y);
    const f3 c = V(s.x, s.y, s.z) * .5f;
    return {m + c * .01f, std::sqrt(float(s.w) + simd_length_squared(c)) * .01f * 1.02f};
}
// White and iris in one mesh (attributes: colour), the cornea in another. They look along +z and sit at 0, for a ball of radius 1.
struct EyeLook { f3 outer = V(.17f, .215f, .235f), inner = V(.34f, .27f, .15f), ring = V(.035f, .05f, .065f); float pupil = 1.75f; uint32_t seed = 3; };
inline void eyeball(Mesh &ball, Mesh &iris, Mesh &cornea, const EyeLook &k) {
    const float R = 15.45f, c = 9.3f, rc = 8.25f, TOP = 100 * DEG, EDGE = 29.5f * DEG;  // millimetres on an average eye
    auto shell = [&](float th) { const float s = c * std::sin(th); return s < rc ? smax(R, c * std::cos(th) + std::sqrt(rc * rc - s * s), 1.1f) : R; };
    auto put = [&](Mesh &m, int nu, int nv, const std::function<std::pair<f3, f3>(float, float)> &f) {  // f(turn, v): place, colour
        const size_t b = m.p.size();
        Mesh g;
        g.mat = m.mat, g.p.resize(size_t(nu + 1) * (nv + 1)), g.n.resize(g.p.size()), g.a.resize(g.p.size());
        parallel(nv + 1, [&](size_t v) {
            for (int u = 0; u <= nu; u++) {
                auto r = f(TAU * (u % nu) / nu, float(v) / nv);
                g.p[v * (nu + 1) + u] = r.first / R, g.a[v * (nu + 1) + u] = V(std::sqrt(r.second.x), std::sqrt(r.second.y), std::sqrt(r.second.z));
            }
        });
        for (int v = 0; v < nv; v++) for (int u = 0; u < nu; u++) { const uint32_t i = v * (nu + 1) + u; g.q(i, i + nu + 1, i + nu + 2, i + 1); }
        g.smoothNormals();
        for (int v = 0; v <= nv; v++) { const size_t i = size_t(v) * (nu + 1); g.n[i] = g.n[i + nu] = unit(g.n[i] + g.n[i + nu]); }
        (void)b;
        m.add(g);
    };
    auto dir = [](float a, float th) { return V(std::sin(th) * std::cos(a), std::sin(th) * std::sin(a), std::cos(th)); };
    // veins wander from the corners towards the iris and get thinner
    const int W = 2048, H = 700;
    std::vector<float> red(size_t(W) * H, 0);
    Rng G(k.seed);
    for (int i = 0; i < 90; i++) {
        const bool out = i & 1;
        float a = (out ? 0 : PI) + G.g() * .55f, th = G.f(70, 98) * DEG, w = G.f(.020f, .062f), s = G.f(.35f, 1.f), turn = 0;
        const float end = G.f(33, 60) * DEG;
        const uint32_t id = G.u() & 1023;
        for (float l = 0; th > end && l < 26; l += .03f) {
            turn = 1.0f * noise(V(l * .8f, id, 0)) + .8f * noise(V(l * 2.6f, id, 4));
            th -= .03f / R * std::cos(turn), a += .03f / R * std::sin(turn) / std::sin(th);
            const float ww = w * (1 - .6f * l / 26);
            const int y0 = int((th - EDGE) / (TOP - EDGE) * H), x0 = int(std::floor(a / TAU * W));
            for (int y = y0 - 2; y <= y0 + 2; y++) for (int x = x0 - 3; x <= x0 + 3; x++) if (y >= 0 && y < H) {
                const float dy = ((y + .5f) / H * (TOP - EDGE) + EDGE - th) * R, dx = ((x + .5f) / W * TAU - a) * R * std::sin(th);
                float &q = red[size_t(y) * W + ((x % W) + W) % W];
                q = std::max(q, s * std::exp(-(dx * dx + dy * dy) / (2 * ww * ww)));
            }
        }
    }
    put(ball, W, H, [&](float a, float v) {
        const float th = mix(EDGE, TOP, v);
        const f3 d = dir(a, th), p = d * shell(th);
        const int x = int(a / TAU * W + .5f) % W, y = std::min(H - 1, int(v * H));
        const float side = std::fabs(d.x), pink = step01(.45f, 1.f, side) * .5f + .08f, near = step01(40 * DEG, 30.5f * DEG, th + .02f * noise(d * 9));
        f3 col = mix(V(.70f, .63f, .56f), V(.62f, .40f, .33f), pink + .10f * noise(d * 5));
        col = mix(col, V(.50f, .16f, .11f), .75f * red[size_t(y) * W + x]);
        return std::make_pair(p, mix(col, V(.075f, .078f, .085f), .9f * near));
    });
    const float zi = 12.35f;
    put(ball, 1024, 24, [&](float a, float v) {  // where the white dives under the cornea
        const f3 d = dir(a, EDGE), p0 = d * shell(EDGE);
        const float r0 = std::hypot(p0.x, p0.y), r = mix(6.15f, r0, v), z = mix(zi - .1f, p0.z, std::pow(v, .75f));
        return std::make_pair(V(std::cos(a) * r, std::sin(a) * r, z), mix(k.ring, V(.075f, .078f, .085f), step01(.45f, 1.f, v)));
    });
    put(iris, 2048, 420, [&](float a, float v) {
        const float wob = 1 + .025f * noise(V(std::cos(a) * 2.2f, std::sin(a) * 2.2f, 1)), pr = k.pupil * wob, x = std::cos(a), y = std::sin(a);
        if (v < .12f) { const float r = pr * v / .12f; return std::make_pair(V(x * r, y * r, zi - .35f), V(.0015f)); }
        const float u = (v - .12f) / .88f, r = mix(pr, 6.25f, u);
        const float col = 2.95f + .30f * noise(V(x * 3, y * 3, 7));  // the collarette
        const float fine = noise(V(x * 34, y * 34, r * .55f)), thick = noise(V(x * 13 + .5f * noise(V(x * 4, y * 4, r)), y * 13, r * .38f + 9)), hair = std::fabs(noise(V(x * 21, y * 21, r * .30f + 4)));
        const float crypt = step01(.16f, .42f, noise(V(x * 5.5f, y * 5.5f, r * .85f + 2))) * step01(2.2f, 3.f, r) * step01(5.2f, 4.2f, r);
        const float folds = step01(4.1f, 5.2f, r) * std::sin(r * 7 + 1.5f * noise(V(x * 3, y * 3, 2)));
        float z = zi + .35f * step01(6.2f, col, r) - .25f * step01(col, pr, r) + .16f * std::exp(-sq_((r - col) / .28f)) + .055f * fine + .10f * thick - .22f * crypt + .03f * folds + .09f * step01(pr + .3f, pr, r) * (1 + .7f * noise(V(x * 18, y * 18, 3)));
        f3 c = mix(k.inner, k.outer, step01(col - .35f, col + .9f, r + .5f * thick));
        c *= std::exp(.55f * fine + .75f * thick - .35f * step01(.16f, 0.f, hair)) * (1 - .55f * crypt);
        c = mix(c, k.ring, .92f * step01(5.05f, 6.1f, r + .22f * thick));
        c = mix(c, V(.03f, .022f, .015f), step01(pr + .28f, pr + .02f, r));
        return std::make_pair(V(x * r, y * r, z), simd_clamp(c, V(.0015f), V(.9f)));
    });
    put(cornea, 512, 160, [&](float a, float v) { const float th = v * (EDGE + 1.6f * DEG); return std::make_pair(dir(a, th) * (shell(th) - .05f * step01(EDGE - .8f * DEG, EDGE + 1.6f * DEG, th)), V(1)); });
}

// ---- hair --------------------------------------------------------------------------------------------------------------------------
struct Strand { float length = .01f, width = .00004f, lift = .6f, curl = .3f, limp = .3f; f3 way = {0, -1, 0}, colour = {.05f, .03f, .02f}; };
inline f3 hairColour(float black, float red) {  // what a thick bundle of such hairs looks like, from its two pigments
    const f3 s = black * V(.419f, .697f, 1.37f) + red * V(.187f, .4f, 1.05f);
    return V(std::exp(-5.9f * std::sqrt(s.x)), std::exp(-5.9f * std::sqrt(s.y)), std::exp(-5.9f * std::sqrt(s.z)));
}
// A bent tube of three sides. The engine finds the direction of the hair from the normals, so keep their order.
inline void strand(Mesh &m, f3 p, f3 n, const Strand &h, Rng &G, int seg = 7) {
    f3 way = unit(h.way - n * dot(h.way, n)), d = unit(way * (1 - h.lift) + n * h.lift);
    const f3 at = V(std::sqrt(h.colour.x), std::sqrt(h.colour.y), std::sqrt(h.colour.z)), side = cross(n, way);
    const float a1 = G.g() * h.curl, a2 = G.g() * h.curl, ph = G.f(0, TAU);
    const f3 root = p;
    p -= n * .0003f;
    f3 e = unit(cross(d, V(.31f, .87f, .41f)));
    uint32_t last = 0;
    for (int j = 0; j <= seg; j++) {
        e = unit(e - d * dot(e, d));
        const f3 g = cross(d, e);
        const float t = float(j) / seg, w = .5f * h.width * (j == seg ? .3f : 1 - .3f * t * t);
        uint32_t v0 = 0;
        for (int q = 0; q < 3; q++) {
            const f3 o = e * std::cos(q * TAU / 3) + g * std::sin(q * TAU / 3);
            const uint32_t v = m.v(p + o * w, o, at);
            if (!q) v0 = v;
        }
        if (j) for (int q = 0; q < 3; q++) m.q(last + q, last + (q + 1) % 3, v0 + (q + 1) % 3, v0 + q);
        last = v0;
        p += d * (h.length / seg);
        const float out = dot(p - root, n);
        d = unit(d + (way * h.limp + side * (a1 * std::cos(ph + 2.4f * j)) + n * (a2 * std::sin(ph + 2.4f * j) - .25f * h.limp)) * (3.f / seg));
        if (out < .0004f) d = unit(d - n * std::min(0.f, dot(d, n)) + n * .12f);
    }
}
// Strews roots over a net: `f` says for a place on the average head how many there are on a square centimetre, and what grows there.
inline size_t grow(Mesh &m, const Net &net, uint32_t seed, const std::function<float(f3)> &dense, const std::function<Strand(f3, f3, Rng &)> &f, int seg = 7) {
    const std::vector<f3> nn = net.normals();
    const size_t B = 64, Q = net.f.size() / 4;
    std::vector<Mesh> part(B);
    for (auto &x : part) x.mat = m.mat;
    parallel(B, [&](size_t b) {
        Rng G(seed * 1009 + b);
        for (size_t q = Q * b / B; q < Q * (b + 1) / B; q++) {
            const uint32_t *v = &net.f[4 * q];
            const f3 mid = (net.home[v[0]] + net.home[v[2]]) * 500;
            const float d = dense(mid);
            if (d <= 0) continue;
            const float area = .5f * len(cross(net.p[v[2]] - net.p[v[0]], net.p[v[3]] - net.p[v[1]])) * 1e4f, want = d * area;
            const int k = int(want) + (G.f() < want - std::floor(want));
            for (int i = 0; i < k; i++) {
                const float a = G.f(), c = G.f(), w[4] = {(1 - a) * (1 - c), a * (1 - c), a * c, (1 - a) * c};
                f3 p = V(0), h = V(0), n = V(0);
                for (int j = 0; j < 4; j++) p += net.p[v[j]] * w[j], h += net.home[v[j]] * w[j], n += nn[v[j]] * w[j];
                strand(part[b], p, unit(n), f(h * 1000, unit(n), G), G, seg);
            }
        }
    });
    size_t t = 0;
    for (auto &x : part) t += x.p.size() / (3 * (seg + 1)), m.add(x);
    return t;
}

// The edge of the lids, as points of the kit in order around the eye.
inline std::vector<uint32_t> lidLine(const Kit &K, bool left) {
    std::map<std::pair<uint32_t, uint32_t>, int> e;
    const int a = left ? Kit::FLUID : 24855, b = left ? 24855 : Kit::FLUID_END;
    for (int q = a; q < b; q++)
        for (int c = 0; c < 4; c++) {
            const uint32_t u = K.f[4 * q + c], v = K.f[4 * q + (c + 1) % 4];
            if (u != v) e[{std::min(u, v), std::max(u, v)}]++;
        }
    std::map<uint32_t, std::vector<uint32_t>> next;
    for (auto &x : e) if (x.second == 1) next[x.first.first].push_back(x.first.second), next[x.first.second].push_back(x.first.first);
    std::vector<uint32_t> best;
    std::map<uint32_t, bool> seen;
    for (auto &x : next) {
        std::vector<uint32_t> l;
        for (uint32_t c = x.first; !seen[c];) {
            seen[c] = true, l.push_back(c);
            for (uint32_t k : next[c]) if (!seen[k]) { c = k; break; }
        }
        if (l.size() > best.size()) best = l;
    }
    return best;
}
inline void lashes(Mesh &m, const Kit &K, const std::vector<f3> &p, bool left, f3 colour, uint32_t seed) {
    const auto l = lidLine(K, left);
    const Eye E = eyeOf(p, left);
    const float s = left ? 1 : -1;
    f3 in = V(9), out = V(-9);
    for (uint32_t k : l) { if (s * p[k].x < s * in.x || in.x == 9) in = p[k]; if (s * p[k].x > s * out.x || out.x == -9) out = p[k]; }
    Rng G(seed);
    for (size_t i = 0; i < l.size(); i++) {
        const f3 a = p[l[i]], b = p[l[(i + 1) % l.size()]];
        for (float want = len(b - a) * 1000 * 7.5f; want > 0; want--) {
            if (want < 1 && G.f() > want) break;
            const f3 q = mix(a, b, G.f());
            const float u = (q.x - in.x) / (out.x - in.x);
            const bool up = q.y > mix(in.y, out.y, u);
            if (u < (up ? .12f : .22f) || (!up && G.f() < .5f)) continue;
            Strand h;
            const f3 n = unit(q - E.c);
            h.way = unit(V(s * (u - .42f) * 1.5f, up ? 1.f : -1.f, up ? .25f : .1f) + .16f * V(G.g(), G.g(), G.g()));
            h.length = (up ? mix(.0055f, .0092f, step01(.1f, .7f, u)) : .0048f) * G.f(.65f, 1.1f), h.width = up ? .000075f : .00006f, h.lift = up ? .86f : .75f, h.limp = up ? .30f : .20f, h.curl = .05f, h.colour = colour;
            strand(m, q + n * .0004f + V(0, up ? .0007f : -.0006f, 0), n, h, G, 10);
        }
    }
}
}  // namespace gab
