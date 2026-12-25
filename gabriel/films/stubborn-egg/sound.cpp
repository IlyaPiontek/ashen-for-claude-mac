// The Stubborn Egg · what the contact log sounds like. While time runs slowly, everything rings lower and longer.
#include "sound.h"
#include "take.h"

std::vector<float> score(const Stage &S, const Take &K, int rate) {
    const World &W = K.W;
    Sound A(rate, FRAMES / FPS);
    Rng R(5);
    auto film = [](float sim) { return CLOCK.frame(sim) / FPS; };
    auto pace = [](float sec) { return (CLOCK.sim(sec * FPS + .5f) - CLOCK.sim(sec * FPS - .5f)) * FPS; };
    auto pitch = [&](float sec) {
        return std::pow(std::clamp(pace(sec), .02f, 1.f), .23f);
    };  // slower means lower, but porcelain has to stay porcelain
    auto pan = [](float x) { return std::clamp(x / .30f, -.75f, .75f); };

    // the room before anything happens: air, and a house around it
    {
        Sound::Filter a, b, c;
        Rng q(3);
        for (size_t i = 0; i < A.n; i++) {
            float in = std::min(1.f, i / (.5f * rate)), x = q.f(-1, 1), y = q.f(-1, 1);
            a.run(x, 190, .5f, rate);
            b.run(y, 230, .5f, rate);
            c.run(x - y, 5200, .5f, rate);
            A.l[i] += (a.low * .030f + c.band * .0026f) * in;
            A.r[i] += (b.low * .030f - c.band * .0026f) * in;
        }
    }
    {  // the hand: air pushed aside by the head, loudest just before it lands
        Sound::Filter f, g;
        Rng q(8);
        float v = 0, vs = 0;
        f3 last = pt(hammerPose(0), V(0));
        size_t step = size_t(rate / FPS / 16);
        const size_t hit = size_t(HIT / FPS * rate), lift = size_t(108 / FPS * rate);
        for (size_t i = 0; i < A.n; i++) {
            if (i == hit) i = lift, vs = 0;  // in between, the hand holds still
            if (i % step == 0) {
                f3 p = pt(hammerPose(i < hit ? std::min(HIT - .01f, float(i) / rate * FPS + 1.1f) : float(i) / rate * FPS),
                    V(0));  // air is pushed ahead of the steel
                v = len(p - last) / (float(step) / rate);
                last = p;
            }
            vs += (v - vs) * .0009f;
            float u = vs / swingSpeed();
            f.run(q.f(-1, 1), 190 + 900 * u, .9f, rate);
            g.run(f.band, 110, .6f, rate);
            A.put(i, g.high * 1.9f * std::pow(u, 1.25f), {1, .05f, .15f});
        }
    }
    // aiming: the face just touches the shell. Listen closely and it is not steel.
    for (auto k : {std::pair{18.6f, 1.f}, {20.4f, .35f}}) {
        float t = k.first / FPS;
        const float m[5][3] = {{1480, .010f, .5f}, {2350, .014f, .8f}, {3740, .020f, .6f}, {5210, .016f, .4f}, {7400, .009f, .25f}};
        for (auto &q : m) A.mode(t, q[0], q[1], q[2] * .13f * k.second, {1, 0, .5f}, .00004f);
    }
    {  // the blow: oak, then glaze
        float t = HIT / FPS;
        const float oak[9][3] = {{61, .30f, 1.f}, {94, .24f, .9f}, {139, .17f, .75f}, {203, .13f, .55f}, {287, .10f, .42f},
            {421, .070f, .30f}, {618, .048f, .22f}, {905, .030f, .16f}, {1330, .018f, .10f}};
        for (auto &q : oak) A.mode(t, q[0], q[1], q[2] * .62f, {1, 0, .35f}, .0002f);
        for (int i = 0; i < 64; i++) {
            float hz = 1500 * std::pow(8.f, R.f());
            A.mode(t + R.f(0, .006f), hz, R.f(.008f, .055f) * std::pow(2500 / hz, .35f), R.f(.02f, .10f), {1, R.f(-.4f, .4f), .5f});
        }
        A.hiss(t, 3600, .6f, .010f, .95f, {1, 0, .4f}, 11);
        A.hiss(t, 900, .7f, .016f, .55f, {1, 0, .3f}, 12);
        for (size_t i = 0; i < size_t(1.5f * rate); i++) {  // time stops: the floor falls away under the sound
            float s = float(i) / rate, ph = TAU * (34 * s + 30 * .16f * (1 - std::exp(-s / .16f)));
            A.put(size_t(t * rate) + i, std::sin(ph) * .36f * std::exp(-s / .42f) * std::min(1.f, s / .004f), {1, 0, .1f});
        }
    }
    // cracks: every shard that comes free snaps once
    for (auto &b : W.b)
        if (b.tag == 2 && b.release < CLOCK.sim(100)) {
            float t = film(b.release), p = pitch(t), g = std::pow(1 / b.im * 1000, .3f);
            A.hiss(t, 5200 * p * R.f(.7f, 1.4f), 1.4f, .0045f / p, .16f * g, {1, pan(b.x.x) * .5f, .5f}, R.u());
            for (int k = 0; k < 4; k++) A.mode(t, R.f(2200, 7600) * p, .014f / p, .035f * g, {1, pan(b.x.x) * .5f, .55f});
        }
    // landings: size sets the pitch, speed the loudness, and what it lands on how quickly it dies
    std::vector<float> quiet(W.b.size(), -1), scrape(size_t(FRAMES / FPS * 400) + 2, 0.f);
    for (auto &k : W.log) {
        if (k.body < 0) continue;
        const Body &b = W.b[k.body];
        float t = film(k.t);
        if (!k.hit) {
            if (b.tag == 2 && k.other == -1) {
                size_t i = size_t(t * 400);
                if (i < scrape.size()) scrape[i] += k.force * len(k.b - k.a);
            }
            continue;
        }
        if (k.vn < .11f || t < quiet[k.body]) continue;
        float g = 1000 / b.im, p = pitch(t);
        quiet[k.body] = t + .014f / p;
        Sound::Place at = {1, pan(k.a.x), .45f};
        if (b.tag == 1) continue;
        if (b.tag == 4) {
            A.hiss(t, 1800 * p, 1.2f, .002f / p, .010f * k.vn, at, R.u());
            continue;
        }
        Rng q(uint32_t(k.body) * 77 + 5);  // the same piece always has the same voice
        float hz = std::clamp(2900 * std::pow(1 / std::max(g, 1e-6f), .30f), 1150.f, 11500.f) * q.f(.85f, 1.18f),
              loud = .135f * std::pow(k.vn, 1.35f) * std::pow(g, .36f), tau = .034f * std::pow(g, .22f) * (k.other == -1 ? .75f : 1.2f);
        const float ratio[6] = {1, 1.51f, 2.27f, 2.93f, 3.88f, 5.1f};
        for (int m = 0; m < 6; m++) {
            float x = hz * ratio[m] * q.f(.93f, 1.07f);
            A.mode(t, x * p, tau / (1 + .55f * m) / p, loud * q.f(.4f, 1.f) / (1 + .25f * m), at, .00003f);
        }
        A.hiss(t, 6200 * p, .9f, .0022f / p, loud * .9f, at, R.u());
        if (k.other == -1) {  // and the table answers
            float tok = .060f * std::pow(g * k.vn, .75f);
            const float o[4][3] = {{231, .032f, .8f}, {397, .022f, 1.f}, {655, .014f, .7f}, {1080, .008f, .45f}};
            for (auto &m : o) A.mode(t, m[0] * std::pow(p, .6f), m[1] / p, m[2] * tok * .5f, at, .0002f);
        }
    }
    {  // glaze on varnish: the scratches, as long as they are being made
        Sound::Filter f;
        Rng q(21);
        float e = 0;
        for (size_t i = 0; i < A.n; i++) {
            float t = float(i) / rate, w = scrape[std::min(scrape.size() - 1, size_t(t * 400))];
            e += (std::sqrt(w) - e) * .004f;
            f.run(q.f(-1, 1), 4300 * pitch(t) + 500, 1.6f, rate);
            A.put(i, f.band * std::min(.05f, e * 1.4f), {1, 0, .3f});
        }
    }
    {  // the egg on its way: a soft low roll
        Sound::Filter f;
        Rng q(31);
        float v = 0;
        for (size_t i = size_t(HIT / FPS * rate); i < A.n; i++) {
            float t = float(i) / rate, s = CLOCK.sim(t * FPS);
            if (i % 240 == 0) v = len(W.poseAt(0, s + .004f).columns[3].xyz - W.poseAt(0, s).columns[3].xyz) / .004f * pace(t);
            f.run(q.f(-1, 1), 230, 1.3f, rate);
            A.put(i, f.band * std::min(.05f, .30f * v), {1, .1f, .3f});
        }
    }
    {  // while the camera goes down to the dent, one held breath of a chord: the only note here that nobody struck
        const float note[6][2] = {{73.42f, .60f}, {110.f, .55f}, {146.83f, .50f}, {220.f, .34f}, {293.66f, .17f}, {369.99f, .13f}};
        const float t0 = 145 / FPS, t1 = FRAMES / FPS;
        for (int k = 0; k < 6; k++)
            for (size_t i = size_t(t0 * rate); i < A.n; i++) {
                float s = float(i) / rate, u = (s - t0) / (t1 - t0), env = step01(0, .75f, u) * step01(1, .93f, u);
                float beat = std::sin(TAU * note[k][0] * s) + std::sin(TAU * note[k][0] * 1.0031f * s + k) +
                             .22f * std::sin(TAU * note[k][0] * 2.002f * s + 2 * k);
                A.put(i, beat * note[k][1] * .021f * env, {1, (k & 1 ? .35f : -.35f), .9f});
            }
    }
    A.room(.55f, .38f, .22f);
    return A.master(.89f, 1.25f);
}
