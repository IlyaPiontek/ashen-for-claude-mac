// The Stubborn Egg · timing, camera, light, and the chain of consequences that starts with one blow.
#include "damage.h"
#include "film.h"
#include "parts.h"
#include "scene.h"
#include <chrono>

static double now() { return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

// ---- time ---------------------------------------------------------------------------------------
// The blow lands on frame 42. From there physics runs on its own clock, which nearly stops while the cracks run
// and is back to real time when the pieces come down, so every landing has its true weight.
constexpr float FPS = 24, HIT = 42;
static const Track RATE = {{42, .030f}, {48, .030f}, {54, .055f}, {62, .080f}, {78, .098f}, {88, .165f}, {98, .56f}, {106, 1}, {400, 1}};
struct Clock {
    std::vector<float> s;
    static constexpr float D = 1 / 40.f;
    Clock() {
        float a = 0;
        for (int i = 0; i < 400 * 40; i++) {
            s.push_back(a);
            a += RATE(HIT + (i + .5f) * D) * D / FPS;
        }
    }
    float sim(float f) const {
        if (f <= HIT) return (f - HIT) / FPS;
        float u = (f - HIT) / D;
        size_t k = std::min(size_t(u), s.size() - 2);
        return mix(s[k], s[k + 1], u - k);
    }
    float frame(float t) const {
        if (t <= 0) return HIT + t * FPS;
        size_t k = std::upper_bound(s.begin(), s.end(), t) - s.begin();
        k = std::clamp<size_t>(k, 1, s.size() - 1);
        return HIT + (k - 1 + (t - s[k - 1]) / std::max(1e-9f, s[k] - s[k - 1])) * D;
    }
};
static const Clock CLOCK;

// ---- the hand -----------------------------------------------------------------------------------
constexpr float ARM = 255 * MM, STRIKE_T = 2.75f, STRIKE_P = 3.1f, TOP = 134;  // wrist to head; the last frames of the swing
static const Track GAP = {
    {0, 38}, {3, 31}, {8, 5.5f}, {9.5f, 6}, {14, 30}, {18.6f, .5f}, {20.2f, 1.2f}, {25, 33}, {33.5f, 126}, {37, 133.5f}, {39.25f, TOP}};
static const Track LIFT = {{0, 0}, {112, 0}, {124, 17}, {131, 20}, {138, 26}, {170, 31}},
                   TILT = {{0, 0}, {111, 0}, {123, 8.5f}, {128, 10.5f}, {133, 8.5f}, {145, 13}, {170, 14.5f}};
float swingSpeed() { return TOP * MM * STRIKE_P / (STRIKE_T / FPS); }  // metres per second at contact, straight from the curve
constexpr float CRUSH = 5.6f * MM;                                     // how far the head keeps going while its face gives way
m4 hammerPose(float f) {
    float s = CLOCK.sim(f), gap = f < HIT - STRIKE_T ? GAP(f)
                                  : f < HIT          ? TOP * (1 - std::pow((f - HIT + STRIKE_T) / STRIKE_T, STRIKE_P))
                                                     : 0;
    gap *= MM;
    float x = -1.0f * MM, z = .6f * MM, yaw = -15.5f * DEG, phi = std::asin(std::min(.9f, gap * .80f / ARM)),
          y = 44.6f * MM + 64.5f * MM + gap;
    float wob = std::exp(-std::max(0.f, f - 40) * .8f);
    x += (.9f * std::sin(f * .37f) + .5f * std::sin(f * .83f + 1)) * MM * wob * step01(HIT, 30, f);
    z += (1.1f * std::sin(f * .29f + 2) + .4f * std::sin(f * .71f)) * MM * wob * step01(HIT, 30, f);
    phi += .3f * DEG * std::sin(f * .33f) * step01(HIT, 34, f);
    if (s > 0) {
        float tau = CRUSH / swingSpeed();
        y -= CRUSH * (1 - std::exp(-s / tau));
        y += 7.5f * MM * (1 - std::exp(-std::max(0.f, s - .012f) / .05f));
        phi += .85f * DEG * std::sin(TAU * 38 * s) * std::exp(-s / .05f);
        y += LIFT(f) * MM;
        phi += TILT(f) * DEG + .12f * DEG * std::sin(f * .21f) * step01(100, 120, f);
    }
    m4 R = rot(V(0, 1, 0), yaw) * rot(V(0, 0, 1), -phi);
    f3 pivot = V(x, y - std::sin(phi - (s > 0 ? TILT(f) * DEG : 0)) * ARM, z) + dir(rot(V(0, 1, 0), yaw), V(ARM, 0, 0));
    return move(pivot) * R * move(V(-ARM, 0, 0));
}

class StubbornEgg : public Film {
    Mats M;
    Egg egg;
    World W;
    Blow blow;
    std::vector<Part> parts;
    int iTab[2], iRest, iKit, iGlass, iEgg, iHandle, iSpl, iGrain;
    std::vector<int> partMesh, partBody, chipMesh_, crumbMesh;
    struct Small {
        int mesh, body;
        float scale;
    };
    std::vector<Small> small;
    struct Grain {
        f3 x, v;
        float tau, birth, land, size;
    };
    std::vector<Grain> grains;
    int claw = -1;
    float tClaw = 0;
    quat eggRest;
    std::vector<GLight> lights;
    double tSim = 0;

public:
    StubbornEgg() {
        name = "stubborn-egg";
        title = "The Stubborn Egg";
        frames = 168;
        fps = FPS;
    }
    float restAngle() {  // let the egg find its own balance before anyone touches it
        float a = 0;
        auto com = V(-.35f * MM, 0, 0);
        for (int i = 0; i < 400; i++) {
            quat q = axisAngle(V(0, 0, 1), a);
            f3 s = support(simd_act(simd_inverse(q), V(0, -1, 0)));
            f3 r = simd_act(q, s - com);
            a += r.x * 4;
        }
        return a;
    }
    f3 support(f3 d) const {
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
    void build(Scene &s) override {
        makeMaterials(s, M);
        double t0 = now();
        parts = breakHead(M, 92, 5);
        double t1 = now();
        float head = 0;
        for (auto &p : parts) head += p.mass.m;
        blow.solve(head, swingSpeed(), egg.B);
        buildTable(s, M, {blow.dent, blow.radius}, iTab[0], iTab[1], iRest);
        buildKitchen(s, M, iKit, iGlass);
        iEgg = s.add(eggMesh(egg, M.egg));
        iHandle = s.add(handleMesh(M));
        iSpl = s.add(splinterMesh(M.fresh));
        {
            Mesh g;
            g.name = "grain";
            g.mat = M.raw;
            const f3 o[6] = {V(1, 0, 0), V(-1, 0, 0), V(0, 1, 0), V(0, -1, 0), V(0, 0, 1), V(0, 0, -1)};
            for (auto p : o) g.v(p, p);
            const int t[8][3] = {{0, 2, 4}, {2, 1, 4}, {1, 3, 4}, {3, 0, 4}, {2, 0, 5}, {1, 2, 5}, {3, 1, 5}, {0, 3, 5}};
            for (auto &q : t) g.t(q[0], q[1], q[2]);
            iGrain = s.add(std::move(g));
        }
        std::vector<Part> chips, crumbs;
        for (int i = 0; i < 14; i++) chips.push_back(chip(100 + i, M, false));
        for (int i = 0; i < 5; i++) crumbs.push_back(chip(300 + i, M, true));
        simulate(chips, crumbs);
        double t2 = now();
        tSim = t2 - t1;
        for (auto &p : parts) partMesh.push_back(s.add(std::move(p.mesh)));
        for (auto &p : chips) chipMesh_.push_back(s.add(std::move(p.mesh)));
        for (auto &p : crumbs) crumbMesh.push_back(s.add(std::move(p.mesh)));
        for (auto &k : small) k.mesh = k.mesh >= 0 ? chipMesh_[k.mesh] : crumbMesh[-k.mesh - 1];
        Wounds w(-.27f, -.27f + TABLE_Z, .60f, .45f, .15e-3f);
        w.carve(W.log, W.b, TABLE_Z, 1.35f);
        strikeMarks(w, blow);
        s.damage = w.pack();
        double t3 = now();
        fprintf(stderr, "blow: %.2f m/s, %.2f J, %.1f kN at the peak → dent %.2f mm deep, %.1f mm wide · egg leaves at %.2f m/s\n",
            blow.speed, blow.energy, blow.force * 1e-3f, blow.dent * 1e3f, blow.radius * 2e3f, blow.roll);
        fprintf(stderr,
            "%zu shards, %zu flakes · %zu log lines → %d nicks, %d scratch strokes, deepest %.2f mm · fracture %.1fs, physics %.1fs, "
            "carving %.1fs\n",
            parts.size(), small.size(), W.log.size(), w.nicks, w.strokes, w.deepest, t1 - t0, t2 - t1, t3 - t2);
        light(s);
    }
    void simulate(const std::vector<Part> &chips, const std::vector<Part> &crumbs) {
        auto hp = [](float t) { return hammerPose(CLOCK.frame(t)); };
        Rng R(2024);
        eggRest = axisAngle(V(0, 1, 0), -17 * DEG);
        eggRest = simd_mul(eggRest, axisAngle(V(0, 0, 1), restAngle()));
        eggRest = simd_mul(eggRest, axisAngle(V(1, 0, 0), 25 * DEG));
        {  // body 0: the egg. The blow lands a hair in front of its crown, so it has to roll away from the camera.
            Body e;
            e.tag = 1;
            float m = .058f;
            Mass k;
            k.m = m;
            f3 g = V(egg.L, egg.B, egg.B) * .5f;
            k.I = simd_diagonal_matrix(V(g.y * g.y + g.z * g.z, g.x * g.x + g.z * g.z, g.x * g.x + g.y * g.y) * (m / 5));
            e.mass(k);
            e.rad = egg.B * .5f;
            e.q = eggRest;
            f3 sp = support(simd_act(simd_inverse(eggRest), V(0, -1, 0)));
            f3 r = simd_act(eggRest, sp);
            e.x = V(-r.x, -r.y, -r.z);
            m4 c = gab::pose(e.q, e.x);
            e.carry = [c, this](float t) {
                m4 k = c;
                k.columns[3].y -= blow.dent * (1 - std::exp(-std::max(0.f, t) / 3e-4f));
                return k;
            };
            e.release = .0022f;
            float v = blow.roll;
            e.onRelease = [v](Body &b, float) {
                b.v = V(.10f * v, 0, -v);
                b.w = V(-v / b.rad, 0, -.10f * v / b.rad);
            };
            W.b.push_back(e);
            W.round = 0;
            W.roll = .030f;
            W.roundSd = [this](f3 p) { return egg.sd(p); };
            W.roundGrad = [this](f3 p) { return egg.grad(p); };
            W.roundSupport = [this](f3 d) { return support(d); };
            float a = blow.radius, D = blow.dent;
            W.pit = [a, D](float q) { return q < a ? -D * sq_(1 - sq_(q / a)) : 0.f; };  // it has to climb out of its own dent
        }
        for (size_t i = 0; i < parts.size(); i++) {
            Part &p = parts[i];
            if (p.kind == Part::COLLAR) {
                partBody.push_back(-1);
                continue;
            }
            Body b;
            b.mass(p.mass);
            b.points(p.pts, uint32_t(i + 1));
            b.field = &p.field;
            b.tag = 2;
            f3 c = p.mass.c;
            b.carry = [hp, c](float t) { return hp(t) * move(c); };
            b.release = 1e-5f + std::max(0.f, p.dist - .015f) / 17.f +
                        (p.dist > .015f ? R.f(0, .0008f)
                                        : 0);  // what is touching the egg is free at once, the rest when the crack front gets there
            uint32_t sd = R.u();
            float dist = p.dist;
            int kind = p.kind;
            if (kind == Part::CLAW) {
                claw = int(W.b.size());
                b.release = tClaw = CLOCK.sim(125.2f);
                b.e = .30f;
                b.onRelease = [](Body &k, float) {
                    k.w += V(1.2f, .8f, 3.6f);
                    k.v += V(-.42f, .05f, .05f);
                };
            } else
                b.onRelease = [hp, c, sd, dist, kind](Body &k, float t) {
                    Rng r(sd);
                    m4 h = hp(t);
                    f3 ax = pt(h, V(c.x > .012f ? c.x * .55f : 0, c.y, 0)), out = k.x - ax;
                    out.y *= .2f;
                    out = unit(out + r.dir() * .002f);
                    float near = std::exp(-dist / .050f), sz = std::cbrt(1 / (k.im * 2450));
                    k.v = k.v * .30f + out * (.34f + 1.15f * near) * r.f(.6f, 1.4f) + V(0, .10f + .62f * r.f() * (.35f + near), 0) +
                          r.dir() * .10f;
                    k.w = r.dir() * r.f(7, 22) * std::min(2.4f, .008f / sz);
                    if (kind == Part::RING) {
                        k.v = V(.52f, .42f, .16f);
                        k.w = V(-7, 4, -13);
                    }
                };
            partBody.push_back(int(W.b.size()));
            W.b.push_back(std::move(b));
        }
        for (int i = 0; i < 300; i++) {  // flakes come off the crack lines, most of them near the face
            int m = int(R.f() * chips.size()) % int(chips.size());
            float dist = 2 + 118 * std::pow(R.f(), 2.1f), sc = mix(.55f, 2.3f, std::pow(R.f(), 2.4f)) * MM;
            f3 p;
            for (int k = 0; k < 400; k++) {
                p = V(R.f(-20, 48), -64 + dist + R.f(-3, 3), R.f(-17, 17)) * MM;
                if (std::fabs(headSdf(p)) < 1.2f * MM) break;
            }
            if (p.x > .013f && std::fabs(p.y) < .019f) p.x = -.012f;
            Body b;
            Mass k = chips[m].mass;
            k.m *= 2450;
            k.I = simd_mul(2450.f, k.I);
            b.mass(k, sc);
            b.points(chips[m].pts, 500 + i, sc);
            b.tag = 3;
            b.drag = .55f * MM / sc;
            b.e = .30f;
            m4 tilt = rot(R.dir(), R.f(0, 6));
            b.carry = [hp, p, tilt](float t) { return hp(t) * move(p) * tilt; };
            b.release = 1e-5f + std::max(0.f, dist - 10) * MM / 17.f;
            uint32_t sd = R.u();
            b.onRelease = [hp, p, sd, dist](Body &q, float t) {
                Rng r(sd);
                m4 h = hp(t);
                f3 out = unit(q.x - pt(h, V(0, p.y, 0)) + r.dir() * .003f);
                q.v = q.v * .15f + out * mix(3.3f, 1.0f, dist / 120) * r.f(.4f, 1.25f) + V(0, r.f(.1f, 1.3f), 0) + r.dir() * .35f;
                q.w = r.dir() * r.f(20, 130);
            };
            small.push_back({m, int(W.b.size()), sc});
            W.b.push_back(std::move(b));
        }
        for (int i = 0; i < 16; i++) {
            int m = i % int(crumbs.size());
            float sc = R.f(.35f, .95f) * MM, a = R.f(0, TAU);
            f3 p = V(std::cos(a), 0, std::sin(a)) * (blow.radius * R.f(1.0f, 1.3f)) + V(0, .6f * MM, 0);
            Body b;
            Mass k = crumbs[m].mass;
            k.m *= 640;
            k.I = simd_mul(640.f, k.I);
            b.mass(k, sc);
            b.points(crumbs[m].pts, 900 + i, sc);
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
            small.push_back({-m - 1, int(W.b.size()), sc});
            W.b.push_back(std::move(b));
        }
        Rail hd;
        hd.pose = hp;
        hd.sd = [](f3 p) {
            float col = sdBox2(p.x / MM - 20, std::hypot(p.y / 17.2f, p.z / 15.0f) * 15 - 7.5f, 6.5f, 7.5f) * MM;
            return std::min(handleSdf(p), col);
        };
        W.rails.push_back(hd);
        for (int i = 0; i < 2600; i++) {
            Grain g;
            bool jet = i < 1500;
            float a = R.f(0, TAU), d = jet ? 0 : 118 * std::pow(R.f(), 1.4f);
            g.birth = .0002f + d * MM / 17.f;
            m4 h = hp(g.birth);
            f3 o = V(std::cos(a) * R.f(9, 15), -63 + d, std::sin(a) * R.f(9, 14)) * MM;
            g.x = pt(h, o);
            g.v = unit(V(o.x, 0, o.z) + R.dir() * .004f) * (jet ? R.f(.5f, 4.6f) : R.f(.2f, 1.7f)) +
                  V(0, jet ? R.f(-.2f, 1.5f) : R.f(-.3f, .8f), 0);
            g.size = mix(.035f, .19f, std::pow(R.f(), 3.f)) * MM;
            g.tau = mix(.018f, .10f, sat(g.size / (.19f * MM)));
            g.land = 9;
            for (float t = .002f; t < 4; t += .004f)
                if (grainAt(g, t).y < g.size * .5f) {
                    g.land = t;
                    break;
                }
            grains.push_back(g);
        }
        W.run(CLOCK.sim(float(frames) + 1));
    }
    static f3 grainAt(const Grain &g, float t) {
        t = std::min(t, g.land);
        f3 vt = V(0, -9.81f * g.tau, 0);
        return g.x + (g.v - vt) * (g.tau * (1 - std::exp(-t / g.tau))) + vt * t;
    }
    void light(Scene &s) {
        auto rect = [&](f3 c, f3 to, float w, float h, f3 e, bool seen, f4 pn, float win) {
            f3 n = unit(to - c), u = unit(cross(V(0, 1, 0), n)), v = cross(n, u);
            GLight l = {};
            l.o = simd_make_float4(c, LIGHT_RECT);
            l.u = simd_make_float4(u * w * .5f, win);
            l.v = simd_make_float4(v * h * .5f, 0);
            l.n = simd_make_float4(n, w * h);
            l.e = simd_make_float4(e, seen);
            l.p = pn;
            s.light.push_back(l);
        };
        // key: a tall window on the left, a little behind the table. Everything else answers to it.
        rect(V(-1.30f, .62f, -.52f), V(0, .05f, -.02f), 1.05f, 1.15f, V(.80f, .93f, 1.12f) * 11.f, true,
            simd_make_float4(3, 4, .035f, .30f), 1);
        {  // low sun through a second window further back: a warm blade across the oak, the cabinets and the haze
            GLight l = {};
            f3 d = unit(V(-.80f, .335f, -.46f));
            l.o = simd_make_float4(d, LIGHT_SUN);
            f3 c = V(-1.02f, .455f, -.585f), n = unit(V(-d.x, 0, -d.z)), u = unit(cross(V(0, 1, 0), n));
            l.u = simd_make_float4(u * .115f, 1);
            l.v = simd_make_float4(V(0, .15f, 0), 0);
            l.n = simd_make_float4(.0085f, c.x, c.y, c.z);
            l.e = simd_make_float4(V(1.f, .70f, .40f) * 52000.f, 0);
            l.p = simd_make_float4(2, 2, .030f, 0);
            s.light.push_back(l);
        }
        rect(V(1.25f, .70f, -1.15f), V(.05f, .10f, 0), .30f, .85f, V(1.f, .66f, .38f) * 7.5f, true, simd_make_float4(0, 0, 0, .8f),
            0);  // warm edge from the back right
        rect(V(.35f, 1.15f, 1.05f), V(0, .05f, 0), 1.0f, .55f, V(.95f, .97f, 1.f) * .55f, true, simd_make_float4(0, 0, 0, .9f),
            0);  // the room itself, barely there
        rect(V(-1.95f, .62f, -1.75f), V(.15f, .18f, -2.75f), .95f, .85f, V(.78f, .92f, 1.12f) * 15.f, true,
            simd_make_float4(2, 3, .04f, .35f), 1);  // a window for the kitchen: the upright glints on glass and steel
        for (int k = 0; k < 2; k++) {
            GLight l = {};
            l.o = simd_make_float4(k ? CANDLE : LAMP, LIGHT_SPHERE);
            l.n = simd_make_float4(k ? .0095f : .019f, 0, 0, 0);
            l.e = simd_make_float4(V(1.f, .52f, .185f) * (k ? 900.f : 1150.f), 0);
            s.light.push_back(l);
        }
        s.env[0] = simd_make_float4(.055f, .058f, .062f, 0);
        s.env[1] = simd_make_float4(.040f, .038f, .036f, 0);
        s.env[2] = simd_make_float4(.012f, .010f, .008f, 0);
        s.fog = simd_make_float4(.022f, .60f, 0, 3.4f);
        s.fogTint = simd_make_float4(1, 1, 1, 1);
    }
    void pose(Scene &s, float t) override {
        float f = t * FPS, st = CLOCK.sim(f);
        s.simTime = st;
        s.inst.clear();
        m4 tb = move(V(0, 0, -TABLE_Z));
        bool hit = st >= 0;
        s.put(hit ? iTab[1] : iTab[0], tb);
        s.put(iRest, tb);
        s.put(iKit);
        s.put(iGlass, ident(), GLASS);
        m4 E = W.poseAt(0, st);
        s.put(iEgg, E, SKIN);
        if (hit) s.inst.back().param = simd_make_float4(1, 0, 0, 0);
        m4 H = hammerPose(f);
        s.put(iHandle, H);
        float reach = st < 0 ? 0 : st * 17.f / MM + (st > .012f ? 1e3f : 0), open = step01(.0035f, .0075f, st);
        for (size_t i = 0; i < parts.size(); i++) {
            int b = partBody[i];
            m4 x = b < 0 || st <= W.b[b].release ? H * move(parts[i].mass.c) : W.poseAt(b, st);
            s.put(partMesh[i], x);
            s.inst.back().param = simd_make_float4(reach, b == claw && st < tClaw ? .55f : open, 0, 0);
        }
        if (hit) {
            for (auto &k : small)
                if (st > W.b[k.body].release) s.put(k.mesh, W.poseAt(k.body, st) * scale(k.scale));
            for (size_t i = 0; i < grains.size(); i++) {
                auto &g = grains[i];
                if (st < g.birth) continue;
                s.put(iGrain,
                    move(grainAt(g, st - g.birth)) * rot(V(hash1(int(i)) - .5f, .3f, hash1(int(i) + 9) - .5f), i * 1.7f) * scale(g.size),
                    DUST);
            }
            s.put(iSpl, splinterPose(st));
        }
    }
    // The splinter wants to stand up; the egg lies on it. It rises exactly as fast as the egg gets out of its way.
    m4 splinterPose(float st) {
        f3 o = V(-.0030f, -.00005f, blow.radius * .93f);
        auto at = [&](float a) { return move(o) * rot(V(0, 1, 0), -.10f) * rot(V(0, 0, 1), a); };
        float want = 0, step = .012f;
        auto clear = [&](float tm, float a) {
            m4 E = simd_inverse(W.poseAt(0, tm)), X = at(a);
            for (int k = 2; k <= 10; k++)
                if (egg.sd(pt(E, pt(X, splinterPoint(k / 10.f)))) < .15e-3f) return false;
            return true;
        };
        const float lo = -.21f;
        for (float a = lo; a <= .001f; a += step)
            if (clear(st, a)) want = a;
            else {
                want = std::max(lo, a - step);
                break;
            }
        return at(want);
    }
    Camera camera(float t) override {
        float f = t * FPS;
        Camera c;
        static const Track D = {{0, 1.000f}, {26, .965f}, {40, .960f}, {48, .905f}, {90, .79f}, {128, .70f}, {168, .665f}},
                           az = {{0, -7.5f}, {42, -5.5f}, {92, -1.5f}, {168, 2.6f}},
                           el = {{0, 2.4f}, {42, 2.7f}, {90, 4.2f}, {112, 7.6f}, {140, 11.5f}, {168, 12.6f}},
                           tx_ = {{0, .023f}, {42, .021f}, {90, .012f}, {168, .008f}},
                           ty = {{0, .096f}, {26, .097f}, {37, .109f}, {41, .101f}, {47, .089f}, {90, .062f}, {128, .036f}, {168, .030f}},
                           tz = {{0, 0}, {90, 0}, {168, -.006f}};
        f3 at = V(tx_(f), ty(f), tz(f));
        float d = D(f), a = az(f) * DEG, e = el(f) * DEG;
        c.eye = at + V(std::sin(a) * std::cos(e), std::sin(e), std::cos(a) * std::cos(e)) * d;
        c.at = at;
        float br = .35f * MM;
        c.eye += V(noise(V(f * .045f, 1, 2)), noise(V(f * .05f, 7, 3)), 0) * br * 2;
        c.at += V(noise(V(f * .05f, 5, 9)), noise(V(f * .043f, 2, 8)), 0) * br;
        if (f > HIT) {
            float s = (f - HIT) / FPS, k = 1.25f * MM * std::exp(-s * 5.5f);
            c.at += V(std::sin(s * 71) * .6f, std::sin(s * 83 + .4f), 0) * k;
        }  // the table takes the blow, and so does the tripod
        f3 foc = mix(V(0, .024f, .017f), V(0, .012f, .004f), smoother(100, 128, f));
        f3 fw = unit(c.at - c.eye);
        c.focus = dot(foc - c.eye, fw);
        c.focal = 85;
        c.fstop = mix(5.0f, 5.6f, step01(100, 130, f));
        c.cat = .30f;
        c.rim = .25f;
        c.poly = .25f;
        return c;
    }
    GPost look(float t) override {
        GPost p = {};
        float f = t * FPS;
        p.expo = simd_make_float4(1.35f, 1.0f, 1.0f, 1.0f);
        p.bloom = simd_make_float4(.055f, .16f, 1.6f, 0);
        p.look = simd_make_float4(1.32f, 1.10f, .0025f, .06f);
        p.shadowTint = simd_make_float4(.93f, 1.0f, 1.07f, 1);
        p.highTint = simd_make_float4(1.03f, 1.0f, .955f, 1);
        p.film = simd_make_float4(.030f, .55f, .0022f, 0);
        p.fade.x = 1 - step01(-3, 1.5f, f);
        return p;
    }
    int check() override;
};
int StubbornEgg::check() {
    int bad = 0;
    auto say = [&](bool ok, const char *n, const std::string &v) {
        printf("%s %s: %s\n", ok ? "pass" : "FAIL", n, v.c_str());
        bad += !ok;
    };
    char b[256];
    float end = CLOCK.sim(frames - 1);
    float low = 0;
    int moving = 0;
    for (size_t i = 1; i < W.b.size(); i++) {
        Body &k = W.b[i];
        if (k.tag != 2) continue;
        if (std::hypot(k.x.x, k.x.z) > .6f) continue;
        float y = 1;
        for (auto &p : k.pts) y = std::min(y, k.x.y + k.rotv(p).y);
        if (y < low && getenv("GAB_WHERE")) printf("  low %zu %.2f mm\n", i, y * 1e3f);
        low = std::min(low, y);
        if (!k.asleep && len(k.v) > .02f) moving++;
    }
    snprintf(b, 256, "deepest shard point %.3f mm below the table", low * 1e3f);
    say(low > -.12e-3f, "resting contact", b);
    snprintf(b, 256, "%d shards still moving at the end", moving);
    say(moving == 0, "everything settles", b);
    m4 a = W.poseAt(0, .0f), z = W.poseAt(0, end);
    f3 d = z.columns[3].xyz - a.columns[3].xyz;
    snprintf(b, 256, "egg travelled %.1f mm, ends at x %.1f z %.1f", len(d) * 1e3f, z.columns[3].x * 1e3f, z.columns[3].z * 1e3f);
    say(len(d) > .012f && len(d) < .06f, "egg rolls a bit", b);
    snprintf(b, 256, "%.2f mm deep, %.1f mm wide", blow.dent * 1e3f, blow.radius * 2e3f);
    say(blow.dent > .3e-3f && blow.dent < 1e-3f, "slight dent", b);
    int hits = 0;
    for (auto &k : W.log) hits += k.hit && k.other == -1;
    snprintf(b, 256, "%d touches on the oak in the log", hits);
    say(hits > 100, "contact log", b);
    float v0 = CLOCK.frame(CLOCK.sim(77.25f));
    snprintf(b, 256, "frame 77.25 → %.3f", v0);
    say(std::fabs(v0 - 77.25f) < .02f, "clock inverts", b);
    if (const char *tk = getenv("GAB_TRACK")) {
        int i = atoi(tk);
        printf("body %d released at %.2f ms\n", i, W.b[i].release * 1e3f);
        for (float t : {0.f, .0005f, .001f, .002f, .003f, .005f, .008f, .012f, .02f, .03f, .05f, .08f, .12f, .2f, .3f, .5f, 1.f}) {
            m4 m = W.poseAt(i, t), e = simd_inverse(W.poseAt(0, t));
            float dm = 1;
            for (auto &p : W.b[i].pts) dm = std::min(dm, egg.sd(pt(e, pt(m, p))));
            printf("  %5.1f ms  x %6.1f y %6.1f z %6.1f  egg %6.2f mm\n", t * 1e3f, m.columns[3].x * 1e3f, m.columns[3].y * 1e3f,
                m.columns[3].z * 1e3f, dm * 1e3f);
        }
    }
    int in = 0, n = 0;
    for (size_t i = 1; i < W.b.size(); i++) {
        Body &k = W.b[i];
        if (k.tag != 2) continue;
        n++;
        bool v = std::fabs(k.x.x) < .17f && k.x.z > -.22f && k.x.z < .10f;
        in += v;
        if (getenv("GAB_WHERE"))
            printf("  %s%zu %.1fg x %.0f z %.0f mm\n", int(i) == claw ? "claw " : "", i, 1000 / k.im, k.x.x * 1e3f, k.x.z * 1e3f);
    }
    snprintf(b, 256, "%d of %d shards rest inside the final frame", in, n);
    say(in > n / 2, "debris stays in the picture", b);
    printf("%d failed\n", bad);
    return bad;
}
namespace gab {
Film *makeFilm() { return new StubbornEgg(); }
}  // namespace gab
