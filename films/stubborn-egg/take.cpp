// The Stubborn Egg · the chain of consequences that starts with one blow, and the judge who picks the take.
#include "take.h"

void Stage::lay() {  // let the egg find its own balance before anyone touches it
    float a = 0;
    f3 com = V(-.35f * MM, 0, 0);
    for (int i = 0; i < 400; i++) {
        quat q = axisAngle(V(0, 0, 1), a);
        f3 s = support(simd_act(simd_inverse(q), V(0, -1, 0)));
        a += simd_act(q, s - com).x * 4;
    }
    rest = simd_mul(simd_mul(axisAngle(V(0, 1, 0), -30 * DEG), axisAngle(V(0, 0, 1), a)), axisAngle(V(1, 0, 0), 25 * DEG));
}
f3 Stage::support(f3 d) const {  // the point of the egg that lies furthest in a direction
    float lo = -egg.L * .5f, hi = egg.L * .5f, k = std::hypot(d.y, d.z);
    auto f = [&](float x) { return d.x * x + k * egg.r(x); };
    for (int i = 0; i < 44; i++) {
        float a = lo + (hi - lo) * .382f, b = lo + (hi - lo) * .618f;
        if (f(a) < f(b)) lo = a;
        else hi = b;
    }
    float x = (lo + hi) * .5f, r = egg.r(x);
    return k > 1e-7f ? V(x, d.y / k * r, d.z / k * r) : V(x, 0, 0);
}
f3 Grain::at(float t) const {  // powder: thrown out, stopped by the air, then sinking
    t = std::min(t, land);
    f3 vt = V(0, -9.81f * tau, 0);
    return x + (v - vt) * (tau * (1 - std::exp(-t / tau))) + vt * t;
}

static void addEgg(const Stage &S, World &W) {
    Body e;
    e.tag = 1;
    const Egg &egg = S.egg;
    Mass k;
    k.m = Blow::EGG;
    f3 g = V(egg.L, egg.B, egg.B) * .5f;
    k.I = simd_diagonal_matrix(V(g.y * g.y + g.z * g.z, g.x * g.x + g.z * g.z, g.x * g.x + g.y * g.y) * (k.m / 5));
    e.mass(k);
    e.rad = egg.B * .5f;
    e.q = S.rest;
    f3 r = simd_act(S.rest, S.support(simd_act(simd_inverse(S.rest), V(0, -1, 0))));
    e.x = -r;
    m4 c = gab::pose(e.q, e.x);
    float dent = S.blow.dent, v = S.blow.roll, a = S.blow.radius;
    e.carry = [c, dent](float t) {
        m4 k = c;
        k.columns[3].y -= dent * (1 - std::exp(-std::max(0.f, t) / 3e-4f));
        return k;
    };
    e.release = .0022f;
    // The blow lands a hair in front of the crown, so the egg has to roll about its long axis, away from the camera.
    e.onRelease = [v](Body &b, float) {
        f3 ax = b.rotv(V(1, 0, 0));
        ax.y = 0;
        b.w = unit(ax) * (-v / b.rad);
        b.v = cross(b.w, V(0, b.rad, 0));
    };
    W.b.push_back(e);
    W.round = 0;
    W.roll = .030f;
    W.reach = .030f;
    W.roundSd = [&egg](f3 p) { return egg.sd(p); };
    W.roundGrad = [&egg](f3 p) { return egg.grad(p); };
    W.roundSupport = [&S](f3 d) { return S.support(d); };
    W.pit = [a, dent](float q) { return q < a ? -dent * sq_(1 - sq_(q / a)) : 0.f; };  // it has to climb out of its own dent
}

std::shared_ptr<Take> play(const Stage &S, uint32_t seed) {
    auto take = std::make_shared<Take>();
    Take &K = *take;
    World &W = K.W;
    K.seed = seed;
    Rng R(seed);
    auto hp = [](float t) { return hammerPose(CLOCK.frame(t)); };
    addEgg(S, W);

    // shards: each one is free when the crack front, running at 17 m/s of film time, has gone around it
    for (size_t i = 0; i < S.parts.size(); i++) {
        const Part &p = S.parts[i];
        if (p.kind == Part::COLLAR) {
            K.partBody.push_back(-1);
            continue;
        }
        Body b;
        b.mass(p.mass);
        b.points(p.pts, uint32_t(i + 1));
        b.field = &p.field;
        b.tag = 2;
        f3 c = p.mass.c;
        b.carry = [hp, c](float t) { return hp(t) * move(c); };
        b.release = 1e-5f + std::max(0.f, p.dist - .015f) / 17.f + (p.dist > .015f ? R.f(0, .0008f) : 0);
        uint32_t sd = R.u();
        float dist = p.dist;
        if (p.kind == Part::CLAW) {
            K.claw = int(W.b.size());
            b.release = CLOCK.sim(CLAW_DROPS);
            b.e = .30f;
            f3 v = V(R.f(-.45f, -.15f), 0, R.f(.0f, .25f)), w = V(R.f(-1.f, 2.f), R.f(-2.f, 2.f), R.f(1.f, 4.f));
            b.onRelease = [v, w](Body &k, float) {
                k.v += v;
                k.w += w;
            };
        } else if (p.kind == Part::RING) {
            K.ring = int(W.b.size());
            f3 v = V(R.f(.35f, .85f), R.f(.35f, .75f), R.f(-.10f, .30f)), w = V(R.f(-9, 4), R.f(-6, 6), R.f(-15, -4));
            b.onRelease = [v, w](Body &k, float) {
                k.v = v;
                k.w = w;
            };
        } else
            b.onRelease = [hp, c, sd, dist](Body &k, float t) {
                Rng r(sd);
                f3 ax = pt(hp(t), V(c.x > .012f ? c.x * .55f : 0, c.y, 0)), out = k.x - ax;
                out.y *= .2f;
                out = unit(out + r.dir() * .002f);
                float near = std::exp(-dist / .050f), sz = std::cbrt(1 / (k.im * 2450));
                k.v = k.v * .30f + out * (.32f + 1.05f * near) * r.f(.15f, 1.45f) + V(0, .10f + .62f * r.f() * (.35f + near), 0) +
                      r.dir() * .10f;
                k.w = r.dir() * r.f(7, 22) * std::min(2.4f, .008f / sz);
            };
        K.partBody.push_back(int(W.b.size()));
        W.b.push_back(std::move(b));
    }
    // flakes come off the crack lines, most of them near the face
    for (int i = 0; i < 300; i++) {
        int m = int(R.f() * S.chips.size()) % int(S.chips.size());
        float dist = 2 + 118 * std::pow(R.f(), 2.1f), sc = mix(.50f, 3.1f, std::pow(R.f(), 2.7f)) * MM;
        f3 p;
        for (int k = 0; k < 400; k++) {
            p = V(R.f(-20, 48), -64 + dist + R.f(-3, 3), R.f(-17, 17)) * MM;
            if (std::fabs(headSdf(p)) < 1.2f * MM) break;
        }
        if (p.x > .013f && std::fabs(p.y) < .019f) p.x = -.012f;
        Body b;
        Mass k = S.chips[m].mass;
        k.m *= 2450;
        k.I = simd_mul(2450.f, k.I);
        b.mass(k, sc);
        b.points(S.chips[m].pts, 500 + i, sc);
        b.tag = 3;
        b.drag = .55f * MM / sc;
        b.e = .30f;
        m4 tilt = rot(R.dir(), R.f(0, 6));
        b.carry = [hp, p, tilt](float t) { return hp(t) * move(p) * tilt; };
        b.release = 1e-5f + std::max(0.f, dist - 10) * MM / 17.f;
        uint32_t sd = R.u();
        b.onRelease = [hp, p, sd, dist](Body &q, float t) {
            Rng r(sd);
            f3 out = unit(q.x - pt(hp(t), V(0, p.y, 0)) + r.dir() * .003f);
            q.v = q.v * .15f + out * mix(3.3f, 1.0f, dist / 120) * r.f(.4f, 1.25f) + V(0, r.f(.1f, 1.3f), 0) + r.dir() * .35f;
            q.w = r.dir() * r.f(20, 130);
        };
        K.small.push_back({m, int(W.b.size()), sc});
        W.b.push_back(std::move(b));
    }
    // crumbs of oak, squeezed out around the dent
    for (int i = 0; i < 16; i++) {
        int m = i % int(S.crumbs.size());
        float sc = R.f(.35f, .95f) * MM, a = R.f(0, TAU);
        f3 p = V(std::cos(a), 0, std::sin(a)) * (S.blow.radius * R.f(1.0f, 1.3f)) + V(0, .6f * MM, 0);
        Body b;
        Mass k = S.crumbs[m].mass;
        k.m *= 640;
        k.I = simd_mul(640.f, k.I);
        b.mass(k, sc);
        b.points(S.crumbs[m].pts, 900 + i, sc);
        b.tag = 4;
        b.drag = 1.6f * MM / sc;
        b.e = .15f;
        m4 tl = rot(V(0, 1, 0), R.f(-.5f, .5f));
        b.carry = [p, tl](float) { return move(p) * tl; };
        b.release = .0004f;
        float up = R.f(.25f, .95f), o = R.f(.3f, .9f);
        uint32_t sd = R.u();
        b.onRelease = [p, up, o, sd](Body &q, float) {
            Rng r(sd);
            q.v = unit(V(p.x, 0, p.z)) * o + V(0, up, 0);
            q.w = r.dir() * r.f(10, 60);
        };
        K.small.push_back({-m - 1, int(W.b.size()), sc});
        W.b.push_back(std::move(b));
    }
    Rail hd;
    hd.pose = hp;
    hd.sd = [](f3 p) {
        f3 q = p / MM;  // the collar stays on the handle
        float col = std::max(std::fabs(q.x - 20) - 6.5f, (std::hypot(q.y / 17.2f, q.z / 15.0f) - 1) * 15);
        return std::min(handleSdf(p), col * MM);
    };
    hd.mu = .14f;  // glazed porcelain on varnish
    W.rails.push_back(hd);
    // powder: too light to roll or bounce, so it has a closed form
    for (int i = 0; i < 2600; i++) {
        Grain g;
        bool jet = i < 1500;
        float a = R.f(0, TAU), d = jet ? 0 : 118 * std::pow(R.f(), 1.4f);
        g.birth = .0002f + d * MM / 17.f;
        f3 o = V(std::cos(a) * R.f(9, 15), -63 + d, std::sin(a) * R.f(9, 14)) * MM;
        g.x = pt(hp(g.birth), o);
        g.v = unit(V(o.x, 0, o.z) + R.dir() * .004f) * (jet ? R.f(.5f, 4.6f) : R.f(.2f, 1.7f)) +
              V(0, jet ? R.f(-.2f, 1.5f) : R.f(-.3f, .8f), 0);
        g.size = mix(.035f, .19f, std::pow(R.f(), 3.f)) * MM;
        g.tau = mix(.018f, .10f, sat(g.size / (.19f * MM)));
        g.land = 9;
        for (float t = .002f; t < 4; t += .004f)
            if (g.at(t).y < g.size * .5f) {
                g.land = t;
                break;
            }
        K.grains.push_back(g);
    }
    W.run(CLOCK.sim(float(FRAMES) + 1));
    return take;
}

// ---- casting --------------------------------------------------------------------------------------
// Nothing in a take is nudged into place. Many are played, and the one that tells the story best is kept: the dent
// lies in the sun and open to the lens, the egg has rolled a little, the pieces frame it on both sides.
Verdict judge(const Stage &S, const Take &K) {
    Verdict v;
    const World &W = K.W;
    float end = CLOCK.sim(FRAMES - 1);
    m4 E = W.poseAt(0, end), iE = simd_inverse(E);
    f3 e0 = W.poseAt(0, 0).columns[3].xyz;
    v.egg = E.columns[3].xyz;
    v.travel = std::hypot(v.egg.x - e0.x, v.egg.z - e0.z);
    auto clear = [&](f3 p, f3 d, float L) {
        for (float s = .6e-3f; s < L; s += .8e-3f) {
            f3 q = p + d * s;
            if (S.egg.sd(pt(iE, q)) < 0) return false;
            for (auto &k : W.b) {
                if (!k.field) continue;
                f3 l = q - k.x;
                if (simd_length_squared(l) < k.rad * k.rad && k.field->at(k.inv(l)) < 0) return false;
            }
        }
        return true;
    };
    std::vector<f3> look = {V(0, .0003f, 0)};
    float r = S.blow.radius;
    for (int i = 0; i < 8; i++) look.push_back(V(std::cos(i * TAU / 8) * r, .0003f, std::sin(i * TAU / 8) * r));
    for (int i = 0; i < 8; i++) look.push_back(V(-.003f + .0016f * i, .0006f + .0003f * i, r * .93f));
    for (f3 p : look) {
        f3 d = closeEye() - p;
        v.lit += clear(p, sunDir(), .16f);
        v.seen += clear(p, unit(d), len(d) - .01f);
    }
    v.lit /= look.size();
    v.seen /= look.size();
    int n = 0;
    for (auto &k : W.b) {
        if (k.tag == 2) {
            n++;
            bool in = std::fabs(k.x.x) < .16f && k.x.z > -.17f && k.x.z < .085f;
            v.inside += in;
            v.left += in && k.x.x < -.03f;
            v.right += in && k.x.x > .03f;
        } else if (k.tag == 3 || k.tag == 4) {
            f3 a = look[0], b = V(std::clamp(k.x.x, -.003f, .0095f), 0, r * .93f);
            v.litter += len(V(k.x.x - a.x, 0, k.x.z - a.z)) < r * .9f || len(V(k.x.x - b.x, 0, k.x.z - b.z)) < .0016f;
        }
    }
    v.inside /= std::max(1, n);
    Wounds law(0, 0, .001f, .001f, .001f);
    for (auto &k : W.log)
        if (k.other == -1 && k.body >= 0 && k.hit) {  // scratches worth seeing: near the dent, and across the table in front
            const Body &b = W.b[k.body];
            float ed = b.edge[k.point], d = std::min(law.bite(k.force, ed) * 1.35f, .50e-3f);
            if (d < .022e-3f) continue;
            float L = law.run(k, b, d, ed) * 1000;
            f3 m = k.a + k.side / std::max(1e-6f, k.vt) * (L * .0005f);
            if (L < 1.5f) continue;
            // in the last frame: what counts is one mark that can be read, not the sum of many small ones
            if (m.x > -.032f && m.x < .036f && m.z > -.004f && m.z < .034f && k.t < CLOCK.sim(CLAW_DROPS)) {
                float show = L * std::min(1.f, d / .04e-3f);
                f3 p = V(m.x, .0004f, m.z), to = closeEye() - p;
                if (show > v.scratch && clear(p, sunDir(), .16f) && clear(p, unit(to), len(to) - .01f))
                    v.scratch = show, v.mark = m, v.maker = std::hypot(b.x.x - m.x, b.x.z - m.z);
            }
            if (std::fabs(m.x) < .13f && m.z > -.06f && m.z < .08f) v.far += L;
        }
    float room = 1;  // nothing may stand in front of the lens when it comes down
    for (auto &k : W.b)
        if (k.tag <= 2) room = std::min(room, len(k.x - closeEye()) - k.rad);
    v.ring = K.ring >= 0 ? W.b[K.ring].x : V(0);
    v.claw = K.claw >= 0 ? W.b[K.claw].x : V(0);
    auto band = [](float x, float a, float b, float soft) { return sat(1 - std::max({0.f, a - x, x - b}) / soft); };
    v.score = 30 * v.lit + 30 * v.seen + 12 * band(v.travel, .028f, .044f, .012f) + 8 * band(v.inside, .5f, 1.f, .3f) +
              6 * band(v.ring.x, .035f, .115f, .04f) * band(v.ring.z, -.07f, .05f, .04f) +
              8 * band(v.claw.x, -.135f, -.045f, .04f) * band(v.claw.z, -.07f, .055f, .04f) + 5 * sat(std::min(v.left, v.right) / 6.f) +
              26 * sat(v.scratch / 8) * (v.maker < .035f ? 1.f : .8f) - 20 * sat((.095f - room) / .03f) + 6 * sat(v.far / 180) -
              3 * std::min(v.litter, 5);
    return v;
}
