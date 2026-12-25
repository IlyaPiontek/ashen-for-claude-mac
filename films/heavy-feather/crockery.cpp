// The Heavy Feather · crockery: shape, breaking, and the pieces that are left.
#include "take.h"
#include <atomic>
#include <map>

void Turned::make(const std::vector<f2> &k, size_t lipKey, const std::function<float(float, float)> &ribs) {
    const int N = 24;
    std::vector<f2> fine = curve2(k, N), q;
    std::vector<float> at;
    float L = 0;
    for (size_t i = 0; i < fine.size(); i++) {
        if (i) L += simd_length(fine[i] - fine[i - 1]);
        at.push_back(L);
    }
    const float lipAt = at[lipKey * N];
    const int M = int(L / .22f);  // even steps, about a fifth of a millimetre
    size_t j = 0;
    for (int i = 0; i <= M; i++) {
        const float t = L * i / M;
        while (j + 2 < at.size() && at[j + 1] < t) j++;
        const float u = (t - at[j]) / std::max(1e-6f, at[j + 1] - at[j]);
        q.push_back(fine[j] + (fine[j + 1] - fine[j]) * u);
        if (t <= lipAt) lip = i;
    }
    auto normals = [&] {
        n.assign(q.size(), simd_make_float2(0, 0));
        for (size_t i = 0; i < q.size(); i++) {
            const f2 t = simd_normalize(q[std::min(q.size() - 1, i + 1)] - q[i ? i - 1 : 0]);
            n[i] = simd_make_float2(t.y, -t.x);
        }
        n.front() = simd_make_float2(0, -1);
        n.back() = simd_make_float2(0, 1);
    };
    normals();
    if (ribs) {
        for (size_t i = 0; i < q.size(); i++) q[i] += n[i] * ribs(q[i].x, q[i].y) * (i <= lip ? 1.f : .8f);
        normals();
    }
    p.clear();
    s.clear();
    f2 a = q[0], b = a;
    for (auto &x : q) a = simd_min(a, x), b = simd_max(b, x);
    for (size_t i = 0; i < q.size(); i++) {
        p.push_back(q[i] * MM);
        s.push_back((i ? s.back() + simd_length(q[i] - q[i - 1]) * MM : 0));
    }
    const float h = .6f * MM;
    lo = a * MM - 8 * h;
    nx = int((b.x - a.x) * MM / h) + 17;
    ny = int((b.y - a.y) * MM / h) + 17;
    near.assign(size_t(nx) * ny, 0);
    parallel(ny, [&](size_t y) {
        for (int x = 0; x < nx; x++) {
            const f2 c = lo + simd_make_float2(x + .5f, y + .5f) * h;
            float d = 1e9f;
            for (size_t i = 0; i < p.size(); i++) {
                const float e = simd_length_squared(p[i] - c);
                if (e < d) d = e, near[y * nx + x] = int(i);
            }
        }
    });
}
float Turned::sd(f3 q, f3 *normal) const {
    const float h = .6f * MM, r = std::hypot(q.x, q.z);
    const f2 c = simd_make_float2(r, q.y);
    const int x = std::clamp(int((c.x - lo.x) / h), 0, nx - 1), y = std::clamp(int((c.y - lo.y) / h), 0, ny - 1);
    const int k = near[size_t(y) * nx + x], a = std::max(0, k - 4), b = std::min(int(p.size()) - 1, k + 4);
    float d = 1e9f;
    f2 dv = simd_make_float2(0, 0), N = dv;
    for (int i = a; i < b; i++) {
        const f2 e = p[i + 1] - p[i], g = c - p[i];
        const float u = sat(simd_dot(g, e) / simd_length_squared(e));
        const f2 v = g - e * u;
        const float l = simd_length_squared(v);
        if (l < d) d = l, dv = v, N = n[i] + (n[i + 1] - n[i]) * u;
    }
    N = simd_normalize(N);
    if (normal) *normal = r > 1e-7f ? V(N.x * q.x / r, N.y, N.x * q.z / r) : V(0, N.y, 0);
    d = std::sqrt(d);
    return simd_dot(dv, N) < 0 ? -d : d;
}

static std::vector<f2> K(std::initializer_list<std::pair<float, float>> l) {
    std::vector<f2> v;
    for (auto &q : l) v.push_back(simd_make_float2(q.first, q.second));
    return v;
}
static const Crockery *all = nullptr;
Crockery::Crockery() {
    all = this;
    auto wheel = [](float a, float pitch, float from, float to) {  // the fingers of the potter, a little uneven
        return [=](float r, float y) {
            const float u = (y + .35f * r) / pitch, in = step01(from, from + 5, y) * step01(to, to - 5, y);
            return a * in * (std::cos(TAU * (u + .16f * std::sin(u * 1.7f))) + .3f * std::sin(u * 2.9f));
        };
    };
    plate.make(K({{0, 2.3f}, {18, 2.3f}, {38, 2.25f}, {48.5f, 2.1f}, {51.2f, 1.2f}, {52.6f, .1f}, {54.8f, 0}, {56.6f, .4f}, {57.8f, 1.7f},
                   {60.5f, 2.7f}, {70, 3.9f}, {80, 5.7f}, {89, 8.6f}, {94.8f, 11.7f}, {97.3f, 13.7f}, {97.9f, 14.7f}, {97.4f, 15.4f},
                   {96.2f, 15.3f}, {93, 13.6f}, {87, 11.0f}, {79, 8.8f}, {69, 7.55f}, {58, 7.0f}, {45, 6.8f}, {25, 6.65f}, {0, 6.6f}}),
        15);
    saucer.make(K({{0, 2.1f}, {15, 2.1f}, {30, 2.05f}, {36.5f, 1.9f}, {38.8f, 1.0f}, {40, .1f}, {41.8f, 0}, {43.3f, .4f}, {44.4f, 1.6f},
                    {47, 2.5f}, {55, 3.9f}, {64, 6.4f}, {71.5f, 9.8f}, {75.2f, 12.3f}, {76.4f, 13.5f}, {76.2f, 14.3f}, {75, 14.4f},
                    {70.5f, 12.4f}, {63, 9.5f}, {54, 7.4f}, {44, 6.3f}, {31, 5.9f}, {27.5f, 5.55f}, {18, 5.5f}, {0, 5.5f}}),
        15);
    cup.make(
        K({{0, 2.0f}, {12, 2.0f}, {21, 1.9f}, {23.4f, 1.0f}, {24.5f, .1f}, {26.2f, 0}, {27.8f, .5f}, {30, 2.6f}, {34.5f, 6.4f},
            {38.6f, 12.5f}, {40.8f, 21}, {41.8f, 34}, {42.3f, 50}, {42.5f, 66}, {42.6f, 76}, {42.4f, 79.0f}, {41.4f, 80.1f}, {40, 79.7f},
            {39.0f, 77.6f}, {38.5f, 66}, {38.2f, 50}, {37.6f, 34}, {36.5f, 22}, {34, 14.5f}, {29, 9.4f}, {21, 7.0f}, {0, 6.4f}}),
        15, wheel(.42f, 5.1f, 9, 77));
    ear = curve({V(39.5f, 64, 0), V(50, 66.5f, 0), V(61, 64.5f, 0), V(68.5f, 55.5f, 0), V(68.8f, 43.5f, 0), V(62, 32.5f, 0), V(51, 25, 0),
                    V(39, 20.5f, 0)},
        6);
    for (auto &q : ear) q *= MM;
    const float pitch = 7.02f * MM;
    Rng R(12);
    float y = 0;
    for (int k = 0; k < 7; k++) {
        Ware w;
        w.kind = k < 5 ? Ware::PLATE : k == 5 ? Ware::SAUCER : Ware::CUP;
        w.body = k < 5 ? &plate : k == 5 ? &saucer : &cup;
        w.at = V(R.f(-1.1f, 1.1f) * MM * (k > 0), y, R.f(-1.1f, 1.1f) * MM * (k > 0));
        w.turn = k == 6 ? -.52f : R.f(0, TAU);  // the ear of the cup points to the right, a little towards us
        y += k < 4 ? pitch : k == 4 ? 6.76f * MM : 5.72f * MM;
        ware.push_back(std::move(w));
    }
}
float Ware::height() const { return kind == PLATE ? 6.7f * MM : kind == SAUCER ? 5.6f * MM : CUP_H; }
static float earSd(const std::vector<f3> &c, f3 q) {
    float d = 1e9f, u = 0;
    f3 v = V(0);
    for (size_t i = 0; i + 1 < c.size(); i++) {
        const f3 e = c[i + 1] - c[i], g = q - c[i];
        const float t = sat(dot(g, e) / simd_length_squared(e));
        const f3 w = g - e * t;
        const float l = simd_length_squared(w);
        if (l < d) d = l, v = w, u = (i + t) / (c.size() - 1);
    }
    const float grow = 1 + .35f * std::pow(std::fabs(2 * u - 1), 3.f), a = 2.65f * MM * grow,
                b = 4.5f * MM * grow;  // flat strap, thicker at its roots
    const float x = std::hypot(v.x, v.y), k = std::hypot(x / a, v.z / b);
    return (k - 1) * a;
}
float Ware::sd(f3 q, f3 *normal) const {
    const float d = body->sd(q, normal);
    if (kind != CUP || q.x < 36 * MM || q.x > 76 * MM || std::fabs(q.z) > 12 * MM) return d;
    const float e = earSd(all->ear, q), k = 3.2f * MM;
    if (std::fabs(d - e) >= k) {
        if (normal && e < d) *normal = unit(sdfGrad([](f3 p) { return earSd(all->ear, p); }, q, .15f * MM));
        return std::min(d, e);
    }
    const float o = body->sd(q) > 0 || e > 0 ? smin(d, e, k) : std::min(d, e);
    if (normal) *normal = unit(sdfGrad([&](f3 p) { return smin(body->sd(p), earSd(all->ear, p), k); }, q, .15f * MM));
    return o;
}
// Stoneware, fired at 1240 °C. Values from memory of handbooks, rounded: they set the scale, not the third digit.
static const float VOXEL = .45f * MM;  // detail of a shard
Stuff stoneware(f3) { return {2350, 55e9f, 34e6f, 52e6f, 1e10f}; }

// Between two vessels it falls freely. On each of them it loses what breaking that one costs, and is turned by where it touched.
Fall Crockery::fall(Fall f, const std::vector<f3> &cup, std::vector<Fall> &way) {
    auto low = [](const Fall &q) { return q.y + Feather::lowest(q.a); };
    // Where cracks could run is another story in every pot. Of 96 cups this one burst best; most others kept one big half.
    static const uint32_t POT[7] = {40, 41, 42, 43, 44, 45, 26};
    float under = 0;  // What is broken has not gone: the floors of all the vessels above lie crushed under the feather
    for (int k = 6; k >= 0; k--) {
        Ware &w = ware[k];
        std::vector<f3> h = cup;
        if (k < 6) {
            Rng R(70 + k);
            const float o = R.f(-16, 16) * MM;
            h = {w.at + V(0, w.height(), 0) + line() * (f.x + o)};
            if (k % 2) h.push_back(w.at + V(0, w.height(), 0) + line() * (f.x + (o > 0 ? -1.f : 1.f) * R.f(38, 52) * MM));
        }
        w.start = f.t;
        w.in = f;
        smash(w, h, POT[k]);
        under += (w.kind == Ware::SAUCER ? 3.4f : 4.4f) * MM;
        // The next one begins to break while the cracks in this one still run. Below the lowest plate is a gap, and then the oak.
        const float goal = k ? ware[k - 1].at.y + ware[k - 1].height() + under : low(f) - 2.3f * MM;
        size_t i = 0;
        while (i + 1 < w.load.size() && low(w.load[i]) > goal) way.push_back(w.load[i++]);
        for (f = w.load[i]; low(f) > goal; way.push_back(f)) f = f.after(1e-4f);
        w.out = f;
    }
    return f;
}
void Crockery::smash(Ware &w, const std::vector<f3> &world, uint32_t seed) {
    all = this;
    const m4 in = simd_inverse(w.place());
    std::vector<f3> hits;
    for (auto &h : world) hits.push_back(pt(in, h));
    // points on the wall, spread by area
    Shell S;
    Rng R(seed);
    const Turned &T = *w.body;
    std::vector<float> cum(1, 0);
    for (size_t i = 0; i < T.lip; i++) cum.push_back(cum.back() + (T.p[i].x + T.p[i + 1].x) * .5f * TAU * simd_length(T.p[i + 1] - T.p[i]));
    const int N = w.kind == Ware::CUP ? 26000 : 22000;
    S.area = cum.back() / N;
    for (int k = 0; k < N; k++) {
        const float a = (k + R.f()) / N * cum.back(), ph = R.f(0, TAU);
        const size_t i = std::min(T.lip - 1, size_t(std::upper_bound(cum.begin(), cum.end(), a) - cum.begin()) - 1);
        const f2 q = T.p[i] - T.n[i] * 2.f * MM;
        S.p.push_back(V(q.x * std::cos(ph), q.y, q.x * std::sin(ph)));
        S.n.push_back(V(T.n[i].x * std::cos(ph), T.n[i].y, T.n[i].x * std::sin(ph)));
    }
    if (w.kind == Ware::CUP)
        for (size_t i = 1; i + 1 < ear.size(); i++)
            for (int k = 0; k < 34; k++) {
                f3 p = mix(ear[i], ear[i + 1], R.f()) + V(R.f(-1, 1), R.f(-1, 1), R.f(-3, 3)) * MM;
                if (T.sd(p) < 1 * MM) continue;
                S.p.push_back(p);
                S.n.push_back(unit(V(p.x - 50 * MM, p.y - 44 * MM, 0)));
            }
    auto size = [&](f3 p) {
        float d = 1e9f;
        for (auto &h : hits) d = std::min(d, len(p - h));
        d /= MM;
        if (w.kind == Ware::CUP) return mix(4.7f, 12.3f, std::pow(sat(d / 85), .8f)) * MM;
        return mix(5.1f, 17.f, std::pow(sat((d - 6) / 88), .9f)) * MM;
    };
    w.cracks = crackle(S, hits, size, seed * 7 + 3);
    const f3 lo = V(-1, 0, -1) * (w.kind == Ware::CUP ? 44 : w.kind == Ware::SAUCER ? 78 : 100) * MM - V(0, 1 * MM, 0);
    f3 hi = -lo;
    hi.y = (w.kind == Ware::CUP ? 82 : 17) * MM;
    if (w.kind == Ware::CUP) hi.x = 74 * MM;
    w.bond.build(
        [&](f3 p) { return w.sd(p); }, [&](f3 p) { return w.cracks.grain(p); }, w.cracks.grains, lo, hi, 1.f * MM, V(2.6f * MM), stoneware);
    Bonded &B = w.bond;
    B.flaws(seed + 5, 7);
    // It stands on its foot; the load comes down on the places that were hit.
    for (float a = 0; a < TAU; a += TAU / 72) {
        const float r = (w.kind == Ware::CUP ? 26 : w.kind == Ware::SAUCER ? 41.6f : 54.7f) * MM;
        const f3 p = V(r * std::cos(a), .3f * MM, r * std::sin(a));
        const int g = B.into[w.cracks.grain(p)];
        // Bare clay on glaze holds. Without friction the cup jumped out from under the feather like a cherry stone, whole. And what is
        // below is only clay too: it carries ten kilonewtons, not more. The lowest plate stands on the oak.
        if (B.g[g].m.m > 0) B.foot.push_back({g, p - B.g[g].x, 6e6f, 0, false, .5f, &w == &ware[0] ? 1e9f : 140.f});
    }
    const bool cup = w.kind == Ware::CUP;
    if (!cup)  // the middle hangs over the vessel below: after a few millimetres it is caught between the two
        for (int k = 0; k < 500; k++) {
            const float r = (w.kind == Ware::SAUCER ? 36 : 49) * MM * std::sqrt(R.f()), a = R.f(0, TAU);
            const f3 p = V(r * std::cos(a), 2.5f * MM, r * std::sin(a));
            const int g = B.into[w.cracks.grain(p)];
            if (B.g[g].m.m > 0) B.foot.push_back({g, p - B.g[g].x, 1.5e6f, 2.4f * MM, false, 0, &w == &ware[0] ? 1e9f : 25.f});
        }
    const f3 along = dir(in, line()), up = V(0, 1, 0), across = cross(along, up), mid = pt(in, line() * w.in.x + V(0, w.in.y, 0));
    std::vector<Bonded::Press> pr;
    auto touch = [&](f3 p, f3 from, f3 way,
                     float gap) {  // from there on in that direction, until there is clay. Where it begins the load is that far away
        for (int j = 0; j < 40 && w.sd(p) > 0; j++) p += way * .25f * MM;
        const int g = B.into[w.cracks.grain(p)];
        if (w.sd(p) <= 0 && B.g[g].m.m > 0) pr.push_back({g, p - B.g[g].x, 0, p - mid, way, std::max(0.f, dot(p - from, way) + gap)});
    };
    if (cup) {  // the shaft on the rim, and the tip against the inside of the wall: each pushes straight into the clay
        for (auto &h : hits) {
            f3 n;
            w.sd(h, &n);
            const f3 t = cross(across, n);
            for (int k = 0; k < 12; k++) touch(h + t * (R.f(-2.4f, 2.4f) * MM) + across * (R.f(-2, 2) * MM) + n * 1.5f * MM, h, -n, 0);
        }
    } else
        for (int k = 0; k < 70; k++) {  // the keel: a line that bends upwards at both ends
            const float s = R.f(-46, 46) * MM, q = R.f(-3, 3) * MM;
            const f3 p = V(mid.x, w.height(), mid.z) + along * s + across * q, face = unit(across * std::copysign(WEDGE, q) - up);
            touch(p - face * 3 * MM, p, face,
                (Feather::keel(s, w.in.a) - Feather::lowest(w.in.a) + std::max(0.f, std::fabs(q) - 1 * MM) * WEDGE + R.f(0, .25f) * MM) /
                    std::sqrt(1 + WEDGE * WEDGE));
        }
    for (auto &p : pr) p.k = (cup ? 2.4e7f : 5e7f) / pr.size();
    B.press = pr;
    B.load.kg = WEIGHT;
    B.load.heft = HEFT;
    B.load.rub = .3f;
    B.load.axis = across;
    B.load.v = along * w.in.u + up * w.in.v;
    B.load.spin = w.in.w;
    B.prepare();
    const float T_ = cup ? 5e-3f : 3.4e-3f;
    w.every = 10e-6f;
    float next = 0, last = 0;
    w.first = 0;
    int total = 0;
    w.film.clear();
    auto feather = [&]() -> Fall {
        return {w.in.t + B.t, w.in.x + dot(B.load.x, along), w.in.y + B.load.x.y, w.in.a + B.load.turn, dot(B.load.v, along), B.load.v.y,
            B.load.spin};
    };
    while (B.t < T_) {
        if (B.t >= next) w.film.push_back(B.g), w.load.push_back(feather()), next += w.every;
        const int c = B.step();
        if (c && !total) w.first = B.t;
        if (c) last = B.t;
        total += c;
    }
    w.of = B.shards(w.n);
    w.out = feather();
    for (auto &f : w.film) w.path.push_back(Bonded::flight(f, w.of, w.n));
    float v = 0;
    double e = 0;
    for (auto &f : w.path.back()) v = std::max(v, len(f.v)), e += .5 * f.m * simd_length_squared(f.v);
    fprintf(stderr,
        "%s: %d grains, %zu welds, step %.2f µs · first crack after %.0f µs, last at %.0f µs, %d welds broke · %d shards · peak %.1f kN · "
        "fastest %.1f m/s, %.2f J in flight, %.2f J of new surface · feather at %.1f ms: falls %.2f → %.2f m/s, slides %.2f → %.2f, tilt "
        "%.1f → %.1f°, turning %.1f → %.1f rad/s\n",
        w.kind == Ware::CUP      ? "cup"
        : w.kind == Ware::SAUCER ? "saucer"
                                 : "plate",
        w.cracks.grains, B.w.size(), B.dt * 1e6f, w.first * 1e6f, last * 1e6f, total, w.n, B.peak * 1e-3, v, e, B.lost, w.start * 1e3f,
        -w.in.v, -w.out.v, w.in.u, w.out.u, w.in.a / DEG, w.out.a / DEG, w.in.w, w.out.w);
}

// The shards of one vessel as geometry. Neighbours are cut along the same crack, so they fit without a gap until they part.
std::vector<Shard> Crockery::shards(const Ware &w, int index, const Tone &m) const {
    all = this;
    std::vector<Shard> o(w.n);
    std::atomic<int> again = 0;
    const Bonded &B = w.bond;
    std::vector<f3> lo(w.n, V(1e9f)), hi(w.n, V(-1e9f));
    for (size_t k = 0; k < w.of.size(); k++)
        if (w.of[k] >= 0 && B.g[k].m.m > 0) lo[w.of[k]] = simd_min(lo[w.of[k]], B.g[k].lo), hi[w.of[k]] = simd_max(hi[w.of[k]], B.g[k].hi);
    std::vector<std::vector<std::pair<f3, float>>> open(w.n);  // where and when the cracks around each shard ran
    for (auto &q : B.w)
        if (q.broke < 1)
            for (int g : {q.a, q.b}) open[w.of[g]].push_back({B.g[q.a].m.c + q.ra, q.broke});
    const Turned &T = *w.body;
    auto thin = [&](f3 p) {  // how thin the glaze lies: it runs off edges and pools in hollows
        const float r = std::hypot(p.x, p.z), y = p.y / MM;
        const f2 e = T.p[T.lip];
        const float lip = std::hypot(r - e.x + .6f * MM, p.y - e.y + .5f * MM) / MM;
        float a = .62f * step01(2.6f, 1.3f, lip) + .30f * step01(5.5f, 2.2f, lip);
        if (y < 1.1f) a = std::max(a, .9f * step01(1.1f, .7f, y));  // the foot was wiped clean before firing
        if (w.kind == Ware::CUP && y > 9 && y < 77) {
            const float u = (y + .35f * r / MM) / 5.1f;
            a = std::max(a, .20f + .24f * std::cos(TAU * (u + .16f * std::sin(u * 1.7f))));
        }
        if (w.kind != Ware::CUP) a = std::max(a, .16f * (.5f + .5f * std::cos(r / MM * TAU / 6.3f)));
        return sat(a);
    };
    parallel(w.n, [&](size_t g) {
        Shard &s = o[g];
        const f3 mid = (lo[g] + hi[g]) * .5f;
        const float rad = len(hi[g] - lo[g]) * .5f + 2 * MM;
        auto shape = [&](float more) {  // in a box that is this much larger than the grains
            const Cracks C = w.cracks.near(mid, rad + 2 * more, w.of, int(g));
            auto edge = [&](f3 p) { return C.border(p, w.of, int(g), 5 * MM); };
            auto attr = [&](f3 p, int k) {
                if (k) return V(sat(-w.sd(p) / (2.5f * MM)), 0, 0);
                const float d = -C.border(p, w.of, int(g), 4 * MM);
                float when = 1, best = 1e9f;
                if (d < 1.5f * MM)
                    for (auto &q : open[g]) {
                        const float l = simd_length_squared(q.first - p);
                        if (l < best) best = l, when = q.second;
                    }
                return V(thin(p), sat(d / (4 * MM)), sat(when / 4e-3f));
            };
            auto normal = [&](f3 p) {  // the potter's curve, not its triangles
                f3 n;
                w.sd(p, &n);
                return n;
            };
            const f3 e = V(1.2f * MM);
            return carve([&](f3 p) { return w.sd(p); }, edge, m.glaze, m.clay, lo[g] - e - V(more), hi[g] + e + V(more), VOXEL, 2350,
                5 * MM, attr, normal);
        };
        CutResult r = shape(0);
        s.mesh = std::move(r.mesh);
        s.mesh.name = "shard";
        s.mass = r.mass;
        s.field = std::move(r.field);
        s.field.lo -= s.mass.c;
        for (auto &p : s.mesh.p) p -= s.mass.c;
        s.size = rad;
        s.ware = index;
        s.piece = int(g);
        s.pts = farthest(s.mesh, std::clamp(int(rad / MM * 2.2f), 18, 70));
        if (r.open) again++;
        // The grains are known to a millimetre, and a round rim may reach a little farther. The pile does not notice, the eye does.
        for (float more = 4 * VOXEL; r.open && more < 80 * VOXEL; more *= 2) {
            r = shape(more);
            s.mesh = std::move(r.mesh);
            s.mesh.name = "shard";
            for (auto &p : s.mesh.p) p -= s.mass.c;
        }
        if (r.open) fprintf(stderr, "shard %d of vessel %d sticks out of its box\n", int(g), index);
    });
    fprintf(stderr, "   %d of %d shards needed a larger box\n", int(again), w.n);
    return o;
}
