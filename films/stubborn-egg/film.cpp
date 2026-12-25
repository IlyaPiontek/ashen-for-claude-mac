// The Stubborn Egg · camera, light, and what is where at any moment.
#include "card.h"
#include "damage.h"
#include "take.h"
#include <mutex>

constexpr uint32_t TAKE = 49;  // chosen by `./gabriel cast`

// ---- camera: one unbroken move, from the whole kitchen down to a dent nine millimetres wide -------
static const Track LOGD = {{0, 0}, {26, -.036f}, {40, -.041f}, {48, -.085f}, {90, -.095f}, {121, -.080f}, {139, -.240f}, {194, -1.560f},
                       {216, -1.640f}},
                   AZ = {{0, 1.5f}, {42, .2f}, {92, -2.5f}, {138, -6.f}, {194, -19.f}, {216, -21.5f}},
                   EL = {{0, 4.2f}, {42, 4.4f}, {90, 5.6f}, {116, 7.0f}, {139, 10.6f}, {194, 27.0f}, {216, 28.5f}},
                   TX = {{0, .023f}, {42, .021f}, {90, .011f}, {138, .003f}, {194, .0005f}, {216, -.0010f}},
                   TY = {{0, .094f}, {26, .095f}, {37, .108f}, {41, .100f}, {47, .092f}, {90, .090f}, {112, .097f}, {122, .098f},
                       {139, .054f}, {194, .0040f}, {216, .0030f}},
                   TZ = {{0, 0}, {90, 0}, {138, -.003f}, {194, .0040f}, {216, .0052f}};
constexpr float SINK = .055f;  // the kitchen stands a little lower than the table, so that copper and glass stay in frame
static f3 target(float f) { return V(TX(f), TY(f), TZ(f)); }
static f3 eyeAt(float f) {
    float a = AZ(f) * DEG, e = EL(f) * DEG;
    return target(f) + V(std::sin(a) * std::cos(e), std::sin(e), std::cos(a) * std::cos(e)) * std::exp(LOGD(f));
}
f3 closeEye() { return eyeAt(FRAMES - 6); }

class StubbornEgg : public Film {
    Mats M;
    Stage S;
    std::shared_ptr<Take> K;
    int iTab[2], iRest, iKit, iGlass, iEgg, iHandle, iSpl, iGrain;
    std::vector<int> partMesh, chipMesh_, crumbMesh;
    Facts facts;
    float hole = 0;  // the largest part of any shard's surface that is missing

public:
    StubbornEgg() {
        name = "stubborn-egg";
        title = "The Stubborn Egg";
        frames = FRAMES;
        fps = FPS;
        benchFrames = "58,128,196";
    }
    void build(Scene &s) override {
        makeMaterials(s, M);
        bakeMaps(s, M, S.egg);
        double t0 = now();
        S.parts = breakHead(M, 92, 5);
        for (int i = 0; i < 14; i++) S.chips.push_back(chip(100 + i, M, false));
        for (int i = 0; i < 5; i++) S.crumbs.push_back(chip(300 + i, M, true));
        float head = 0;
        for (auto &p : S.parts) head += p.mass.m;
        S.blow.solve(head, swingSpeed(), S.egg.B);
        S.lay();
        double t1 = now();
        K = play(S, getenv("GAB_TAKE") ? uint32_t(atoi(getenv("GAB_TAKE"))) : TAKE);
        double t2 = now();
        Wounds w(-.27f, -.27f + TABLE_Z, .60f, .45f, .15e-3f), near(-.046f, -.034f + TABLE_Z, .102f, .080f, .04e-3f);
        for (Wounds *q : {&w, &near}) {
            q->carve(K->W.log, K->W.b, TABLE_Z, 1.35f);
            strikeMarks(*q, S.blow);
        }
        if (getenv("GAB_MAP")) {  // the damage map as a picture: grooves red, bare wood green, powder blue
            FILE *o = fopen(getenv("GAB_MAP"), "wb");
            fprintf(o, "P6\n%d %d\n255\n", w.w, w.h);
            for (auto &q : w.px) {
                uint8_t c[3] = {uint8_t(sat(-q.x * 6) * 255), uint8_t(sat(q.z) * 255), uint8_t(sat(q.w) * 255)};
                fwrite(c, 1, 3, o);
            }
            fclose(o);
            int h[8] = {};
            float L[8] = {};
            for (auto &k : K->W.log)
                if (k.other == -1 && k.body > 0) {
                    int b = std::clamp(int(std::log10(std::max(1e-9f, k.force)) + 4), 0, 7);
                    h[b]++;
                    L[b] += len(k.b - k.a) * 1000;
                }
            for (int i = 0; i < 8; i++) fprintf(stderr, "  force 1e%d..1e%d N: %d lines, %.0f mm of path\n", i - 4, i - 3, h[i], L[i]);
        }
        s.damage[0] = w.pack();
        s.damage[1] = near.pack();
        double t3 = now();
        const Blow &b = S.blow;
        fprintf(stderr, "blow: %.2f m/s, %.2f J, %.1f kN at the peak → dent %.2f mm deep, %.1f mm wide · egg leaves at %.2f m/s\n", b.speed,
            b.energy, b.force * 1e-3f, b.dent * 1e3f, b.radius * 2e3f, b.roll);
        fprintf(stderr,
            "%zu shards, %zu flakes · %zu log lines → %d nicks, %d ploughed scratches up to %.0f mm, %d slide marks, deepest %.2f mm\n",
            S.parts.size(), K->small.size(), K->W.log.size(), w.nicks, w.ploughs, w.longest * 1e3f, w.strokes, w.deepest);
        facts = {K->W.log.size(), w.nicks, w.ploughs, int(S.parts.size() + K->small.size()), b.dent, 1 / K->W.h};
        fprintf(stderr, "fracture %.1fs, physics %.1fs, carving %.1fs\n", t1 - t0, t2 - t1, t3 - t2);
        buildTable(s, M, {b.dent, b.radius}, iTab[0], iTab[1], iRest);
        buildKitchen(s, M, iKit, iGlass);
        iEgg = s.add(eggMesh(S.egg, M.egg));
        iHandle = s.add(handleMesh(M));
        iSpl = s.add(splinterMesh(M.fresh));
        iGrain = s.add(grainMesh());
        for (auto *v : {&S.parts, &S.chips, &S.crumbs})
            for (auto &p : *v) hole = std::max(hole, p.mesh.hole());
        for (auto &p : S.parts) partMesh.push_back(s.add(std::move(p.mesh)));
        for (auto &p : S.chips) chipMesh_.push_back(s.add(std::move(p.mesh)));
        for (auto &p : S.crumbs) crumbMesh.push_back(s.add(std::move(p.mesh)));
        light(s);
    }
    Mesh grainMesh() {
        Mesh g;
        g.name = "grain";
        g.mat = M.raw;
        const f3 o[6] = {V(1, 0, 0), V(-1, 0, 0), V(0, 1, 0), V(0, -1, 0), V(0, 0, 1), V(0, 0, -1)};
        for (auto p : o) g.v(p, p);
        const int t[8][3] = {{0, 2, 4}, {2, 1, 4}, {1, 3, 4}, {3, 0, 4}, {2, 0, 5}, {1, 2, 5}, {3, 1, 5}, {0, 3, 5}};
        for (auto &q : t) g.t(q[0], q[1], q[2]);
        return g;
    }

    // ---- light ------------------------------------------------------------------------------------
    void light(Scene &s) {
        auto rect = [&](f3 c, f3 to, float w, float h, f3 e, f4 pn, float win) {
            f3 n = unit(to - c), u = unit(cross(V(0, 1, 0), n)), v = cross(n, u);
            GLight l = {};
            l.o = simd_make_float4(c, LIGHT_RECT);
            l.u = simd_make_float4(u * w * .5f, win);
            l.v = simd_make_float4(v * h * .5f, 0);
            l.n = simd_make_float4(n, w * h);
            l.e = simd_make_float4(e, 1);
            l.p = pn;
            s.light.push_back(l);
        };
        // key: a tall window on the left, a little behind the table. Everything else answers to it.
        rect(V(-1.30f, .62f, -.52f), V(0, .05f, -.02f), 1.05f, 1.15f, V(.80f, .93f, 1.12f) * 11.f, simd_make_float4(3, 4, .035f, .30f), 1);
        {  // low sun through a second window: one warm blade across the oak. The mullion is set so that its shadow
            // passes beside the strike, never over it.
            GLight l = {};
            f3 d = sunDir(), n = unit(V(-d.x, 0, -d.z)), u = unit(cross(V(0, 1, 0), n));
            const float W = .115f, H = .16f;
            f3 c = -u * (W * .52f) + d * (.350f / d.y);  // dent sits in the middle of the right-hand pane
            c.y = .350f + H * .80f;
            l.o = simd_make_float4(d, LIGHT_SUN);
            l.u = simd_make_float4(u * W, 1);
            l.v = simd_make_float4(V(0, H, 0), 0);
            l.n = simd_make_float4(.0080f, c.x, c.y, c.z);
            l.e = simd_make_float4(V(1.f, .75f, .48f) * 56000.f, 0);
            l.p = simd_make_float4(2, 1, .032f, 0);
            s.light.push_back(l);
        }
        // warm edge from the back right
        rect(V(1.25f, .70f, -1.15f), V(.05f, .10f, 0), .30f, .85f, V(1.f, .66f, .38f) * 6.0f, simd_make_float4(0, 0, 0, .8f), 0);
        // a pale wall that hands some of the window back: it draws the steel, which faces away from all the windows
        rect(V(-1.00f, .52f, .92f), V(0, .08f, 0), .80f, .95f, V(.86f, .95f, 1.08f) * 1.75f, simd_make_float4(0, 0, 0, .9f), 0);
        // a window for the kitchen: the upright glints on glass and steel
        rect(V(-1.95f, .62f - SINK, -1.75f), V(.15f, .18f - SINK, -2.75f), .95f, .85f, V(.80f, .93f, 1.10f) * 10.5f,
            simd_make_float4(2, 3, .04f, .35f), 1);
        for (int k = 0; k < 2; k++) {
            GLight l = {};
            l.o = simd_make_float4((k ? CANDLE : LAMP) - V(0, SINK, 0), LIGHT_SPHERE);
            l.n = simd_make_float4(k ? .0095f : .019f, 0, 0, 0);
            l.e = simd_make_float4(V(1.f, .52f, .185f) * (k ? 420.f : 230.f), 0);
            s.light.push_back(l);
        }
        s.env[0] = simd_make_float4(.040f, .043f, .047f, 0);
        s.env[1] = simd_make_float4(.028f, .027f, .026f, 0);
        s.env[2] = simd_make_float4(.010f, .008f, .007f, 0);
        s.fog = simd_make_float4(.016f, .60f, 0, 3.4f);
        s.fogTint = simd_make_float4(1, 1, 1, 1);
        // the kitchen stands still; around the strike, as far as the shadows of the hammer reach, all light is traced
        s.patch = .05f;
        s.live[0] = V(-.4f, -.05f, -.4f);
        s.live[1] = V(.7f, .6f, .5f);
    }

    // ---- where everything is ------------------------------------------------------------------------
    void pose(Scene &s, float t) override {
        const World &W = K->W;
        float f = t * FPS, st = CLOCK.sim(f);
        s.simTime = st;
        s.inst.clear();
        m4 tb = move(V(0, 0, -TABLE_Z));
        bool hit = st >= 0;
        s.put(hit ? iTab[1] : iTab[0], tb);
        s.put(iRest, tb);
        s.put(iKit, move(V(0, -SINK, 0)));
        s.put(iGlass, move(V(0, -SINK, 0)), GLASS);
        s.put(iEgg, W.poseAt(0, st), SKIN);
        s.inst.back().id = 1;
        m4 H = hammerPose(f);
        s.put(iHandle, H);
        s.inst.back().id = 2;
        const uint32_t PART = 3, SPLINTER = PART + uint32_t(S.parts.size()), SMALL = SPLINTER + 1;
        float reach = st < 0 ? 0 : st * 17.f / MM + (st > .012f ? 1e3f : 0), open = step01(.0035f, .0075f, st);
        for (size_t i = 0; i < S.parts.size(); i++) {
            int b = K->partBody[i];
            f3 c = S.parts[i].mass.c;
            s.put(partMesh[i], b < 0 || st <= W.b[b].release ? H * move(c) : W.poseAt(b, st));
            s.inst.back().id = PART + uint32_t(i);
            s.inst.back().org = simd_make_float4(c, 1);  // the forging marks run on across every crack
            s.inst.back().param = simd_make_float4(reach, b == K->claw && st < W.b[b].release ? .55f : open, 0, 0);
        }
        if (!hit) return;
        for (auto &k : K->small)
            if (st > W.b[k.body].release) {
                s.put(k.mesh >= 0 ? chipMesh_[k.mesh] : crumbMesh[-k.mesh - 1], W.poseAt(k.body, st) * scale(k.scale));
                s.inst.back().id = SMALL + uint32_t(&k - K->small.data());
                s.inst.back().org = simd_make_float4(hash1(k.body) * .3f, hash1(k.body + 31) * .3f, 0, k.scale);
            }
        for (size_t i = 0; i < K->grains.size(); i++) {
            auto &g = K->grains[i];
            if (st < g.birth) continue;
            f3 ax = V(hash1(int(i)) - .5f, .3f, hash1(int(i) + 9) - .5f);
            s.put(iGrain, move(g.at(st - g.birth)) * rot(ax, i * 1.7f) * scale(g.size), DUST);
            s.inst.back().org.w = g.size;
        }
        s.put(iSpl, splinterPose(st));
        s.inst.back().id = SPLINTER;
    }
    // The splinter wants to stand up; the egg lies on it. It rises exactly as fast as the egg gets out of its way.
    m4 splinterPose(float st) {
        f3 o = V(-.0030f, -.00005f, S.blow.radius * .93f);
        auto at = [&](float a) { return move(o) * rot(V(0, 1, 0), -.10f) * rot(V(0, 0, 1), a); };
        m4 E = simd_inverse(K->W.poseAt(0, st));
        auto clear = [&](float a) {
            m4 X = at(a);
            for (int k = 2; k <= 10; k++)
                if (S.egg.sd(pt(E, pt(X, splinterPoint(k / 10.f)))) < .15e-3f) return false;
            return true;
        };
        const float lo = -.21f, step = .012f;
        float want = 0;
        for (float a = lo; a <= .001f; a += step) {
            if (!clear(a)) {
                want = std::max(lo, a - step);
                break;
            }
            want = a;
        }
        return at(want);
    }
    Camera camera(float t) override {
        float f = t * FPS;
        Camera c;
        c.at = target(f);
        c.eye = eyeAt(f);
        float br = .35f * MM * len(c.eye - c.at);  // a breath of handheld life, smaller when closer
        c.eye += V(noise(V(f * .045f, 1, 2)), noise(V(f * .05f, 7, 3)), 0) * br * 2;
        c.at += V(noise(V(f * .05f, 5, 9)), noise(V(f * .043f, 2, 8)), 0) * br;
        if (f > HIT) {  // the table takes the blow, and so does the tripod
            float s = (f - HIT) / FPS, k = 1.25f * MM * std::exp(-s * 5.5f);
            c.at += V(std::sin(s * 71) * .6f, std::sin(s * 83 + .4f), 0) * k;
        }
        f3 egg = K->W.poseAt(0, CLOCK.sim(f)).columns[3].xyz;
        f3 foc = mix(V(0, .024f, .017f), egg + V(-.004f, .002f, .016f), smoother(96, 122, f));  // hammer and egg, then the egg,
        foc = mix(foc, V(-.002f, 0, .004f), smoother(146, 186, f));                             // then what it leaves behind
        c.focus = dot(foc - c.eye, unit(c.at - c.eye));
        c.focal = 85;
        c.fstop = mix(9.f, 14.f, step01(140, 194, f));
        c.tilt = .80f * smoother(140, 186, f);  // a tilt lens lays the focus along the table: dent, splinter and scratch together
        c.cat = .30f;
        c.rim = .25f;
        c.poly = .25f;
        return c;
    }
    GPost look(float t) override {
        GPost p = {};
        float f = t * FPS;
        p.expo = simd_make_float4(mix(1.48f, 1.22f, step01(144, 194, f)), 1.0f, 1.0f, 1.0f);
        p.bloom = simd_make_float4(.045f, .15f, 1.7f, .70f);
        p.look = simd_make_float4(1.40f, 1.10f, .0015f, .06f);
        p.shadowTint = simd_make_float4(.92f, 1.0f, 1.08f, 1);
        p.highTint = simd_make_float4(1.03f, 1.0f, .955f, 1);
        p.film = simd_make_float4(.017f, .62f, .0020f, 0);
        return p;
    }

    // ---- casting and checking -------------------------------------------------------------------------
    int cast(int n) override {
        std::vector<Verdict> v(n);
        double t0 = now();
        parallel(n, [&](size_t i) {
            auto k = play(S, uint32_t(i + 1));
            v[i] = judge(S, *k);
        });
        std::vector<int> o(n);
        for (int i = 0; i < n; i++) o[i] = i;
        std::sort(o.begin(), o.end(), [&](int a, int b) { return v[a].score > v[b].score; });
        printf("%d takes in %.0fs\n take score  lit seen travel inside L/R mark far litter   ring x,z     claw x,z     egg x,z    mark x,z "
               " maker (mm)\n",
            n, now() - t0);
        for (int i = 0; i < std::min(n, 14); i++) {
            const Verdict &q = v[o[i]];
            printf("%5d %5.1f %4.0f%% %4.0f%% %5.1f %5.0f%% %2d/%-2d %4.1f %4.0f %4d   %5.0f,%-5.0f  %5.0f,%-5.0f  %5.0f,%-5.0f "
                   "%5.0f,%-5.0f %4.0f\n",
                o[i] + 1, q.score, q.lit * 100, q.seen * 100, q.travel * 1e3f, q.inside * 100, q.left, q.right, q.scratch, q.far, q.litter,
                q.ring.x * 1e3f, q.ring.z * 1e3f, q.claw.x * 1e3f, q.claw.z * 1e3f, q.egg.x * 1e3f, q.egg.z * 1e3f, q.mark.x * 1e3f,
                q.mark.z * 1e3f, q.maker * 1e3f);
        }
        return 0;
    }
    int check() override;
    std::vector<float> sound(int rate) override { return score(S, *K, rate); }
    bool card(const Report &r, const std::string &path) override { return drawCard(r, facts, path); }
};

int StubbornEgg::check() {
    int bad = 0;
    char b[256];
    auto say = [&](bool ok, const char *n) {
        printf("%s %s: %s\n", ok ? "pass" : "FAIL", n, b);
        bad += !ok;
    };
    const World &W = K->W;
    float low = 0, fast = 0;
    int moving = 0, hits = 0;
    for (auto &k : W.b) {
        if (k.tag != 2) continue;
        fast = std::max(fast, len(V(k.x.x, 0, k.x.z)));
        float y = 1;
        for (auto &p : k.pts) y = std::min(y, k.x.y + k.rotv(p).y);
        low = std::min(low, y);
        moving += !k.asleep && len(k.v) > .02f;
    }
    int odd = 0;
    for (auto &fr : W.film)
        for (auto &k : fr) odd += !(std::isfinite(k.x.x + k.x.y + k.x.z) && std::fabs(simd_length(k.q.vector) - 1) < .01f);
    snprintf(b, 256, "%d broken poses in %zu recorded moments", odd, W.film.size());
    say(odd == 0, "every number is finite");
    snprintf(b, 256, "%.5f%% of the surface is missing at most, in any of %zu pieces", hole * 100,
        S.parts.size() + S.chips.size() + S.crumbs.size());
    say(hole < 1e-5f, "every piece is closed");
    snprintf(b, 256, "deepest shard point %.3f mm below the table", -low * 1e3f);
    say(low > -.12e-3f, "resting contact");
    snprintf(b, 256, "%d shards still moving at the end", moving);
    say(moving == 0, "everything settles");
    snprintf(b, 256, "furthest shard lies %.0f mm from the blow", fast * 1e3f);
    say(fast < .8f, "no energy from nowhere");
    Verdict v = judge(S, *K);
    snprintf(b, 256, "%.1f mm, ends at x %.1f z %.1f", v.travel * 1e3f, v.egg.x * 1e3f, v.egg.z * 1e3f);
    say(v.travel > .015f && v.travel < .06f, "egg rolls a bit");
    snprintf(b, 256, "%.2f mm deep, %.1f mm wide", S.blow.dent * 1e3f, S.blow.radius * 2e3f);
    say(S.blow.dent > .3e-3f && S.blow.dent < 1e-3f, "slight dent");
    snprintf(b, 256, "%.0f%% in the sun, %.0f%% open to the lens", v.lit * 100, v.seen * 100);
    say(v.lit > .9f && v.seen > .9f, "dent can be seen");
    for (auto &k : W.log) hits += k.hit && k.other == -1;
    snprintf(b, 256, "%d touches on the oak in the log", hits);
    say(hits > 100, "contact log");
    float v0 = CLOCK.frame(CLOCK.sim(77.25f));
    snprintf(b, 256, "frame 77.25 → %.3f", v0);
    say(std::fabs(v0 - 77.25f) < .02f, "clock inverts");
    float near = 1;
    for (int f = 0; f < FRAMES; f++) {
        f3 e = eyeAt(float(f));
        for (size_t i = 0; i < W.b.size(); i++)
            if (W.b[i].tag <= 2 && CLOCK.sim(float(f)) > W.b[i].release)
                near = std::min(near, len(W.poseAt(int(i), CLOCK.sim(float(f))).columns[3].xyz - e) - W.b[i].rad);
    }
    snprintf(b, 256, "nearest piece passes %.0f mm from the lens", near * 1e3f);
    say(near > .025f, "camera path is free");
    snprintf(b, 256, "%.0f%% of the shards rest inside the wide frame, %d left, %d right", v.inside * 100, v.left, v.right);
    say(v.inside > .45f && std::min(v.left, v.right) >= 5, "debris frames the egg on both sides");
    if (const char *tk = getenv("GAB_TRACK")) {
        int i = atoi(tk);
        printf("  released at %.1f ms, claw is %d, ring is %d\n", W.b[i].release * 1e3f, K->claw, K->ring);
        for (float t : {0.f, .001f, .002f, .003f, .004f, .006f, .009f, .012f, .02f, .03f, .05f, .08f, .12f, .2f, .3f, .5f, .9f, 1.f, 1.1f,
                 1.2f, 1.3f, 1.5f, 2.f, 4.f}) {
            f3 x = W.poseAt(i, t).columns[3].xyz * 1e3f;
            printf("  body %d · %6.1f ms · x %6.1f y %6.1f z %6.1f\n", i, t * 1e3f, x.x, x.y, x.z);
        }
    }
    return bad;
}
namespace gab {
Film *makeFilm() { return new StubbornEgg(); }
}  // namespace gab
