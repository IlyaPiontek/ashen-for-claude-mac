// The Heavy Feather · what the breaking sounds like. Every weld that gives way is a tick, every landing rings as large as the
// piece is, and all of it is heard from where the camera stands. While time runs slowly, everything is lower and longer.
#include "sound.h"
#include "take.h"

namespace {
struct Many {  // thousands of small sounds, too many to hear one by one: their energy in slots of time, played as shaped noise
    static constexpr float RATE = 600;
    std::vector<float> e, side;
    explicit Many(float seconds) : e(size_t(seconds * RATE) + 2, 0.f), side(e.size(), 0.f) {}
    void add(float t, float energy, float pan) {
        const size_t i = size_t(std::max(0.f, t) * RATE);
        if (i < e.size()) e[i] += energy, side[i] += energy * pan;
    }
    // hz and width may follow time; `loud` is what one unit of energy a second is worth
    void play(Sound &A, const std::function<float(float)> &hz, float q, float loud, float most, float fall, float room, uint32_t seed,
        float bright = 0) const {
        Sound::Filter f;
        Rng R(seed);
        float a = 0, pan = 0;
        const float down = std::exp(-1 / (fall * A.rate));
        for (size_t i = 0; i < A.n; i++) {
            const float t = float(i) / A.rate, u = t * RATE;
            const size_t k = size_t(u);
            const float in = k + 1 < e.size() ? mix(e[k], e[k + 1], u - k) : 0;
            const float want = std::min(most, loud * std::sqrt(in * RATE));
            if (want > a) a += (want - a) * .12f;
            else a = std::max(want, a * down);
            if (k < e.size() && e[k] > 0) pan += (std::clamp(side[k] / e[k], -1.f, 1.f) - pan) * .004f;
            if (a < 1e-5f) continue;
            // noise with holes in it: a crackle, not a hiss
            const float x = R.f(-1, 1), g = R.f() < .22f ? 2.2f : .35f;
            f.run(x * g, hz(t), q, A.rate);
            A.put(i, (f.band + bright * f.high) * a, {1, pan, room});
        }
    }
};
}  // namespace

std::vector<float> score(const Take &K, int rate) {
    const Heap &H = K.H;
    const float END = FRAMES / FPS;
    enum { AIR, MUSIC, CRACK, BLOW, OAK, LAND, FLY, BUSES };  // each group has its own fader
    std::vector<Sound> bus(BUSES, Sound(rate, END));
    Rng R(5);
    auto film = [](float sim) { return CLOCK.frame(sim) / FPS; };
    auto pace = [](float sec) { return (CLOCK.sim(sec * FPS + .5f) - CLOCK.sim(std::max(0.f, sec * FPS - .5f))) * FPS; };
    auto pitch = [&](float sec) {
        return std::pow(std::clamp(pace(sec), .012f, 1.f), .21f);
    };  // slower means lower, but clay has to stay clay
    auto pan = [&](f3 p, float sec) {  // the camera walks around, and what was on the left is on the right after half a turn
        const float f = sec * FPS;
        const f3 e = K.eye(f), fw = unit(K.aim(f) - e), ri = unit(cross(fw, V(0, 1, 0))), v = p - e;
        return std::clamp(1.5f * dot(v, ri) / std::max(.1f, dot(v, fw)), -.8f, .8f);
    };
    auto thing = [&](Sound &A, float t, float hz, std::initializer_list<std::array<float, 3>> m, float loud, Sound::Place at, float soft) {
        for (auto &q : m) A.mode(t, q[0] * hz, q[1], q[2] * loud, at, soft);
    };

    {  // the room before anything happens: air, and a house around it
        Sound &A = bus[AIR];
        Sound::Filter a, b, c;
        Rng q(3);
        for (size_t i = 0; i < A.n; i++) {
            const float t = float(i) / rate, in = std::min(1.f, t / .5f) * (1 - .55f * step01(2.2f, 2.5f, t) * step01(9.4f, 7.7f, t)),
                        x = q.f(-1, 1), y = q.f(-1, 1);
            a.run(x, 190, .5f, rate);
            b.run(y, 230, .5f, rate);
            c.run(x - y, 5200, .5f, rate);
            A.l[i] += (a.low * .050f + c.band * .0045f) * in;
            A.r[i] += (b.low * .050f - c.band * .0045f) * in;
        }
    }
    {  // the feather itself: a breath of air, as fast as we see it move
        Sound &A = bus[AIR];
        Sound::Filter f, g;
        Rng q(8);
        float v = 0, vs = 0;
        f3 last = V(0);
        const size_t step = size_t(rate / FPS / 8);
        for (size_t i = 0; i < A.n; i++) {
            const float t = float(i) / rate;
            if (i % step == 0) {
                const f3 p = K.feather(CLOCK.sim(t * FPS)).columns[3].xyz;
                v = i ? std::min(4.f, len(p - last) / (float(step) / rate)) : 0;
                last = p;
            }
            vs += (v - vs) * .0006f;
            f.run(q.f(-1, 1), 420 + 900 * std::min(1.6f, vs), .8f, rate);
            g.run(f.band, 260, .6f, rate);
            A.put(i, g.high * .30f * std::pow(std::min(1.6f, vs), 1.2f), {1, 0, .3f});
        }
    }
    {  // time stops: the floor falls away under the sound
        Sound &A = bus[BLOW];
        const float t = film(0);
        for (size_t i = 0; i < size_t(2.6f * rate); i++) {
            const float s = float(i) / rate, ph = TAU * (37 * s + 46 * .20f * (1 - std::exp(-s / .20f)));
            A.put(size_t(t * rate) + i,
                (std::sin(ph) + .30f * std::sin(2 * ph) + .12f * std::sin(3 * ph)) * .34f * std::exp(-s / .62f) * std::min(1.f, s / .004f),
                {1, 0, .1f});
        }
        thing(A, t, 1, {{612, .050f, .8f}, {1130, .040f, 1.f}, {1985, .034f, .9f}, {3120, .022f, .7f}, {4870, .014f, .5f}}, .26f,
            {1, 0, .5f}, .00003f);
        A.hiss(t, 3300, .8f, .010f, .50f, {1, 0, .5f}, 11);
    }
    // Cracks. Every weld that breaks is a tick, the larger the louder. The strongest ones ring.
    Many crack(END), fibre(END);
    for (int k = 0; k < 7; k++) {
        const Ware &w = K.C.ware[k];
        const float t = film(w.start), p = pitch(t), at = pan(w.at, t);
        if (k < 6) {  // one plate after the other: a dull blow, each a little lower than the one above it
            const float lo = .80f + .045f * k;
            Sound &A = bus[BLOW];
            thing(A, t, lo, {{74, .26f, 1.f}, {131, .20f, .9f}, {212, .15f, .7f}, {365, .10f, .5f}, {640, .07f, .4f}, {1120, .05f, .3f}},
                .34f, {1, at, .4f}, .0002f);
            A.hiss(t, 1500 * p, .7f, .030f, .50f, {1, at, .4f}, 40 + k);
        }
        std::vector<std::pair<float, float>> big;
        for (auto &q : w.bond.w) {
            if (q.broke > 1) continue;
            const float s = film(w.start + q.broke), e = std::pow(q.area * 1e6f, .8f);
            if (s >= END) continue;
            crack.add(s, e, pan(w.at + dir(w.place(), w.bond.g[q.a].m.c), s));
            big.push_back({e, s});
        }
        const size_t n = std::min<size_t>(70, big.size());
        std::partial_sort(big.begin(), big.begin() + n, big.end(), [](auto &a, auto &b) { return a.first > b.first; });
        for (size_t i = 0; i < n; i++) {
            const float s = big[i].second, q = pitch(s);
            for (int m = 0; m < 3; m++)
                bus[CRACK].mode(s, R.f(1500, 6200) * q, R.f(.010f, .035f) / q, R.f(.010f, .032f),
                    {1, std::clamp(at + R.f(-.5f, .5f), -.8f, .8f), .55f});
        }
    }
    crack.play(bus[CRACK], [&](float t) { return 5200 * pitch(t); }, 1.1f, .0050f, .42f, .016f, .45f, 71, .25f);
    {  // the oak: a blow, a groan as it bends, and the fibres that let go one by one
        Sound &A = bus[OAK];
        const float t = film(K.oak.start), t1 = film(K.oak.start + K.oak.turnAt);
        thing(A, t, 1,
            {{41, .50f, 1.f}, {63, .42f, 1.f}, {97, .32f, .9f}, {143, .24f, .75f}, {208, .17f, .55f}, {294, .12f, .45f}, {428, .085f, .34f},
                {631, .06f, .25f}, {927, .04f, .2f}},
            .52f, {1, 0, .35f}, .0002f);
        A.hiss(t, 700, .6f, .050f, .85f, {1, 0, .35f}, 61);
        A.hiss(t, 2400, .7f, .018f, .80f, {1, 0, .4f}, 62);
        for (auto &q : K.oak.bond.w) {
            if (q.broke > 1) continue;
            const float s = film(K.oak.start + q.broke);
            if (s < END) fibre.add(s, std::pow(q.area * 1e6f, .7f), pan(K.oak.bond.g[q.a].m.c, s));
        }
        fibre.play(A, [&](float s) { return 1500 * pitch(s) + 300; }, 1.3f, .0060f, .50f, .030f, .35f, 72, .10f);
        fibre.play(A, [&](float s) { return 310 * pitch(s) + 60; }, 5.f, .0050f, .45f, .060f, .3f, 73);
        Sound::Filter f;
        float ph = 0;
        for (size_t i = size_t(t * rate); i < std::min(A.n, size_t((t1 + .35f) * rate)); i++) {  // wood that is bent talks in jerks
            const float s = float(i) / rate, u = (s - t) / (t1 - t), env = step01(0, .12f, u) * step01(1.25f, .8f, u);
            ph += (47 + 26 * std::sin(3.1f * u) + 9 * std::sin(u * 23)) / rate;
            const float jerk = std::exp(-18 * (ph - std::floor(ph)));
            f.run(jerk * R.f(.4f, 1), 240 + 130 * u, 3.2f, rate);
            A.put(i, f.band * .42f * env, {1, 0, .35f});
        }
    }
    // Landings: size sets the pitch, speed the loudness, and what a piece lands on how quickly it falls silent.
    std::vector<float> quiet(H.b.size(), -1);
    Many small(END), scrape(END);
    struct Hit {
        float t, loud;
        size_t i;
    };
    std::vector<Hit> hits;
    for (size_t i = 0; i < H.log.size(); i++) {
        const Touch &k = H.log[i];
        const Body &b = H.b[k.body];
        const float t = film(k.t);
        if (t >= END || k.body == K.iFeather || k.other == K.iFeather) continue;
        if (!k.hit) {
            if (k.vt > .02f) scrape.add(t, std::min(60.f, k.force) * len(k.b - k.a), 0);
            continue;
        }
        if (k.vn < .09f) continue;
        const float g = 1000 / b.im, p = pitch(t);
        if (b.tag == 3 || (b.tag == 5 && g < .004f) || t < quiet[k.body]) {
            small.add(t, std::min(1.f, g * k.vn * k.vn), pan(k.a, t));
            continue;
        }
        quiet[k.body] = t + .020f / p;
        hits.push_back({t, std::pow(k.vn, 1.35f) * std::pow(g, .36f), i});
    }
    small.play(bus[LAND], [&](float t) { return 6800 * pitch(t); }, 1.0f, .012f, .16f, .010f, .45f, 81, .3f);
    {  // the ear takes the loudest few of what comes at once, and nothing that is much softer than what it has just heard
        Sound &A = bus[LAND];
        std::sort(hits.begin(), hits.end(), [](const Hit &a, const Hit &b) { return a.loud > b.loud; });
        std::vector<uint8_t> full(size_t(END * 20) + 1, 0);
        std::vector<float> top(full.size() + 1, 0);
        for (auto &h : hits) {
            const size_t w = size_t(h.t * 20);
            uint8_t &n = full[w];
            if (n >= 2 || h.loud < .22f * std::max(top[w], w ? .7f * top[w - 1] : 0.f)) continue;
            top[w] = std::max(top[w], h.loud);
            n++;
            const Touch &k = H.log[h.i];
            const Body &b = H.b[k.body];
            const float g = 1000 / b.im, p = pitch(h.t), t = h.t;
            const Sound::Place at = {1, pan(k.a, t), .45f};
            Rng q(uint32_t(k.body) * 77 + 5);  // the same piece always has the same voice
            if (k.body == K.iEgg) {
                const float l = .16f * std::min(1.5f, k.vn);
                thing(A, t, p, {{620, .020f, .9f}, {1180, .012f, .6f}, {2350, .007f, .4f}}, l, at, .0002f);
            } else if (k.body == K.iSpoon) {
                const float l = .13f * std::min(1.6f, k.vn);
                thing(A, t, p, {{1240, .34f, .55f}, {2870, .42f, .8f}, {4410, .28f, .6f}, {6930, .16f, .45f}, {9300, .09f, .3f}}, l, at,
                    .00003f);
            } else if (b.tag >= 4) {
                const float l = .10f * std::min(2.f, k.vn) * std::pow(g, .3f),
                            hz = std::clamp(1500 * std::pow(1 / std::max(g, .01f), .28f), 420.f, 3200.f);
                thing(A, t, p * hz, {{1, .014f, 1.f}, {2.76f, .008f, .6f}, {5.4f, .005f, .3f}}, l, at, .0001f);
            } else {
                const float hz = std::clamp(2500 * std::pow(1 / std::max(g, 1e-6f), .30f), 640.f, 9500.f) * q.f(.85f, 1.18f),
                            loud = .115f * std::pow(h.loud, .55f), tau = .038f * std::pow(g, .20f) * (k.other == -1 ? .70f : 1.15f);
                const float ratio[6] = {1, 1.47f, 2.18f, 2.96f, 3.77f, 5.0f};
                for (int m = 0; m < 6; m++)
                    A.mode(t, hz * ratio[m] * q.f(.93f, 1.07f) * p, tau / (1 + .60f * m) / std::pow(p, .35f),
                        loud * q.f(.4f, 1.f) / (1 + .30f * m), at, .00004f);
                A.hiss(t, 5200 * p, .9f, .0026f / p, loud * .9f, at, R.u());
            }
            if (k.other == -1) {  // and the table answers
                const float tok = .032f * std::pow(std::min(60.f, g) * k.vn, .50f), l = std::pow(p, .6f);
                thing(A, t, l, {{118, .050f, .8f}, {231, .036f, .9f}, {397, .024f, .9f}, {655, .014f, .6f}}, tok * .5f, at, .0002f);
            }
        }
    }
    scrape.play(bus[LAND], [&](float t) { return 3600 * pitch(t) + 400; }, 1.5f, .040f, .050f, .020f, .3f, 91);
    {  // whatever flies past is heard as air, the more the faster and the nearer
        Many fly(END);
        for (float t = film(K.oak.start); t < END; t += 1 / Many::RATE) {
            const float s = CLOCK.sim(t * FPS);
            const f3 e = K.eye(t * FPS);
            for (int k = 0; k < int(K.shard.size()); k++) {
                const f3 a = H.poseAt(k, s).columns[3].xyz, v = (H.poseAt(k, s + 5e-4f).columns[3].xyz - a) / 5e-4f;
                const float u = len(v);
                if (u > .4f) fly.add(t, sq_(H.b[k].rad) * u * u * u / std::max(.004f, dot(a - e, a - e)), pan(a, t));
            }
        }
        fly.play(bus[FLY], [&](float t) { return 260 + 900 * pitch(t); }, .7f, .016f, .7f, .060f, .3f, 95);
    }
    {  // under the frozen time a low held fifth, and when the dust stands in the light the chord opens. Nobody struck these notes
        const float note[7][4] = {{36.71f, .80f, 0, 0}, {55.f, .42f, 0, 0}, {73.42f, .60f, .5f, .35f}, {110.f, .52f, 1, -.35f},
            {146.83f, .46f, 1, .35f}, {220.f, .30f, 1, -.35f}, {293.66f, .15f, 1, .35f}};
        Sound &A = bus[MUSIC];
        const float t0 = (TOUCH + 5) / FPS, t1 = 138 / FPS, high = 369.99f;
        for (int k = 0; k < 8; k++) {
            const float hz = k < 7 ? note[k][0] : high, amp = k < 7 ? note[k][1] : .12f, late = k < 7 ? note[k][2] : 1,
                        side = k < 7 ? note[k][3] : -.2f, from = mix(t0, t1, late);
            for (size_t i = size_t(from * rate); i < A.n; i++) {
                const float s = float(i) / rate,
                            env = step01(from, from + 2.6f, s) * step01(END, END - .5f, s) * (late ? 1 : 1 - .6f * step01(t1, t1 + 2, s));
                const float beat =
                    std::sin(TAU * hz * s) + std::sin(TAU * hz * 1.0031f * s + k) + .22f * std::sin(TAU * hz * 2.002f * s + 2 * k);
                A.put(i, beat * amp * .021f * env, {1, side, .9f});
            }
        }
    }
    // The mix: how loud each group may become, in decibels, at which frame. Before the oak breaks everything else holds its breath.
    typedef std::vector<std::pair<float, float>> Ride;
    auto ride = [](const Ride &r, float t) {
        const float f = t * FPS;
        size_t i = 0;
        while (i + 2 < r.size() && f > r[i + 1].first) i++;
        return std::pow(10.f, mix(r[i].second, r[i + 1].second, sat((f - r[i].first) / (r[i + 1].first - r[i].first))) / 20);
    };
    const Ride most[BUSES] = {{{0, 0}, {1, 0}}, {{0, -31}, {292, -31}},
        {{59, -17}, {66, -22}, {76, -23}, {79, -19}, {92, -19}, {122, -22}, {188, -30}, {292, -40}}, {{0, -11}, {292, -11}},
        {{0, -9.5f}, {104, -9.5f}, {130, -18}, {292, -30}},
        {{59, -30}, {70, -26}, {88, -25}, {122, -23}, {174, -20}, {200, -16}, {234, -16}, {256, -29}, {272, -36}, {292, -46}},
        {{88, -21}, {122, -23}, {198, -28}, {292, -40}}};
    const float blow = film(K.oak.start);
    Sound A(rate, END);
    for (int k = 0; k < BUSES; k++) {
        if (k != AIR) bus[k].level([&](float t) { return ride(most[k], t); });
        A.add(bus[k], [&](float t) {
            return k == OAK || k == AIR ? 1 : 1 - .72f * step01(blow - .16f, blow - .03f, t) * step01(blow + .75f, blow + .20f, t);
        });
    }
    if (getenv("GAB_STEMS")) {
        fprintf(stderr, "frame    air music crack  blow   oak  land   fly   all  peak\n");
        for (float t = 0; t < END; t += .25f) {
            fprintf(stderr, "%5.0f ", t * FPS);
            for (int k = 0; k <= BUSES; k++) {
                const Sound &B = k < BUSES ? bus[k] : A;
                double e = 0;
                const size_t a = size_t(t * rate), b = std::min(B.n, size_t((t + .25f) * rate));
                for (size_t i = a; i < b; i++) e += sq_(B.l[i]) + sq_(B.r[i]);
                fprintf(stderr, " %5.1f", 10 * std::log10(e / (2. * (b - a)) + 1e-9));
            }
            float top = 0;
            for (size_t i = size_t(t * rate); i < std::min(A.n, size_t((t + .25f) * rate)); i++)
                top = std::max({top, std::fabs(A.l[i]), std::fabs(A.r[i])});
            fprintf(stderr, " %5.2f\n", top);
        }
    }
    A.room(.62f, .36f, .24f);
    return A.master(.89f, 1.f);
}
