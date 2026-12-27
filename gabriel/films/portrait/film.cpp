// portrait · one still of a person who does not exist: a steelworker in his fifties, warm from the furnace, cool from the door.
// Frame 0 the picture, 1 the eye, 2 cheek and beard, 3 the other side.
#include "kitchen.h"
#include "person.h"

static bool has(char c) { const char *h = getenv("GAB_HIDE"); return !(h && strchr(h, c)); }

class Portrait : public Film {
    Kit K;
    int iSkin, iBall[2], iIris[2], iCornea[2], iTears, iHair, iFuzz, iCloth, iBack;
    std::vector<int> iSpark;
    Eye E[2];
    const float yaw = -11 * DEG;
public:
    Portrait() { name = "portrait"; title = "Portrait"; frames = 4; fps = 1; benchFrames = "0,1"; }
    void lines(Lines &L) {
        for (int k = 0; k < 5; k++) {  // forehead
            const float y = 65 + 8.0f * k, e = k % 2 ? 6 : 0;
            L.stroke({{-46 + e, y - 5}, {-28, y + 1.8f}, {-10, y - 1.8f}, {8, y - 1}, {26, y + 2.2f}, {46 - e, y - 5}}, .44f - .07f * k, 1.5f, false, 11 + k);
        }
        L.stroke({{6, 45}, {8.5f, 53}, {6.5f, 62}}, .55f, 1.9f, true, 21);  // the frown
        L.stroke({{-9, 37}, {0, 39.5f}, {9, 37}}, .34f, 1.3f, false, 22);
        L.stroke({{47.5f, 36}, {54, 41}, {62, 47}}, .30f, .85f, true, 31);  // crow's feet
        L.stroke({{48, 34}, {57, 35.5f}, {67, 36}}, .36f, .85f, true, 32);
        L.stroke({{47, 31.5f}, {55, 28}, {65, 24}}, .34f, .85f, true, 33);
        L.stroke({{45, 28.5f}, {52, 23}, {58, 16}}, .24f, .85f, true, 34);
        L.stroke({{21, 29}, {28, 24}, {37, 23.5f}, {45, 27}}, .34f, 1.2f, true, 41);  // under the eye
        L.stroke({{17, 25}, {25, 17}, {34, 14}, {43, 16}}, .55f, 2.2f, true, 42);
        L.stroke({{24, 27}, {30, 26}, {37, 26.5f}}, .16f, .6f, true, 43);
        L.stroke({{19, 5}, {25, -7}, {30, -19}, {33, -32}}, 1.05f, 2.4f, true, 51);  // from the nose to the mouth
        L.stroke({{26, -36}, {30, -45}, {30, -56}}, .5f, 2.0f, true, 52);
        L.stroke({{42, 0}, {48, -12}, {50, -28}}, .30f, 2.0f, true, 53);
        L.stroke({{-48, -101}, {-20, -104}, {10, -105}, {48, -100}}, .55f, 1.8f, false, 61);  // the neck
        L.stroke({{-46, -121}, {-14, -125}, {16, -124}, {47, -119}}, .45f, 1.8f, false, 62);
    }
    // Where hair grows on this man: hairs on a square centimetre
    static float ear(f3 a) { return step01(1.15f, .95f, std::hypot((a.z + 1) / 19, (a.y - 8) / 31)) * step01(62, 68, a.x); }
    static float scalp(f3 q) {
        const f3 a = sided(q);
        static const Track line({{0, 99}, {.25f, 102}, {.52f, 109}, {.78f, 101}, {.98f, 78}, {1.08f, 52}, {1.20f, 22}, {1.40f, 6}, {1.62f, -2}, {1.9f, -26}, {2.4f, -38}, {3.2f, -42}});
        const float w = 3.0f * noise(q * .16f) + 2 * noise(q * .5f), an = std::atan2(a.x, a.z), y = line(an);
        return step01(-5, 13, q.y - y + w) * (1 - ear(a)) * (1 - .35f * step01(.8f, .2f, an) * step01(130, 100, q.y));
    }
    static float beard(f3 q) {
        const f3 a = sided(q);
        if (a.z < 8 || q.y > 40) return 0;
        const float w = 2.0f * noise(q * .2f), cheek = mix(-25.f, 14.f, step01(30, 68, a.x)), low = mix(-93.f, -58.f, step01(20, 70, a.x));
        float d = step01(4, -5, q.y - cheek + w) * step01(-6, 6, q.y - low + w) * step01(8, 15, a.z);
        const float lipTop = step01(28, 24, a.x) * step01(-7, -13, q.y);  // moustache
        d = std::max(d, lipTop * step01(-40, -30, q.y) * (.55f + .45f * step01(1.5f, 5, a.x)));
        d *= 1 - .6f * blob(a, V(17, -48, 100), V(6, 5, 40));  // thinner beside the chin
        const float u = a.x / 26;
        if (u < 1 && q.y < -25.5f - 7 * u * u && q.y > -46.5f + 11 * u * u) return 0;  // lips
        return d * (1 - ear(a)) * (.8f + .4f * noise(q * .35f));
    }
    static float brow(f3 q) {
        const f3 a = sided(q);
        if (a.x < 8 || a.x > 58 || q.y < 38 || q.y > 66 || q.z < 40) return 0;
        static const Track mid({{9, 47}, {20, 50}, {32, 53}, {42, 53}, {50, 50}, {57, 46}}), half({{8, 2.5f}, {13, 4.4f}, {28, 4.3f}, {42, 3.0f}, {52, 1.8f}, {58, .8f}});
        return step01(1.25f, .55f, std::fabs(q.y - mid(a.x)) / half(a.x) + .3f * noise(q * .5f)) * step01(7, 13, a.x + 2 * noise(q * .6f)) * step01(59, 53, a.x);
    }
    static f3 grey(Rng &G, float share) { const float r = G.f(); return r < share ? hairColour(G.f(.02f, .10f), 0) : r < share + .12f ? hairColour(G.f(.6f, 1.4f), .02f) : hairColour(G.f(2.6f, 5.5f), .05f); }

    void build(Scene &s) override {
        GMat m = mk(V(.5f), .48f, 0, 1.4f, .42f, .28f);
        m.spec.w = 1, m.sss = simd_make_float4(.00150f, .00048f, .00022f, 0);
        const uint8_t skin = s.material(tx(m, TEX_SKIN));
        GMat w = tx(mk(V(.6f), .35f, 0, 1.4f, 1.f, .04f), TEX_HAIR);
        w.spec.w = .6f, w.sss = simd_make_float4(.0007f, .0004f, .0003f, 0);
        const uint8_t white = s.material(w), iris = s.material(tx(mk(V(.2f), .5f, 0, 1.35f), TEX_HAIR));
        auto fur = [&](float thick, float bm, float bn) { GMat h = tx(mk(V(.1f), .3f), TEX_HAIR); h.tex.z = 64; h.tp = simd_make_float4(thick, bm, bn, 0); return s.material(h); };
        const uint8_t hair = fur(.00012f, .30f, .32f), fuzz = fur(.00005f, .30f, .32f);
        auto wet = [&](float ior) { GMat g = {}; g.base = simd_make_float4(V(.98f), .02f); g.spec.x = ior; g.tp.x = .01f; g.tex.z = 16 | 32; return s.material(g); };
        const uint8_t cornea = s.material(s.mat[wet(1.376f)]), tears = wet(1.336f), cloth = s.material(mk(V(.030f, .036f, .050f), .92f)), wall = s.material(mk(V(.05f, .048f, .046f), .9f));

        if (!K.load(GAB_ROOT "/given/people/head.bin")) exit(1);
        Rng R(107);
        std::vector<float> who;
        for (int j = 0; j < 60; j++) who.push_back(R.g() * 1.05f);
        const auto P = K.person(who, {{"browInnerUp_L", .10f}, {"eyeWide_L", .55f}, {"eyeWide_R", .50f}, {"eyeSquint_L", .12f}, {"eyeSquint_R", .15f}, {"mouthPress_L", .12f}, {"mouthPress_R", .18f}, {"mouthSmile_R", .06f}});
        // ---- skin
        Net n;
        std::vector<uint32_t> F = K.f;  // without the shoulders, they are under the jacket
        for (size_t q = 0; q < Kit::HEAD; q++) { const f3 h = K.base[F[4 * q]] * 1000; if (h.y < -150 || (std::fabs(h.x) > 60 && h.y < -96) || (h.z < -20 && h.y < -120)) for (int c = 0; c < 4; c++) F[4 * q + c] = F[4 * q]; }
        n.take(P, K.base, F, 0, Kit::SOCKETS);
        n.smooth(), n.smooth();
        const Net roots = n;
        Lines L;
        L.face(n), lines(L);
        const int fine = getenv("GAB_FINE") ? atoi(getenv("GAB_FINE")) : 4;
        for (int k = 2; k < fine; k++) n.smooth();
        std::vector<f3> lid;
        for (int e = 0; e < 2; e++) { auto l = lidLine(K, e == 0); for (size_t i = 0; i < l.size(); i++) lid.push_back(K.base[l[i]] * 1000), lid.push_back((K.base[l[i]] + K.base[l[(i + 1) % l.size()]]) * 500); }
        const SkinLook look;
        const auto nn = n.normals();
        std::vector<f3> at(n.p.size());
        parallel((n.p.size() + 4095) / 4096, [&](size_t b) {
            for (size_t i = b * 4096; i < std::min(n.p.size(), (b + 1) * 4096); i++) {
                const f3 q = n.home[i] * 1000, a = sided(q);
                float rim = 0;
                if (a.x > 14 && a.x < 50 && q.y > 25 && q.y < 45 && q.z > 60) { float d = 1e9f; for (f3 l : lid) d = std::min(d, simd_length_squared(l - q)); rim = step01(1.25f, .55f, std::sqrt(d)); }
                at[i] = tint(q, rim, look);
                n.p[i] += nn[i] * (relief(q, L, look) * (1 - rim) * .001f);
            }
        });
        iSkin = s.add(n.mesh(skin, [&](size_t i) { return at[i]; }));
        // ---- eyes
        for (int e = 0; e < 2; e++) {
            E[e] = eyeOf(P, e == 0);
            Mesh b, i, c;
            b.mat = white, i.mat = iris, c.mat = cornea;
            EyeLook k;
            k.seed = 3 + e;
            eyeball(b, i, c, k);
            iBall[e] = s.add(std::move(b)), iIris[e] = s.add(std::move(i)), iCornea[e] = s.add(std::move(c));
        }
        Net t;
        t.take(P, K.base, K.f, Kit::FLUID, Kit::FLUID_END), t.smooth(), t.smooth();
        iTears = s.add(t.mesh(tears));
        // ---- hair
        Mesh h, f;
        h.mat = hair, f.mat = fuzz;
        size_t count = 0;
        count += grow(h, roots, 1, [](f3 q) { return 200 * scalp(q); }, [](f3 q, f3 n, Rng &G) {
            Strand h;
            const f3 crown = V(6, 142, -48);
            h.way = unit(q - crown) + V(0, -.15f, .25f * step01(60, 100, q.y)) + .28f * noise3(q * .11f) + .22f * noise3(q * .45f) + .10f * V(G.g(), G.g(), G.g());
            const float side = step01(105, 60, q.y);
            h.length = mix(.024f, .0060f, side) * G.f(.8f, 1.15f), h.lift = mix(.70f, .5f, side), h.limp = .28f, h.curl = .16f, h.width = .000072f * G.f(.75f, 1.15f), h.colour = grey(G, mix(.14f, .45f, side));
            return h;
        });
        count += grow(h, roots, 2, [](f3 q) { return 150 * beard(q) * (1 + .6f * blob(sided(q), V(0, -62, 100), V(24, 18, 30))); }, [](f3 q, f3 n, Rng &G) {
            Strand h;
            const f3 a = sided(q);
            const float lip = step01(-31, -27, q.y) * step01(30, 26, a.x), chin = blob(a, V(0, -62, 95), V(22, 20, 40));
            h.way = mix(V(-.18f * (q.x > 0 ? 1 : -1), -1, .22f), V(q.x > 0 ? .75f : -.75f, -1, .2f), lip) + .30f * noise3(q * .18f) + .25f * noise3(q * .6f) + .16f * V(G.g(), G.g(), G.g());
            h.length = mix(.0080f, .0125f, chin) * G.f(.6f, 1.2f) * mix(1.f, .85f, lip) * (.45f + .55f * step01(.1f, .8f, beard(q))), h.lift = .5f, h.limp = .30f, h.curl = .38f, h.width = .000095f * G.f(.7f, 1.2f), h.colour = grey(G, .22f + .16f * chin + .08f * step01(50, 70, a.x));
            return h;
        });
        count += grow(h, roots, 3, [](f3 q) { return 150 * brow(q); }, [](f3 q, f3 n, Rng &G) {
            Strand h;
            const float x = std::fabs(q.x), s = q.x > 0 ? 1 : -1;
            h.way = V(s * mix(.45f, 1.f, step01(10, 26, x)), mix(1.1f, -.12f, step01(10, 40, x)) + (q.y > 53 ? -.35f : .15f), .1f) + .22f * noise3(q * .3f) + .12f * V(G.g(), G.g(), G.g());
            h.length = .0088f * G.f(.6f, 1.25f) * mix(1.f, .65f, step01(42, 56, x)), h.lift = .42f, h.limp = .25f, h.curl = .16f, h.width = .000082f * G.f(.7f, 1.1f), h.colour = grey(G, .05f);
            return h;
        });
        lashes(h, K, P, true, hairColour(5.f, 0), 5), lashes(h, K, P, false, hairColour(5.f, 0), 6);
        count += grow(f, roots, 4, [](f3 q) { return q.y < -95 || q.z < -20 ? 0.f : 26 * (1 - lipMask(q)) * (1 - sat(scalp(q) + beard(q))) * (1 - blob(sided(q), V(32, 35, 92), V(14, 8, 20))); }, [](f3 q, f3 n, Rng &G) {
            Strand h;
            h.way = V(q.x > 0 ? .5f : -.5f, -1, 0) + .3f * noise3(q * .1f) + .2f * V(G.g(), G.g(), G.g());
            h.length = .0016f * G.f(.5f, 1.5f), h.lift = .45f, h.limp = .2f, h.curl = .2f, h.width = .000018f, h.colour = V(.80f, .68f, .52f);
            return h;
        }, 4);
        fprintf(stderr, "skin %zu triangles, %zu hairs, %zu + %zu triangles\n", n.f.size() / 2, count, h.tris(), f.tris());
        iHair = s.add(std::move(h)), iFuzz = s.add(std::move(f));
        // ---- a work jacket over a shirt
        f3 nk = V(0);
        int nc = 0;
        for (uint32_t i = 0; i < K.n && i < 11248; i++) if (std::fabs(K.base[i].y + .118f) < .006f) nk += P[i], nc++;
        nk /= float(std::max(nc, 1));
        auto suit = [=](f3 p) {
            const f3 q = p - nk, a = V(std::fabs(q.x), q.y, q.z);
            auto cap = [](f3 p, f3 a, f3 b, float r0, float r1) { const f3 d = b - a; const float t = sat(dot(p - a, d) / dot(d, d)); return len(p - a - d * t) - mix(r0, r1, t); };
            float d = cap(a, V(0, -.040f, -.032f), V(.185f, -.096f, -.028f), .064f, .068f);
            d = smin(d, cap(a, V(.180f, -.100f, -.028f), V(.235f, -.36f, -.01f), .066f, .055f), .04f);
            d = smin(d, (len((q - V(0, -.25f, -.005f)) / V(.205f, .20f, .130f)) - 1) * .13f, .05f);
            const float hole = (std::hypot(q.x / 1.0f, (q.z - .02f * step01(0, -.05f, q.y)) / 1.05f) - .0755f);
            d = smax(d, -(hole), .006f);
            // the collar stands around the neck, open in front
            const float an = std::atan2(q.x, q.z), top = .034f - .026f * std::exp(-sq_(an / .85f)), rr = std::hypot(q.x, q.z / 1.05f) - .083f - .10f * std::max(0.f, q.y + .05f) + .003f * std::sin(an * 5 + 1);
            const float col = std::max(smax(std::fabs(rr) - .0030f, q.y - top, .004f), std::max(-.10f - q.y, .010f + .35f * std::max(0.f, q.y + .02f) - std::fabs(q.x) + 4 * std::min(0.f, q.z)));
            d = smin(d, col, .008f);
            return d * .8f + .0035f * noise(p * V(14, 9, 14)) + .0014f * noise(p * V(38, 24, 38) + 2.f * noise3(p * 9)) + .00016f * noise(p * V(900, 900, 900));
        };
        fprintf(stderr, "eyes at %.1f %.1f %.1f, %.1f %.1f %.1f, radius %.1f; neck %.1f %.1f %.1f\n", E[0].c.x * 1e3, E[0].c.y * 1e3, E[0].c.z * 1e3, E[1].c.x * 1e3, E[1].c.y * 1e3, E[1].c.z * 1e3, E[0].r * 1e3, nk.x * 1e3, nk.y * 1e3, nk.z * 1e3);
        iCloth = s.add(sdfMesh(suit, nk + V(-.31f, -.30f, -.18f), nk + V(.31f, .06f, .18f), .0010f, cloth));
        // ---- the hall behind him, far out of focus
        Mesh bw;
        bw.mat = wall;
        bw.q(bw.v(V(-6, -3, -5), V(0, 0, 1)), bw.v(V(6, -3, -5), V(0, 0, 1)), bw.v(V(6, 3, -5), V(0, 0, 1)), bw.v(V(-6, 3, -5), V(0, 0, 1)));
        iBack = s.add(std::move(bw));
        Rng G(31);
        for (int k = 0; k < 22; k++) {
            const bool hot = k < 16;
            GMat e = mk(V(0), 1);
            e.emit = simd_make_float4((hot ? V(1, .36f, .08f) : V(.35f, .6f, 1)) * G.f(1.2f, 5.f), 0), e.tex.z = 2;
            Mesh b;
            b.mat = s.material(e);
            const float x = hot ? G.f(-2.2f, -.35f) : G.f(.4f, 2.0f), y = hot ? G.f(-.6f, .35f) : G.f(-.1f, .9f), z = G.f(-4.6f, -3.0f), r = G.f(.006f, .018f);
            b.q(b.v(V(x - r, y - r, z), V(0, 0, 1)), b.v(V(x + r, y - r, z), V(0, 0, 1)), b.v(V(x + r, y + r, z), V(0, 0, 1)), b.v(V(x - r, y + r, z), V(0, 0, 1)));
            iSpark.push_back(s.add(std::move(b)));
        }
        auto box = [&](f3 at, f3 to, float w, float h, f3 e) { f3 n = unit(to - at), u = unit(cross(V(0, 1, 0), n)), v = cross(n, u); GLight l = {}; l.o = simd_make_float4(at, LIGHT_RECT); l.u = simd_make_float4(u * w * .5f, 0); l.v = simd_make_float4(v * h * .5f, 0); l.n = simd_make_float4(n, w * h); l.e = simd_make_float4(e, 2); l.p = simd_make_float4(0, 0, 0, .5f); s.light.push_back(l); };
        box(V(1.05f, .62f, .70f), V(0, .0f, 0), .35f, .55f, V(.92f, .97f, 1.f) * 24.f);   // daylight from the open door
        box(V(-.95f, -.10f, .42f), V(0, -.02f, 0), .50f, .55f, V(1.f, .42f, .14f) * 7.5f);  // the furnace
        box(V(-.55f, .55f, -.80f), V(0, .02f, 0), .35f, .60f, V(1.f, .62f, .34f) * 13.f);   // and its glow on the roof
        box(V(.85f, .30f, -.70f), V(0, .0f, 0), .25f, .70f, V(.65f, .80f, 1.f) * 8.f);
        box(V(-2.6f, -1.2f, -4.2f), V(-1.6f, .1f, -5), .8f, .4f, V(1.f, .40f, .12f) * 3.5f);  // on the far wall
        s.env[0] = s.env[1] = simd_make_float4(.030f, .032f, .038f, 0), s.env[2] = simd_make_float4(.03f, .022f, .016f, 0);
        s.live[0] = V(-.5f), s.live[1] = V(.5f);
    }
    void pose(Scene &s, float) override {
        s.inst.clear();
        const m4 H = rot(V(0, 1, 0), yaw) * rot(V(1, 0, 0), 1.5f * DEG);
        int id = 1;
        auto put = [&](int i, m4 x, uint32_t mask) { s.put(i, x, mask), s.inst.back().id = id++; };
        put(iSkin, H, SKIN);
        const f3 to = V(.05f, .050f, 1.80f);  // he looks into the lens of the first picture
        for (int e = 0; e < 2; e++) {  // we do not look along the axis of the eye, but 4 to 5 degrees beside it. Without that he squints
            const f3 c = pt(H, E[e].c - V(0, .0011f, 0)), z = dir(rot(V(0, 1, 0), (e ? -4.5f : 4.5f) * DEG), unit(to - c)), x = unit(cross(V(0, 1, 0), z)), y = cross(z, x);
            m4 g = ident();
            g.columns[0].xyz = x, g.columns[1].xyz = y, g.columns[2].xyz = z;
            g = move(c) * g * scale(E[e].r);
            put(iBall[e], g, SOLID), put(iIris[e], g, SOLID);
            if (has('c')) put(iCornea[e], g, GLASS);
        }
        
        if (has('h')) put(iHair, H, SOLID);
        if (has('f')) put(iFuzz, H, SOLID);
        put(iCloth, H, SOLID);
        put(iBack, ident(), SOLID);
        for (int i : iSpark) put(i, ident(), SOLID);
    }
    Camera camera(float t) override {
        const int k = std::clamp(int(std::lround(t * fps)), 0, 3);
        const f3 eye[] = {V(.05f, .050f, 1.80f), V(.035f, .040f, .75f), V(-.16f, -.03f, .75f), V(-.75f, .02f, 1.05f)}, at[] = {V(.055f, .004f, 0), pt(rot(V(0, 1, 0), yaw), E[1].c + V(0, 0, .015f)), V(-.045f, -.035f, .075f), V(0, -.02f, 0)};
        const float f[] = {112, 330, 230, 100};
        Camera c;
        c.eye = eye[k], c.at = at[k], c.focal = f[k], c.fstop = k == 0 ? 4.5f : 11;
        c.focus = len(pt(rot(V(0, 1, 0), yaw), E[0].c + V(0, 0, .016f)) - c.eye);
        if (k == 1) c.focus = len(at[1] - c.eye);
        if (k == 2) c.focus = len(at[2] - c.eye);
        return c;
    }
    GPost look(float) override {
        GPost p = {};
        p.expo = simd_make_float4(2.3f, 1, 1, 1), p.bloom = simd_make_float4(.025f, .06f, 1.7f, .35f), p.look = simd_make_float4(1.17f, 1.0f, .001f, .06f);
        p.shadowTint = p.highTint = simd_make_float4(1, 1, 1, 1), p.film = simd_make_float4(.008f, .25f, 0, 0);
        return p;
    }
};
namespace gab { Film *makeFilm() { return new Portrait(); } }
