// The Stubborn Egg · the hammer. It is drawn as forged steel and built as a teacup.
#include "film.h"
#include "fracture.h"
#include "parts.h"

static float lut(const float (*t)[2], int n, float x) {
    if (x <= t[0][0]) return t[0][1];
    for (int i = 1; i < n; i++)
        if (x <= t[i][0]) return mix(t[i - 1][1], t[i][1], (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]));
    return t[n - 1][1];
}
static float soft(const float (*t)[2], int n, float x, float r) {  // the same profile after a few heats: no crease stays sharp
    return (lut(t, n, x - r) + 2 * lut(t, n, x - r * .5f) + 2 * lut(t, n, x) + 2 * lut(t, n, x + r * .5f) + lut(t, n, x + r)) / 8;
}
#define LUT(t, x) lut(t, int(sizeof t / sizeof *t), x)
#define SOFT(t, x) soft(t, int(sizeof t / sizeof *t), x, 2.6f)
static const float AX[][2] = {{-64, 13.6f}, {-62.2f, 15.5f}, {-51, 15.5f}, {-47, 13.4f}, {-41, 11.7f}, {-31, 11.9f}, {-24, 13.8f},
    {-19, 15.2f}, {0, 15.2f}, {14, 14.2f}, {24, 11}};
static const float AZ[][2] = {{-64, 13.6f}, {-62.2f, 15.5f}, {-51, 15.5f}, {-47, 13.4f}, {-41, 11.7f}, {-31, 11.7f}, {-24, 12.6f},
    {-19, 13.4f}, {0, 13.8f}, {14, 13.4f}, {24, 12}};
static const float BV[][2] = {{-47, 7.8f}, {-41, 6.8f}, {-30, 6.6f}, {-22, 4.2f}, {0, 3.6f}, {20, 4}};
static const float CT[][2] = {{-.2f, 13}, {0, 12.6f}, {.2f, 10.2f}, {.4f, 7.4f}, {.65f, 4.6f}, {.85f, 2.7f}, {1, 1.5f}};
static const float CW[][2] = {{-.2f, 13.2f}, {0, 13.4f}, {.3f, 14.6f}, {.6f, 15.8f}, {1, 14.6f}};
constexpr float CX = 57, CY = 7, CR = 57, SWEEP = 77 * DEG;  // the claws follow one arc towards the handle

static float clawPar(f3 q) {
    float a = std::atan2(q.y - CY, CX - q.x);
    return a / SWEEP;
}
static float clawSd(f3 q) {
    float dx = q.x - CX, dy = q.y - CY, rho = std::hypot(dx, dy), s = clawPar(q), dr = rho - CR;
    if (q.y < CY) {
        s = (q.y - CY) / 60;
        dr = -(q.x - 0);
    }
    float T = LUT(CT, s), W = LUT(CW, s), b = std::min(T, 3.4f) * .8f, d = sdBevel2(dr - (13 - T) * .30f, q.z, T, W, b);
    d = std::max(d, (s - 1) * SWEEP * CR);
    d = std::max(d, -14 - q.y + 6);
    float n = .25f + 5.6f * step01(.28f, 1.02f, s);
    if (s > .1f) d = smax(d, std::min(n - std::fabs(q.z), (s - .30f) * SWEEP * CR), 1.0f);  // the V between the claws
    return d * .92f;
}
float headSdf(f3 p) {
    f3 q = p / MM;
    float y = q.y, k = step01(-54, -46, y), a = mix(LUT(AX, y), SOFT(AX, y), k), b = mix(LUT(AZ, y), SOFT(AZ, y), k), c = SOFT(BV, y),
          circ = std::hypot(q.x, q.z) - a, box = sdBevel2(q.x, q.z, a, b, c), d = mix(circ, box, step01(-50, -44, y));
    d = std::max(d, (-64 - y) - .55f * (1 - (q.x * q.x + q.z * q.z) / 200));
    d = std::max(d, y - 17);
    d *= .9f;
    d = smin(d, clawSd(q), 4);
    float hy = std::hypot(q.y / 15.6f, q.z / 13.4f),
          sl = (hy - 1) * 13.4f - 1.3f * step01(21.5f, 23.2f, q.x) * (1 - step01(26.2f, 27, q.x));
    sl = std::max(sl, std::max(q.x - 26.8f, 4 - q.x));
    d = smin(d, sl * .9f, 2.6f);
    return (d + .17f * noise(q * .19f) + .055f * noise(q * .55f)) * MM;  // hammer marks
}
static float handleR(float x, float &rz) {
    static const float Y[][2] = {{-17, 10.0f}, {-15.6f, 11.4f}, {13, 11.6f}, {22, 12.0f}, {25.5f, 13.6f}, {29, 14.9f}, {60, 14.0f},
        {90, 13.7f}, {150, 15.6f}, {230, 18.2f}, {330, 17.4f}},
                       Z[][2] = {{-17, 7.4f}, {-15.6f, 8.8f}, {13, 9.0f}, {22, 9.8f}, {25.5f, 11.6f}, {29, 12.8f}, {60, 11.8f}, {90, 11.4f},
                           {150, 12.6f}, {230, 14.2f}, {330, 14}};
    rz = LUT(Z, x);
    return LUT(Y, x);
}
static float handleBend(float x) { return x < 30 ? 0 : -1.6f * std::sin((x - 30) / 300 * PI) + .00006f * (x - 30) * (x - 30); }
float handleSdf(f3 p) {
    f3 q = p / MM;
    float rz, ry = handleR(q.x, rz), y = q.y - handleBend(q.x), n = q.x < 24 ? 3.6f : 2.2f;
    float u = std::pow(std::pow(std::fabs(y) / ry, n) + std::pow(std::fabs(q.z) / rz, n), 1 / n);
    return std::max((u - 1) * std::min(ry, rz), std::max(-16.8f - q.x, q.x - 335)) * MM;
}
f3 handlePoint(float x, float turn, f3 &n) {
    auto at = [](float x, float t) {
        float rz, ry = handleR(x, rz), e = mix(3.6f, 2.2f, step01(20, 28, x)), a = std::atan2(std::sin(t) * ry, std::cos(t) * rz),
                  c = std::cos(a), s = std::sin(a), k = std::pow(std::pow(std::fabs(c), e) + std::pow(std::fabs(s), e), -1 / e);
        return V(x, handleBend(x) + ry * k * c, rz * k * s) * MM;
    };
    n = unit(cross(at(x, turn + .02f) - at(x, turn - .02f), at(x + .5f, turn) - at(x - .5f, turn)));
    f3 p = at(x, turn);
    if (n.y * p.y + n.z * p.z < 0) n = -n;
    return p;
}
Mesh handleMesh(const Mats &m) {
    Mesh h;
    h.name = "handle";
    h.mat = m.ash;
    const int S = 120;
    std::vector<float> xs;
    for (float x = -16.8f; x < 34; x += .5f) xs.push_back(x);
    for (float x = 34; x <= 335; x += 2) xs.push_back(x);
    auto pos = [&](float x, float a) {
        float rz, ry = handleR(x, rz), n = mix(3.6f, 2.2f, step01(20, 28, x)), c = std::cos(a), s = std::sin(a);
        float k = std::pow(std::pow(std::fabs(c), n) + std::pow(std::fabs(s), n), -1 / n);
        return V(x, handleBend(x) + ry * k * c, rz * k * s) * MM;
    };
    std::vector<uint32_t> row;
    for (float x : xs) {
        row.push_back(uint32_t(h.p.size()));
        for (int j = 0; j <= S; j++) {
            float a = TAU * j / S;
            f3 p = pos(x, a), u = pos(x + .2f, a) - pos(x - .2f, a), v = pos(x, a + .01f) - pos(x, a - .01f);
            h.v(p, unit(cross(v, u)));
        }
    }
    for (size_t k = 1; k < row.size(); k++)
        for (int j = 0; j < S; j++) h.q(row[k - 1] + j, row[k - 1] + j + 1, row[k] + j + 1, row[k] + j);
    for (int e = 0; e < 2; e++) {
        float x = e ? xs.back() : xs.front();
        f3 N = V(e ? 1 : -1, 0, 0);
        uint32_t c = h.v(V(x, handleBend(x), 0) * MM, N), b = uint32_t(h.p.size());
        for (int j = 0; j <= S; j++) h.v(pos(x, TAU * j / S), N);
        for (int j = 0; j < S; j++) e ? h.t(c, b + j, b + j + 1) : h.t(c, b + j + 1, b + j);
    }
    return h;
}

std::vector<Part> breakHead(const Mats &m, int target, uint32_t seed) {
    Rng R(seed);
    const f3 blow = V(0, FACE_Y, 0);
    Fracture F;
    auto grd = [](f3 p) { return unit(sdfGrad(headSdf, p, .15f * MM)); };
    auto onto = [&](f3 &p) {
        for (int i = 0; i < 6; i++) p -= grd(p) * headSdf(p);
        return std::fabs(headSdf(p)) < .05f * MM;
    };
    // seeds: small cells where the energy went in, large ones where it had thinned out
    std::vector<f3> cloud;
    while (cloud.size() < 60000) {
        f3 p = V(R.f(-20, 50), R.f(-66, 68), R.f(-18, 18)) * MM;
        float d = headSdf(p);
        if (std::fabs(d) > 3 * MM) continue;
        if (onto(p)) cloud.push_back(p);
    }
    auto size = [&](f3 p) {
        float d = len(p - blow) / MM;
        return mix(4.4f, 24.f, std::pow(sat(d / 100), .75f)) * std::sqrt(92.f / target) * MM;
    };
    for (f3 c : cloud) {
        f3 p = c - grd(c) * WALL * .5f;
        float r = size(p) * R.f(.85f, 1.2f);
        bool ok = true;
        for (f3 s : F.seed)
            if (len(s - p) < std::min(r, size(s) * 1.05f)) {
                ok = false;
                break;
            }
        if (ok) F.seed.push_back(p);
    }
    // a few pieces hold together: the torn collar on the handle, one whole claw, most of the striking ring
    F.group.resize(F.seed.size());
    int n = 3;
    for (size_t i = 0; i < F.seed.size(); i++) {
        f3 q = F.seed[i] / MM;
        float s = clawPar(q), a = std::atan2(q.z, q.x) / DEG;
        if (q.x > 13.5f && std::fabs(q.y) < 18) F.group[i] = 0;
        else if (q.y > 15 && s > .16f && q.z > -.5f) F.group[i] = 1;
        else if (q.y > -61.5f && q.y < -49.5f && (a > 48 || a < -62)) F.group[i] = 2;
        else F.group[i] = n++;
    }
    F.groups = n;
    std::vector<f3> lo(n, V(1e9f)), hi(n, V(-1e9f));
    for (f3 c : cloud) {
        int g = F.owner(c);
        f3 in = c - grd(c) * WALL;
        int g2 = F.owner(in);
        for (f3 q : {c, in})
            for (int k : {g, g2}) {
                lo[k] = simd_min(lo[k], q);
                hi[k] = simd_max(hi[k], q);
            }
    }
    std::vector<Part> out(n);
    auto con = [&](f3 p, int g, float *c) {
        float o = headSdf(p);
        c[0] = o;
        c[1] = -(o + WALL + .35f * MM * noise(p * 140.f));
        c[2] = F.cell(p, g, o + WALL * .5f);
        f3 q = p / MM;
        float rz = 9.6f, ry = 12.2f, n4 = 3.6f;
        if (q.x > 14) {
            ry = 12.8f + 1.4f * step01(20, 26, q.x);
            rz = 10.4f + 1.5f * step01(20, 26, q.x);
        }
        float u = std::pow(std::pow(std::fabs(q.y) / ry, n4) + std::pow(std::fabs(q.z) / rz, n4), 1 / n4);
        c[3] = -(u - 1) * 9.5f * MM;
    };
    parallel(n, [&](size_t g) {
        f3 e = V(1.6f * MM);
        auto f = [&](f3 p, float *c) { con(p, int(g), c); };
        auto attr = [&](f3 p, int k, f3 N) {
            float o = 0, r = .9f * MM;
            for (f3 d : {V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)}) o += headSdf(p + d * r) + headSdf(p - d * r);
            float wear = sat((o / (r * r) * MM * .5f - .04f) * 1.5f);
            f3 q = p / MM;
            wear = std::max(wear, .8f * step01(-59, -63, q.y));
            return V(k == 0 ? wear : 0, sat(-F.cell(p, int(g), 0) / (4 * MM)), sat(len(p - blow) / (160 * MM)));
        };
        auto shape = [&](float more) {
            return cutMesh(f, 4, {m.steel, m.white, m.raw, m.raw}, lo[g] - e - V(more), hi[g] + e + V(more), .40f * MM, 2450, attr);
        };
        CutResult r = shape(0);
        Part &s = out[g];
        s.mesh = std::move(r.mesh);
        s.mesh.name = "shard";
        s.mass = r.mass;
        s.field = std::move(r.field);
        s.field.lo -= s.mass.c;
        for (auto &p : s.mesh.p) p -= s.mass.c;
        s.dist = len(s.mass.c - blow);
        s.kind = g == 0 ? Part::COLLAR : g == 1 ? Part::CLAW : g == 2 ? Part::RING : Part::SHARD;
        s.pts = shellPoints(s.mesh, g == 2 ? 240 : g == 1 ? 160 : 90);
        if (r.open) {  // it reaches farther than its grain promised. Too little to feel, enough to see
            s.mesh = shape(4 * MM).mesh;
            s.mesh.name = "shard";
            for (auto &p : s.mesh.p) p -= s.mass.c;
        }
    });
    std::vector<Part> k;
    for (auto &s : out)
        if (s.mesh.tris() > 60 && s.mass.m > 2e-6f) k.push_back(std::move(s));
    return k;
}

// Farthest points first: corners and rims, which is where a shard touches the world.
std::vector<f3> shellPoints(const Mesh &m, int n) {
    std::vector<f3> o;
    if (m.p.empty()) return o;
    std::vector<float> d(m.p.size(), 1e9f);
    size_t b = 0;
    for (size_t i = 0; i < m.p.size(); i++)
        if (simd_length_squared(m.p[i]) > simd_length_squared(m.p[b])) b = i;
    for (int k = 0; k < n; k++) {
        o.push_back(m.p[b]);
        size_t nb = 0;
        float mx = -1;
        for (size_t i = 0; i < m.p.size(); i++) {
            d[i] = std::min(d[i], simd_length_squared(m.p[i] - o.back()));
            if (d[i] > mx) {
                mx = d[i];
                nb = i;
            }
        }
        if (mx < 1e-9f) break;
        b = nb;
    }
    return o;
}

// Loose flakes: a curved triangle or quad of wall with a glazed side, a white side and rough borders.
Part chip(uint32_t seed, const Mats &m, bool wood) {
    Rng R(seed);
    int n = 3 + int(R.f() * 3);
    std::vector<f3> pl;
    for (int i = 0; i < n; i++) {
        float a = TAU * (i + R.f(-.3f, .3f)) / n, t = R.f(-.5f, .5f);
        pl.push_back(unit(V(std::cos(a), std::sin(a), t)));
    }
    std::vector<float> of;
    for (int i = 0; i < n; i++) of.push_back(R.f(.45f, 1.f));
    float cur = R.f(.05f, .3f), th = wood ? R.f(.12f, .25f) : R.f(.22f, .5f);
    f3 str = wood ? V(R.f(2.f, 3.4f), .7f, 1) : V(1);
    auto f = [&](f3 p, float *c) {
        p = p / str;
        float z = p.z - cur * (p.x * p.x + p.y * p.y);
        c[0] = z - th * .5f;
        c[1] = -z - th * .5f;
        c[2] = -9;
        f3 w = p + noise3(p * 2.3f + V(float(seed % 97))) * .14f;
        for (int i = 0; i < n; i++) c[2] = std::max(c[2], dot(w, pl[i]) - of[i]);
    };
    f3 b = V(1.45f, 1.45f, .95f) * str;
    auto shape = [&](bool shut) {
        auto g = [&](f3 p, float *c) {
            f(p, c);
            if (shut) c[2] = std::max(c[2], simd_reduce_max(simd_abs(p) - b) + .26f);
        };
        return cutMesh(g, 3, wood ? std::vector<uint8_t>{m.fresh, m.fresh, m.fresh} : std::vector<uint8_t>{m.steel, m.white, m.raw}, -b, b,
            .085f, 1, [](f3, int, f3) { return V(.2f, 1, 1); });
    };
    CutResult r = shape(false);
    Part s;
    s.mesh = std::move(r.mesh);
    s.mesh.name = wood ? "crumb" : "chip";
    s.mass = r.mass;
    for (auto &p : s.mesh.p) p -= s.mass.c;
    s.pts = shellPoints(s.mesh, 14);
    if (r.open) {  // three breaks can leave a wedge without an end. Then the box is the fourth
        s.mesh = shape(true).mesh;
        s.mesh.name = "chip";
        for (auto &p : s.mesh.p) p -= s.mass.c;
    }
    return s;
}

// Asked in advance: the oak in three sizes, the egg, and the handle.
void bakeMaps(Scene &s, const Mats &m, const Egg &egg) {
    bakePlane(s, m.oak, -.050f, TABLE_Z - .040f, .056f, TABLE_Z + .040f, .04f * MM);  // under the macro lens
    bakePlane(s, m.oak, -.30f, TABLE_Z - .34f, .34f, TABLE_Z + .20f, .2f * MM);       // what the wide lens has in focus
    bakePlane(s, m.oak, -1.20f, -.84f, 1.30f, .58f, .8f * MM);                        // the rest of the top
    bakeTurned(s, m.egg, -egg.L / 2, egg.L / 2, 1200, 2880, [&](float x, float a, f3 &n) {
        float r = egg.r(x);
        f3 p = V(x, r * std::cos(a), r * std::sin(a));
        n = egg.grad(p);
        return p;
    });
    bakeTurned(s, m.ash, -17 * MM, 335 * MM, 2720, 720, [&](float x, float a, f3 &n) { return handlePoint(x / MM, a, n); });
}
