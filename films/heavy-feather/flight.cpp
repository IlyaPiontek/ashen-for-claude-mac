// The Heavy Feather · the way down. As long as it weighs what a feather weighs the air decides where it goes, and nobody steers it.
// But it can start anywhere, and one of many starts leads into the cup.
#include "plate.h"
#include "take.h"

namespace {
struct Cup {  // how far the shaft is from the clay, on either side of the middle, when it lies like this
    const Ware &w;
    m4 in;
    Cup(const Ware &w) : w(w), in(simd_inverse(w.place())) {}
    static f3 shaft(const Fall &f, float s) {  // the middle of the shaft, that far from its lowest point
        const float h = 1.1f * MM + s * s * Feather::BEND * .5f, c = std::cos(f.a), n = std::sin(f.a);
        return line() * (f.x + s * c - h * n) + V(0, f.y + s * n + h * c, 0);
    }
    static constexpr float QUILL = -Feather::HALF - Feather::X0, TIP = Feather::HALF * .995f - Feather::X0;
    f2 gap(const Fall &f, f3 *where = nullptr) const {
        f2 o = simd_make_float2(1, 1);
        for (int i = 0; i <= 40; i++) {
            const float s = mix(QUILL, TIP, i / 40.f);
            const f3 q = pt(in, shaft(f, s));
            if (std::hypot(q.x, q.z) > 60 * MM || q.y > 100 * MM) continue;
            f3 n;
            const float d = w.body->sd(q, where ? &n : nullptr) - Feather::radius(s + Feather::X0);
            const int k = dot(q, dir(in, line())) > 0;
            if (d < o[k]) {
                o[k] = d;
                if (where) where[k] = pt(w.place(), q - n * (d + Feather::radius(s + Feather::X0)));
            }
        }
        return o;
    }
    // Slide it, without turning it, until it touches both sides at once.
    bool fit(Fall &f) const {
        for (int go = 0; go < 12; go++) {
            const f2 g = gap(f);
            if (std::fabs(g.x) + std::fabs(g.y) < .1f * MM) return true;
            const float d = .3f * MM;
            Fall a = f, b = f;
            a.x += d, b.y += d;
            const f2 gx = (gap(a) - g) / d, gy = (gap(b) - g) / d;
            const float det = gx.x * gy.y - gy.x * gx.y;
            if (std::fabs(det) < 1e-3f) break;
            f.x -= std::clamp((g.x * gy.y - gy.x * g.y) / det, -6 * MM, 6 * MM);
            f.y -= std::clamp((gx.x * g.y - g.x * gx.y) / det, -6 * MM, 6 * MM);
        }
        return false;
    }
};
}  // namespace

std::vector<f3> Take::fly() {
    const Ware &w = C.ware[6];
    const Cup cup(w);
    std::vector<f3> hits(2);
    Keep keep("heavy-feather", "flight",
        Keep::name(
            {"films/heavy-feather/flight.cpp", "films/heavy-feather/plate.h", "films/heavy-feather/feather.h",
                "films/heavy-feather/feather.cpp", "films/heavy-feather/film.h", "films/heavy-feather/crockery.cpp", "engine/core.h"},
            std::to_string(CLOCK.sim(0))));
    if (!keep.reading) {
        const double t0 = now();
        const float h = 5e-4f;
        const int TRIES = 6000, LONG = 6000, SEEN = int(-CLOCK.sim(0) / h) + 40;
        auto start = [](int seed) {
            Rng R(seed);
            return S{0, 0, R.f(-.9f, .9f), R.f(-.6f, .6f), R.f(-.8f, 0), R.f(-5, 5)};
        };
        struct Try {
            float score = -1e9f;
            int seed = 0, end = 0;
            Fall f;
        };
        std::vector<Try> all(TRIES);
        std::atomic<int> fits = 0, free = 0;
        parallel(all.size(), [&](size_t k) {
            S s = start(int(k) + 1);
            std::vector<S> p;
            for (int i = 0; i < LONG; i++) s.step(h), p.push_back(s);
            Try &best = all[k];
            for (int e = SEEN; e < LONG; e += 8) {
                const S &q = p[e];
                Fall f = {0, -30 * MM, w.at.y + 76 * MM, q.a, (q.x - p[e - 5].x) / (5 * h), (q.y - p[e - 5].y) / (5 * h), q.w};
                if (f.a > -.25f || f.a < -.75f || f.u < 0 || f.v > -.25f || f.w < 0 || !cup.fit(f))
                    continue;  // tip first, and on its way down
                fits++;
                bool clear = true;
                for (int i = e - 4; i > e - 900 && clear; i -= 4) {
                    const f2 g = cup.gap({0, f.x + p[i].x - q.x, f.y + p[i].y - q.y, p[i].a});
                    clear = std::min(g.x, g.y) > -.6f * MM;
                }
                if (!clear) continue;
                free++;
                // From here on it is heavy, and only its own speed and turning can still lay it flat, in the middle, on the saucer.
                const float drop = f.y - w.at.y - 12 * MM, t = (f.v + std::sqrt(f.v * f.v + 2 * 9.81f * drop)) / 9.81f;
                const Fall low = f.after(t);
                float lo = 1e9f, hi = -1e9f, tilt = 0;
                for (int i = e - SEEN + 40; i < e; i++)
                    lo = std::min(lo, p[i].x), hi = std::max(hi, p[i].x), tilt = std::max(tilt, std::fabs(p[i].a));
                const float wide = hi - lo, high = p[e - SEEN + 40].y - q.y, tip = (cup.shaft(f, Cup::TIP) - w.at).y;
                const float v = -5 * std::max(0.f, std::fabs(low.a) - .05f) - 14 * std::max(0.f, std::fabs(low.x) - 6 * MM) -
                                5 * std::max(0.f, wide - .17f) - 4 * std::max(0.f, .11f - wide) - 6 * std::max(0.f, .17f - high) -
                                3 * std::max(0.f, f.u - .25f) - 20 * std::max(0.f, 55 * MM - tip) - 1.5f * std::max(0.f, tilt - .85f);
                if (v > best.score) best = {v, int(k) + 1, e, f};
            }
        });
        const Try &T = *std::max_element(all.begin(), all.end(), [](const Try &a, const Try &b) { return a.score < b.score; });
        S s = start(T.seed);
        way.clear();
        for (int i = 0; i <= T.end; i++) {
            s.step(h);
            if (i < T.end - SEEN || (T.end - i) % 2) continue;
            way.push_back({(i - T.end) * h, s.x, s.y, s.a});
        }
        const Fall e = way.back();
        for (auto &q : way) q.x += T.f.x - e.x, q.y += T.f.y - e.y;
        way.back() = T.f;
        cup.gap(T.f, hits.data());
        fprintf(stderr,
            "flight: of %d, %d ends fit into the cup and %d get there without touching it. Number %d touches it %.0f° tip down at %.2f "
            "m/s, "
            "%.2f m/s along, turning %.1f rad/s, tip %.0f mm below the rim · %.1f s\n",
            TRIES, int(fits), int(free), T.seed, -T.f.a / DEG, -T.f.v, T.f.u, T.f.w, (w.at.y + CUP_H - cup.shaft(T.f, Cup::TIP).y) * 1e3f,
            now() - t0);
    }
    keep & way & hits;
    return hits;
}
