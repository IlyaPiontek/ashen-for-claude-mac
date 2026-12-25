// The Heavy Feather · camera, light, and what is where at any moment.
#include "card.h"
#include "damage.h"
#include "smoke.h"

std::vector<float> score(const Take &, int rate);

// ---- camera: one move. It waits with us. When the cup goes it starts to walk once around the table: it looks down into the stack
// while the feather goes through it, ducks under the shards when they fly, and rises again to see what is left ----------------------
static const Track AZ = {{0, 14.f}, {36, 12.f}, {52, 5.f}, {62, -8.f}, {75, -36.f}, {88, -72.f}, {102, -110.f}, {122, -150.f},
                       {144, -189.f}, {166, -226.f}, {192, -270.f}, {216, -307.f}, {242, -340.f}, {268, -355.f}, {292, -360.f}},
                   EL = {{0, 21.f}, {48, 21.f}, {62, 23.f}, {75, 31.f}, {85, 36.f}, {92, 35.f}, {103, 26.f}, {122, 16.f}, {144, 13.f},
                       {166, 15.f}, {192, 26.f}, {216, 39.f}, {242, 49.f}, {268, 52.f}, {292, 53.f}},
                   LOGD = {{0, .10f}, {40, -.02f}, {56, -.22f}, {64, -.35f}, {73, -.42f}, {83, -.46f}, {92, -.50f}, {103, -.48f},
                       {122, -.38f}, {144, -.21f}, {166, -.09f}, {192, -.03f}, {220, -.04f}, {254, -.08f}, {292, -.10f}},
                   TY = {{0, .160f}, {24, .140f}, {46, .108f}, {58, .096f}, {68, .086f}, {76, .068f}, {83, .048f}, {91, .036f},
                       {102, .036f}, {122, .052f}, {144, .080f}, {166, .084f}, {192, .058f}, {218, .028f}, {246, .008f}, {292, -.002f}},
                   TX = {{0, 0}, {192, 0}, {250, -.012f}, {292, -.014f}},
                   FS = {{0, 5.6f}, {60, 6.3f}, {76, 6.3f}, {92, 7.1f}, {166, 7.1f}, {242, 8.f}, {292, 8.f}};
static f3 target(float f) { return V(TX(f), TY(f), 0); }
static f3 eyeAt(float f) {
    const float a = AZ(f) * DEG, e = EL(f) * DEG;
    return target(f) + V(std::sin(a) * std::cos(e), std::sin(e), std::cos(a) * std::cos(e)) * std::exp(LOGD(f));
}

class HeavyFeather : public Film {
    Mats M;
    Tone T;
    Take K;
    Smoke D;
    int iRest = 0, iKit = 0, iGlass = 0, iRoom = 0, iEgg = 0, iSpoon = 0, iGrain = 0;
    std::vector<int> oakMesh, shardMesh, flakeMesh;
    std::vector<m4> barbs;
    Facts facts;
    std::vector<float> hole;  // which part of the surface of every piece is missing
    std::vector<bool> held;   // shards that the picture shows as part of another one

public:
    HeavyFeather() {
        name = "heavy-feather";
        title = "The Heavy Feather";
        frames = FRAMES;
        fps = FPS;
        shutter = .32f;  // a short one: slow motion is there to be looked at
        benchFrames = "62,93,158,278";
        samples = 40;  // one strong beam is easier to trace than four soft windows
    }
    void build(Scene &s) override {
        makeMaterials(s, M);
        makeTones(s, T);
        K.eye = eyeAt;
        K.aim = target;
        K.F.grow();
        K.play(M, T);
        if (!getenv("GAB_BARE") && std::string(getenv("GAB_SMOKE") ?: "1") != "0") D.blow(K);
        marks(s);
        if (!getenv("GAB_RAW")) K.calm();
        K.F.build(s, T);
        K.groom();
        mend();
        iRest = buildSplitTable(s, M, OAK_X, [](float x, float z) { return Oak::height(x, z - TABLE_Z); });
        buildKitchen(s, M, iKit, iGlass);
        iRoom = buildRoom(s, M);
        iEgg = s.add(eggMesh(K.shell, M.egg));
        iSpoon = s.add(Mesh(K.spoon.mesh));
        iGrain = s.add(grainMesh());
        {
            std::vector<const Mesh *> all = {&K.spoon.mesh};
            for (auto &p : K.oak.piece) all.push_back(&p.mesh);
            for (auto &p : K.shard) all.push_back(&p.mesh);
            for (auto &p : K.flake) all.push_back(&p.mesh);
            hole.resize(all.size());
            parallel(all.size(), [&](size_t k) { hole[k] = all[k]->hole(); });
        }
        for (auto &p : K.oak.piece) oakMesh.push_back(s.add(std::move(p.mesh)));
        for (auto &p : K.shard) shardMesh.push_back(s.add(std::move(p.mesh)));
        for (auto &p : K.flake) flakeMesh.push_back(s.add(std::move(p.mesh)));
        light(s);
        bakePlane(s, M.oak, -.27f, TABLE_Z - .22f, .27f, TABLE_Z + .22f, .11f * MM);  // where it all happens
        bakePlane(s, M.oak, -.62f, TABLE_Z - .50f, .62f, TABLE_Z + .42f, .30f * MM);
        bakePlane(s, M.oak, -1.20f, -.84f, 1.30f, .58f, .8f * MM);
        const Egg &egg = K.shell;
        bakeTurned(s, M.egg, -egg.L / 2, egg.L / 2, 900, 2160, [&](float x, float a, f3 &n) {
            const float r = egg.r(x);
            const f3 p = V(x, r * std::cos(a), r * std::sin(a));
            n = egg.grad(p);
            return p;
        });
    }
    // A crack that closes on itself frees nothing. In this take one cut a crumb out of the middle of a shard. For the heap they are two
    // things, but the crumb never leaves its hole, and its outline looked as if someone had drawn on the plate. The picture shows one.
    void mend() {
        held.assign(K.shard.size(), false);
        int base = 0;
        for (size_t w = 0; w < K.C.ware.size(); base += K.C.ware[w++].n) {
            const Ware &W = K.C.ware[w];
            std::vector<int> round(W.n, -1);  // the shard around it, or -2 if it has several neighbours
            for (auto &q : W.bond.w) {
                const int a = W.of[q.a], b = W.of[q.b];
                for (auto [x, y] : {std::pair(a, b), std::pair(b, a)})
                    if (x != y) round[x] = round[x] == -1 || round[x] == y ? y : -2;
            }
            for (int k = 0; k < W.n; k++) {
                if (round[k] < 0 || K.shard[base + k].mass.m > .1f * K.shard[base + round[k]].mass.m) continue;
                Ware two = W;  // the shard with its crumb, and everything else
                two.n = 2;
                for (int &g : two.of) g = g != k && g != round[k];
                Shard one = std::move(K.C.shards(two, int(w), T)[0]), &out = K.shard[base + round[k]];
                for (auto &p : one.mesh.p) p += one.mass.c - out.mass.c;
                out.mesh = std::move(one.mesh);
                held[base + k] = true;
            }
        }
    }
    // What the shards did to the wood. The planks moved meanwhile: every mark goes back to the spot it had on its own piece.
    void marks(Scene &s) {
        const double t0 = now();
        std::vector<Touch> log;
        for (size_t i = 0; i < K.H.log.size(); i++) {
            Touch k = K.H.log[i];
            if (k.other != -1 || k.body == K.iFeather || K.H.b[k.body].tag >= 4) continue;  // oak does not scratch oak
            const int p = K.H.logPiece[i];
            if (p >= 0) {
                const m4 back = simd_inverse(K.oak.pose(p, k.t));
                k.a = pt(back, k.a) + K.oak.piece[p].c;
                k.b = pt(back, k.b) + K.oak.piece[p].c;
            }
            if (std::fabs(k.a.y - Oak::height(k.a.x, k.a.z)) < 1.6f * MM) log.push_back(k);
        }
        Wounds wide(-.60f, -.42f + TABLE_Z, 1.20f, .80f, .28f * MM), near(-.23f, -.19f + TABLE_Z, .46f, .38f, .11f * MM);
        for (Wounds *q : {&wide, &near}) q->carve(log, K.H.b, TABLE_Z, 1.35f);
        if (getenv("GAB_MAP")) {  // the damage map as a picture: grooves red, bare wood green, powder blue
            FILE *o = fopen(getenv("GAB_MAP"), "wb");
            fprintf(o, "P6\n%d %d\n255\n", near.w, near.h);
            for (auto &q : near.px) {
                const uint8_t c[3] = {uint8_t(sat(-q.x * 6) * 255), uint8_t(sat(q.z) * 255), uint8_t(sat(q.w) * 255)};
                fwrite(c, 1, 3, o);
            }
            fclose(o);
        }
        s.damage[0] = wide.pack();
        s.damage[1] = near.pack();
        facts.scratches = near.ploughs;
        fprintf(stderr, "marks: %zu touches on the oak, %d nicks, %d scratches, %d ploughed, deepest %.2f mm, longest %.0f mm · %.1f s\n",
            log.size(), near.nicks, near.strokes, near.ploughs, near.deepest, near.longest * 1e3f, now() - t0);
    }
    Mesh grainMesh() {
        Mesh g;
        g.name = "grain";
        g.mat = T.clay;
        const f3 o[6] = {V(1, 0, 0), V(-1, 0, 0), V(0, 1, 0), V(0, -1, 0), V(0, 0, 1), V(0, 0, -1)};
        for (auto p : o) g.v(p, p, V(.5f, 0, 0));
        const int t[8][3] = {{0, 2, 4}, {2, 1, 4}, {1, 3, 4}, {3, 0, 4}, {2, 0, 5}, {1, 2, 5}, {3, 1, 5}, {0, 3, 5}};
        for (auto &q : t) g.t(q[0], q[1], q[2]);
        return g;
    }

    // ---- light ------------------------------------------------------------------------------------
    void light(Scene &s) {
        // One warm beam does the talking and the kitchen stays dark, so that a white feather is the brightest thing in the picture.
        // The windows only say what colour the shadows have. With twice as much light from them the room was pretty and the scene flat.
        auto seen = [&](float part) { s.light.back().e.w = 2 - part; };  // how much of a light the camera itself sees
        opening(s, WINDOW_A, ROOM_L - .075f, 1, V(.80f, .93f, 1.12f) * 4.3f, simd_make_float4(3, 4, .035f, .30f));
        seen(.47f);
        {
            GLight l = {};
            const f3 d = sunDir(), n = unit(V(-d.x, 0, -d.z)), u = unit(cross(V(0, 1, 0), n));
            const float W = .40f, H = .24f, far = (ROOM_L - .02f) / d.x;
            f3 c = d * (.350f / d.y);
            c.y = .350f + H * .55f;
            c += d * (far - .350f / d.y) + u * .12f;  // the beam enters through the window. The bar in its middle misses the feather
            l.o = simd_make_float4(d, LIGHT_SUN);
            l.u = simd_make_float4(u * W, 1);
            l.v = simd_make_float4(V(0, H, 0), 0);
            l.n = simd_make_float4(.0080f, c.x, c.y, c.z);
            l.e = simd_make_float4(V(1.f, .83f, .66f) * 95000.f, 0);
            l.p = simd_make_float4(2, 1, .032f, 0);
            s.light.push_back(l);
        }
        opening(s, HALL_D, 2.692f, -1, V(1.f, .66f, .38f) * 3.7f, simd_make_float4(0, 0, 0, .55f));
        seen(.62f);
        opening(s, DOOR_C, ROOM_L - .080f, 1, V(.86f, .95f, 1.08f) * 1.05f, simd_make_float4(0, 0, 0, .35f));
        seen(1);
        opening(s, WINDOW_B, ROOM_L - .075f, 1, V(.80f, .93f, 1.10f) * 5.2f, simd_make_float4(2, 3, .04f, .35f));
        seen(.4f);
        {  // a pale board on a stand, just out of the picture: it hands some of the window back to the dark side
            GLight l = {};
            const f3 c = V(1.38f, .78f, .34f), n = unit(V(0, .06f, 0) - c), u = unit(cross(V(0, 1, 0), n)), v = cross(n, u);
            l.o = simd_make_float4(c, LIGHT_RECT);
            l.u = simd_make_float4(u * .52f, 0);
            l.v = simd_make_float4(v * .42f, 0);
            l.n = simd_make_float4(n, 4 * .52f * .42f);
            l.e = simd_make_float4(V(1.f, .90f, .78f) * 3.1f, 2);
            l.p = simd_make_float4(0, 0, 0, .8f);
            s.light.push_back(l);
        }
        for (int k = 0; k < 3; k++) {
            GLight l = {};
            l.o = simd_make_float4(k == 2 ? DRESSER_LAMP : k ? CANDLE : LAMP, LIGHT_SPHERE);
            l.n = simd_make_float4(k == 2 ? .026f : k ? .0095f : .019f, 0, 0, 0);
            l.e = simd_make_float4(V(1.f, .52f, .185f) * (k == 2 ? 300.f : k ? 420.f : 230.f), 0);
            s.light.push_back(l);
        }
        s.env[0] = simd_make_float4(.018f, .0195f, .021f, 0);
        s.env[1] = simd_make_float4(.0125f, .012f, .0115f, 0);
        s.env[2] = simd_make_float4(.0045f, .0036f, .0032f, 0);
        s.fog = simd_make_float4(.008f, .60f, 0, 3.4f);
        s.fogTint = simd_make_float4(1, 1, 1, 1);
        s.patch = .05f;
        s.live[0] = V(-.62f, -.08f, -.62f);
        s.live[1] = V(.62f, .55f, .62f);
    }

    // ---- where everything is ------------------------------------------------------------------------
    void pose(Scene &s, float t) override {
        const float f = t * FPS, st = CLOCK.sim(f);
        const Heap &H = K.H;
        s.simTime = st;
        s.inst.clear();
        D.at(int(std::lround(f)), s.air);
        static const std::string hide =
            getenv("GAB_HIDE") ?: "";  // to find out what costs time: d(ust), k(itchen), b(arbs), f(lakes), m(otes)
        auto shown = [&](char c) { return hide.find(c) == std::string::npos || !trial; };
        if (!shown('d')) s.air.nx = 0;
        s.put(iRest, move(V(0, 0, -TABLE_Z)));
        if (shown('k')) s.put(iKit);
        s.put(iRoom);
        s.put(iGlass, ident(), GLASS);
        uint32_t id = 1;
        auto name_ = [&](const m4 &X, int mesh, uint32_t mask = SOLID) {
            s.put(mesh, X, mask);
            s.inst.back().id = id++;
        };
        for (int k = 0; k < K.oak.n; k++) {
            name_(K.plank(k, st), oakMesh[k]);
            s.inst.back().org = simd_make_float4(K.oak.piece[k].c + V(0, 0, TABLE_Z), 1);
        }
        static const bool bare = getenv("GAB_BARE");
        if (bare) return;
        const m4 F = K.feather(st);
        const Feather &G = K.F;
        const float bend = Feather::BEND;
        for (int k = 0; k < Feather::SEG; k++)
            name_(F * Feather::frame(mix(-Feather::HALF, Feather::HALF, float(k) / Feather::SEG), bend), G.meshShaft[k]);
        K.oak.at(st);
        K.hang(f, F, barbs);
        for (size_t k = 0; k < barbs.size() && shown('b'); k++) name_(barbs[k], G.mesh(G.barb[k]));
        for (size_t k = 0; k < K.shard.size(); k++) {
            if (held[k]) {
                id++;
                continue;
            }
            const float since = st - K.C.ware[K.shard[k].ware].start;
            name_(st < H.b[k].release ? K.carry(int(k), st) : H.poseAt(int(k), st), shardMesh[k]);
            s.inst.back().org = simd_make_float4(K.shard[k].mass.c, 1);
            s.inst.back().param = simd_make_float4(since < 0 ? 0.f : since / 4e-3f, 0, 0, 0);
        }
        name_(H.poseAt(K.iEgg, st), iEgg, SKIN);
        name_(H.poseAt(K.iSpoon, st), iSpoon);
        for (auto &q : K.flakes) {
            id++;
            if (st <= H.b[q.body].release || !shown('f')) continue;
            s.put(flakeMesh[q.mesh], H.poseAt(q.body, st) * scale(q.scale));
            s.inst.back().id = id;
            s.inst.back().org = simd_make_float4(q.org, q.scale);
        }
        for (size_t i = 0; i < K.motes.size() && !D.coarse.empty() && shown('m'); i++) {
            const Mote &g = K.motes[i];
            if (st < g.birth) continue;
            s.put(iGrain, move(D.mote(int(i), f)) * rot(V(hash1(int(i)) - .5f, .3f, hash1(int(i) + 9) - .5f), i * 1.7f) * scale(g.size),
                DUST);
            s.inst.back().org.w = g.size;
        }
    }
    Camera camera(float t) override {
        const float f = t * FPS;
        Camera c;
        c.at = target(f);
        c.eye = eyeAt(f);
        const float br = .30f * MM * len(c.eye - c.at);
        c.eye += V(noise(V(f * .045f, 1, 2)), noise(V(f * .05f, 7, 3)), 0) * br * 2;
        c.at += V(noise(V(f * .05f, 5, 9)), noise(V(f * .043f, 2, 8)), 0) * br;
        c.focus = len(c.eye - c.at) - .012f;
        c.focal = 65;
        c.fstop = FS(f);
        c.cat = .30f;
        c.rim = .25f;
        c.poly = .25f;
        return c;
    }
    GPost look(float t) override {
        // The hand on the iris. It closes a little when the cup bursts in the sun, and more when the camera passes the place where the
        // shards mirror the window. In stops.
        static const Track IRIS = {{0, 0}, {66, 0}, {83, -.34f}, {96, -.30f}, {122, .04f}, {140, .10f}, {176, .06f}, {202, -.72f},
            {222, -.74f}, {248, -.16f}, {274, 0}, {292, 0}};
        GPost p = {};
        p.expo = simd_make_float4(1.50f * std::exp2(IRIS(t * FPS)), 1.0f, 1.0f, 1.0f);
        p.bloom = simd_make_float4(.045f, .15f, 1.7f, .70f);
        p.look = simd_make_float4(1.45f, 1.04f, .0015f, .06f);
        p.shadowTint = simd_make_float4(.92f, 1.0f, 1.08f, 1);
        p.highTint = simd_make_float4(1.03f, 1.0f, .955f, 1);
        p.film = simd_make_float4(.017f, .62f, .0020f, 0);
        return p;
    }
    std::vector<float> sound(int rate) override { return score(K, rate); }
    bool card(const Report &r, const std::string &path) override {
        facts.pieces = int(K.H.b.size());
        facts.shards = int(K.shard.size());
        for (auto &q : K.H.b) facts.splinters += q.tag == 5;
        facts.torn = K.oak.torn, facts.bonds = K.oak.bond.w.size();
        facts.puffs = D.born.size();
        facts.rate = 1 / K.H.h;
        facts.step = 1;
        for (int f = TOUCH; f < frames; f++) facts.step = std::min(facts.step, Clock::pace(float(f)));
        facts.slow = 1 / (fps * facts.step);
        return drawCard(r, facts, path);
    }
    int cast(int) override;
    int check() override;
};

// What can be said about a take in numbers.
struct Verdict {
    int odd = 0, moving = 0, awake = 0, lost = 0, off = 0, top = -1, chips = 0, jumped = 0, a = 0, b = 0;
    float far = 0, low = 0, fast = 0, heavy = 0, worst = 0, crumb = 0, hopE = 0, hopS = 0;
    f2 seen = {0, 0};    // how much of the feather is in the last picture, and how much of it in the sun
    float burst = 0;     // how high the clay flies, on average
    f3 egg, spoon;       // how far they moved
    bool there = false;  // is the egg still in the last picture?
    bool felt() const { return std::max(hopE, len(egg)) > .003f && std::max(hopS, len(spoon)) > .003f && len(spoon) < .7f; }
    bool good() const {
        return !odd && moving < 12 && far < 3.2f && off < 24 && low > -.75f && worst < .9e-3f && heavy < .4f && fast < .8f && jumped > 20 &&
               felt() && seen.x > .7f;
    }
};
static f2 onScreen(f3 p, float f) {  // where a point is in the picture: from -1 to 1 it can be seen
    const f3 z = unit(target(f) - eyeAt(f)), x = unit(cross(z, V(0, 1, 0))), y = cross(x, z), d = p - eyeAt(f);
    const float half = 18.f / 65.f * dot(d, z);
    return simd_make_float2(dot(d, x) / half, dot(d, y) / (half * 9 / 16));
}
static Verdict judge(const Take &K) {
    const Heap &H = K.H;
    const int n = int(H.b.size());
    Verdict v;
    for (auto &fr : H.film)
        for (auto &k : fr) v.odd += !(std::isfinite(k.x.x + k.x.y + k.x.z) && std::fabs(simd_length(k.q.vector) - 1) < .01f);
    for (auto &k : H.b) {
        v.awake += !k.asleep;
        v.moving += !k.asleep && len(k.v) > .02f;
        if (k.tag == 2)
            v.far = std::max(v.far, std::hypot(k.x.x, k.x.z)), v.low = std::min(v.low, k.x.y), v.lost += k.x.y < -.02f,
            v.off += k.x.y < -.3f;
    }
    // every point of every piece at the end, against everything it could be inside of
    std::vector<float> deep(n, 0);
    std::vector<int> into(n, -1);
    parallel(n, [&](size_t i) {
        for (int j = 0; j < n; j++) {
            const Body &p = H.b[i], &q = H.b[j];
            if (j == int(i) || !H.m[j].solid || j == K.iFeather || len(p.x - q.x) > p.rad + q.rad) continue;
            for (f3 r : H.m[i].fine)
                if (const float d = -H.dist(j, q.inv(p.x + p.rotv(r) - q.x)); d > deep[i]) deep[i] = d, into[i] = j;
        }
    });
    for (int i = 0; i < n; i++) {
        if (into[i] < 0) continue;
        const bool big = std::max(H.b[i].im, H.b[into[i]].im) < 1 / .003f;
        if (big && deep[i] > v.worst) v.worst = deep[i], v.a = i, v.b = into[i];
        if (!big) v.crumb = std::max(v.crumb, deep[i]);
    }
    for (auto &fr : H.film)
        for (int k = 0; k < int(K.shard.size()); k++) {
            const float y = fr[k].x.y;
            if (y > v.fast) v.fast = y, v.top = k;
            if (K.shard[k].mass.m > .003f) v.heavy = std::max(v.heavy, y);  // a crumb may jump out of the picture, a real piece may not
        }
    for (int k = 0; k < n; k++)
        if (H.b[k].tag == 5) {
            float up = 0;
            for (size_t f = 0; f < H.film.size(); f += 4)
                if (H.when[f] > H.b[k].release) up = std::max(up, H.film[f][k].x.y);
            v.chips++, v.jumped += up > 25 * MM;
        }
    const f3 e = H.film.front()[K.iEgg].x, s = H.film.front()[K.iSpoon].x;
    for (auto &fr : H.film) v.hopE = std::max(v.hopE, fr[K.iEgg].x.y - e.y), v.hopS = std::max(v.hopS, fr[K.iSpoon].x.y - s.y);
    float clay = 0;
    for (auto &s : K.shard) clay += s.mass.m;
    for (size_t f = 0; f < H.film.size(); f += 4) {
        float high = 0;
        for (size_t k = 0; k < K.shard.size() && H.when[f] > K.oak.start; k++) high += K.shard[k].mass.m * H.film[f][k].x.y;
        v.burst = std::max(v.burst, high / clay);
    }
    v.seen = K.seen(eyeAt(float(FRAMES - 6)), sunDir());
    const f2 at = onScreen(H.b[K.iEgg].x, float(FRAMES));
    v.there = std::max(std::fabs(at.x), std::fabs(at.y)) < .97f;
    v.egg = H.b[K.iEgg].x - e;
    v.spoon = H.b[K.iSpoon].x - s;
    return v;
}
int HeavyFeather::cast(int n) {
    printf("take  rules  feather seen/sunlit  clay flies  shards furthest/off the table/in the crack  highest, of >3 g  overlap  "
           "moving/awake  egg hops/moves x z, stays in sight  spoon hops/moves\n");
    for (int i = 1; i <= n; i++) {
        K.again(uint32_t(i));
        K.oak.at(CLOCK.sim(FRAMES));
        const Verdict v = judge(K);
        printf("%4d  %s  %3.0f %3.0f %%  %3.0f mm  %5.0f mm %2d %2d   %4.0f %4.0f mm   %.2f %.1f mm   %2d %3d   %3.0f mm %4.0f %4.0f %s   "
               "%3.0f %3.0f mm\n",
            i, v.good() ? "pass" : "    ", v.seen.x * 100, v.seen.y * 100, v.burst * 1e3f, v.far * 1e3f, v.off, v.lost - v.off,
            v.fast * 1e3f, v.heavy * 1e3f, v.worst * 1e3f, v.crumb * 1e3f, v.moving, v.awake, v.hopE * 1e3f, v.egg.x * 1e3f, v.egg.z * 1e3f,
            v.there ? "yes" : " no", v.hopS * 1e3f, len(v.spoon) * 1e3f);
        fflush(stdout);
    }
    return 0;
}

int HeavyFeather::check() {
    int bad = 0;
    char b[256];
    auto say = [&](bool ok, const char *n) {
        printf("%s %s: %s\n", ok ? "pass" : "FAIL", n, b);
        bad += !ok;
    };
    const Heap &H = K.H;
    const Verdict v = judge(K);
    snprintf(b, 256, "%d broken poses in %zu recorded moments", v.odd, H.film.size());
    say(v.odd == 0, "every number is finite");
    const size_t leak = size_t(std::max_element(hole.begin(), hole.end()) - hole.begin());
    snprintf(b, 256, "%.5f%% of the surface is missing at most, in number %zu of %zu pieces", hole[leak] * 100, leak, hole.size());
    say(hole[leak] < 1e-5f, "every piece is closed");
    snprintf(b, 256, "%d of %zu pieces still moving, %d awake", v.moving, H.b.size(), v.awake);
    say(v.moving < 12, "everything settles");
    if (getenv("GAB_TRACK")) {
        std::vector<int> o;
        for (int i = 0; i < int(H.b.size()); i++)
            if (!H.b[i].asleep && len(H.b[i].v) > .02f) o.push_back(i);
        std::sort(o.begin(), o.end(), [&](int a, int c) { return len(H.b[a].v) > len(H.b[c].v); });
        for (size_t i = 0; i < std::min<size_t>(o.size(), 12); i++) {
            const Body &q = H.b[o[i]];
            printf("  restless: %d tag %d, %.3f g, reach %.1f mm, at %.0f %.0f %.0f mm, %.3f m/s down %.3f, %.1f rad/s\n", o[i], q.tag,
                1e3f / q.im, q.rad * 1e3f, q.x.x * 1e3f, q.x.y * 1e3f, q.x.z * 1e3f, len(q.v), -q.v.y, len(q.w));
        }
    }
    snprintf(b, 256, "furthest shard %.0f mm from the middle, %d of %zu in the crack, %d fell off the table", v.far * 1e3f, v.lost - v.off,
        K.shard.size(), v.off);
    say(v.far < 3.2f && v.off < 24 && v.low > -.75f, "no energy from nowhere");
    snprintf(b, 256, "pieces of more than 3 g overlap by %.2f mm at most (%d in %d), crumbs by %.1f mm", v.worst * 1e3f, v.a, v.b,
        v.crumb * 1e3f);
    say(v.worst < .9e-3f, "two things are never in the same place");
    snprintf(b, 256, "highest shard, number %d of %.1f g, %.0f mm above the table · the highest of more than 3 g %.0f mm", v.top,
        K.shard[v.top].mass.m * 1e3f, v.fast * 1e3f, v.heavy * 1e3f);
    say(v.heavy < .4f && v.fast < .8f, "no big piece leaves the picture");
    snprintf(b, 256, "%d splinters come off, %d of them jump higher than 25 mm", v.chips, v.jumped);
    say(v.jumped > 20, "the oak throws splinters");
    snprintf(b, 256, "egg hops %.1f mm, moves %.0f mm, ends at x %.0f z %.0f · spoon hops %.1f mm, moves %.0f mm", v.hopE * 1e3f,
        len(v.egg) * 1e3f, H.b[K.iEgg].x.x * 1e3f, H.b[K.iEgg].x.z * 1e3f, v.hopS * 1e3f, len(v.spoon) * 1e3f);
    say(v.felt(), "the egg and the spoon feel it, and stay on the table");
    // It breaks what it touches, at once, and goes on through: in every single picture it is lower than before, until it lies.
    auto keel = [&](float f) {
        const Fall q = K.at(CLOCK.sim(f));
        return q.y + Feather::lowest(q.a);
    };
    const float bed = K.at(CLOCK.sim(FRAMES)).y;
    float low = 1e9f, up = 0, least = 1e9f;
    for (int f = TOUCH; f < FRAMES; f++) {
        const float y = K.at(CLOCK.sim(float(f))).y;
        if (y > bed + 5 * MM) least = std::min(least, y - K.at(CLOCK.sim(f + 1.f)).y);
        up = std::max(up, keel(float(f)) - low);
        low = std::min(low, keel(float(f)));
    }
    snprintf(b, 256,
        "the cup cracks %.1f ms after the touch · the feather sinks by %.2f mm at least in every picture, and comes back by %.1f mm",
        K.C.ware[6].first * 1e3f, least * 1e3f, up * 1e3f);
    say(K.C.ware[6].first < 2e-3f && least > .3f * MM && up < 1 * MM, "the feather does not wait, and does not come back");
    const f3 q = K.feather(CLOCK.sim(FRAMES)).columns[3].xyz;
    snprintf(b, 256,
        "feather ends at %.0f, %.0f, %.0f mm · %.0f %% of it are in the last picture, %.0f %% in the sun · clay flies %.0f mm high on "
        "average",
        q.x * 1e3f, q.y * 1e3f, q.z * 1e3f, v.seen.x * 100, v.seen.y * 100, v.burst * 1e3f);
    say(std::hypot(q.x, q.z) < .05f && v.seen.x > .7f, "the feather lies on what it broke");
    // The life of one piece: 0… shard, -1 spoon, -2 egg, -3 feather, -4 the wildest piece of all, -5 the one that flies highest
    if (const char *tk = getenv("GAB_TRACK")) {
        int i = atoi(tk);
        if (i == -5) i = v.top;
        if (i == -4)
            for (size_t f = 1; f < H.film.size() && i < 0; f++)
                for (size_t k = 0; k < H.b.size(); k++)
                    if (len(H.film[f][k].x - H.film[f - 1][k].x) / (H.when[f] - H.when[f - 1]) > 14) {
                        i = int(k);
                        break;
                    }
        i = i == -1 ? K.iSpoon : i == -2 ? K.iEgg : i == -3 ? K.iFeather : std::max(0, i);
        printf("piece %d · tag %d, family %d, %.3f g, reach %.1f mm, released at %.2f ms\n", i, H.b[i].tag, H.m[i].family, 1e3f / H.b[i].im,
            H.b[i].rad * 1e3f, H.b[i].release * 1e3f);
        f3 o = H.film[0][i].x;
        float to = 0, top = 0;
        for (size_t f = 1; f < H.film.size(); f++) {
            const f3 x = H.film[f][i].x, v = (x - o) / (H.when[f] - H.when[f - 1]);
            if (len(v) > top * 1.25f + .05f) {
                top = len(v);
                to = H.when[f];
                printf("  %8.2f ms · at %6.1f %6.1f %6.1f mm · %6.2f %6.2f %6.2f m/s\n", to * 1e3f, x.x * 1e3f, x.y * 1e3f, x.z * 1e3f, v.x,
                    v.y, v.z);
            }
            o = x;
        }
        std::vector<size_t> hit;
        for (size_t k = 0; k < H.log.size(); k++)
            if ((H.log[k].body == i || H.log[k].other == i) && H.log[k].hit) hit.push_back(k);
        std::sort(hit.begin(), hit.end(), [&](size_t a, size_t b) { return H.log[a].vn > H.log[b].vn; });
        for (size_t k = 0; k < std::min<size_t>(hit.size(), 14); k++) {
            const Touch &q = H.log[hit[k]];
            printf(
                "  touch %8.2f ms · at %6.1f %6.1f %6.1f · %.2f m/s straight, %.2f sideways, %.0f N · body %d other %d, plank piece %d\n",
                q.t * 1e3f, q.a.x * 1e3f, q.a.y * 1e3f, q.a.z * 1e3f, q.vn, q.vt, q.force, q.body, q.other, H.logPiece[hit[k]]);
        }
    }
    return bad;
}
namespace gab {
Film *makeFilm() { return new HeavyFeather; }
}  // namespace gab
