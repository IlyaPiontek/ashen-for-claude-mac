// The Heavy Feather · the chain of consequences.
#include "take.h"

// ---- time ----------------------------------------------------------------------------------------
float Clock::pace(float f) {  // logarithms, so that a hundredfold change is as smooth as a twofold one
    auto L = [](float ms) { return std::log(ms * 1e-3f); };
    // Time brakes when something is already breaking, never before. Otherwise the feather would seem to rest on what it breaks.
    // The odd first number keeps the way down as long as it was when the feather was cast (`Take::fly`).
    static const Track P = {{0, L(14.492743f)}, {58.6f, L(14)}, {61.6f, L(2.f)}, {67, L(5.98f)}, {74.5f, L(5.98f)}, {88, L(.7574f)},
        {96, L(.7574f)}, {102, L(1.1f)}, {122, L(1.6f)}, {144, L(3.f)}, {164, L(5.8f)}, {180, L(8.4f)}, {214, L(9.6f)}, {234, L(41.7f)},
        {480, L(41.7f)}};
    return std::exp(P(f));
}
Clock::Clock() {
    double t = 0;
    const int n = int((FRAMES + 8) / D);
    for (int i = 0; i <= n; i++) {
        s.push_back(float(t));
        t += pace((i + .5f) * D) * D;
    }
    const float zero = s[size_t(TOUCH / D)];
    for (auto &x : s) x -= zero;
}
float Clock::sim(float f) const {
    const float u = std::clamp(f / D, 0.f, float(s.size()) - 1.001f);
    const size_t k = size_t(u);
    return s[k] + (s[k + 1] - s[k]) * (u - k);
}
float Clock::frame(float t) const {
    const size_t k = std::clamp<size_t>(size_t(std::upper_bound(s.begin(), s.end(), t) - s.begin()), 1, s.size() - 1);
    return (k - 1 + (t - s[k - 1]) / std::max(1e-12f, s[k] - s[k - 1])) * D;
}
const Clock CLOCK;

static const float EGG = 24;  // which way its long axis points, and how far it lies from the plates
static const float EGG_X = -.172f;
static constexpr float ROLL = .17f;  // the feather leans a little towards us, so that we see its face and not its edge

Fall Take::at(float t) const {
    const float u = std::clamp(t, way.front().t, way.back().t - 1e-6f);
    const size_t k = std::clamp<size_t>(
        size_t(std::upper_bound(way.begin(), way.end(), u, [](float v, const Fall &q) { return v < q.t; }) - way.begin()), 1,
        way.size() - 1);
    const Fall &a = way[k - 1], &b = way[k];
    const float f = sat((u - a.t) / std::max(1e-9f, b.t - a.t));
    return {u, mix(a.x, b.x, f), mix(a.y, b.y, f), mix(a.a, b.a, f)};
}
m4 Take::feather(float t) const {
    const Fall f = at(t);
    const float far = std::max(1e-3f, -t);  // in the air it also rolls a little about its shaft
    const float roll = ROLL + (t < 0 ? .20f * step01(0, .5f, far) + .20f * std::sin(far * 5.1f) * std::exp(-.15f / far) : 0);
    return move(line() * f.x + V(0, f.y, 0)) * rot(V(0, 1, 0), YAW) * rot(V(0, 0, 1), f.a) * rot(V(1, 0, 0), roll) *
           move(V(-Feather::X0, 0, 0));
}
m4 Take::carry(int k, float t) const {
    const Shard &s = shard[k];
    const Ware &w = C.ware[s.ware];
    const f3 c0 = w.path[0][s.piece].c;
    const float u = std::clamp((t - w.start) / w.every, 0.f, float(w.path.size()) - 1.001f);
    const size_t i = size_t(u);
    const Bonded::Flight &a = w.path[i][s.piece], &b = w.path[i + 1][s.piece];
    const f3 x = mix(a.x, b.x, u - i), th = mix(a.turn, b.turn, u - i);
    const float l = len(th);
    return w.place() * gab::pose(l > 1e-9f ? axisAngle(th, l) : simd_quaternion(0.f, 0.f, 0.f, 1.f), x) * move(s.mass.c - c0);
}
f2 Take::seen(f3 eye, f3 sun) const {
    const m4 X = H.poseAt(iFeather, 1e9f);
    int free = 0, lit = 0, all = 0;
    for (int i = 0; i < 25; i++)
        for (int j = -3; j <= 3; j++, all++) {
            const float x = mix(-.45f, .95f, i / 24.f) * Feather::HALF, z = j * 6 * MM;
            const f3 p = pt(X, V(x, sq_(x - Feather::X0) * Feather::BEND * .5f + 4 * MM + std::fabs(z) * WEDGE * .6f, z));
            auto open = [&](f3 d) {
                for (float s = 1 * MM; s < .14f; s += 1.5f * MM) {
                    const f3 q = p + d * s;
                    if (q.y < 5 * MM && oak.floor(q).d < 0) return false;
                    for (int k = 0; k < int(H.b.size()); k++)
                        if (H.m[k].solid && k != iFeather && simd_length_squared(H.b[k].x - q) < sq_(H.b[k].rad) &&
                            H.dist(k, H.b[k].inv(q - H.b[k].x)) <= 0)
                            return false;
                }
                return true;
            };
            if (!open(unit(eye - p))) continue;
            free++;
            lit += open(sun);
        }
    return simd_make_float2(free, lit) / float(all);
}
m4 Take::plank(int k, float t) const {
    const int b = chipOf[k];
    return b < 0 || t < H.b[b].release ? oak.pose(k, t) : H.poseAt(b, t) * move(oak.piece[k].c - oak.piece[k].mass.c);
}
void Take::play(const Mats &M, const Tone &T) {
    const double t0 = now();
    const std::vector<f3> hits = fly();
    const std::vector<std::string> base = {"engine/core.h", "engine/geo.h", "engine/fracture.h", "engine/shatter.h", "engine/keep.h",
        "films/heavy-feather/film.h", "films/kitchen/kitchen.h"};
    auto with = [&](std::initializer_list<const char *> more) {
        auto v = base;
        for (auto m : more) v.push_back(std::string("films/heavy-feather/") + m);
        return v;
    };
    // One thing after the other, because each one decides how the feather comes to the next: the cup, the saucer, five plates, the oak.
    std::string key;
    auto add = [&](const auto &v) { key.append(reinterpret_cast<const char *>(&v), sizeof v); };
    add(way.back());
    for (auto &h : hits) add(h);
    for (uint8_t m : {T.glaze, T.clay, M.oak, T.split}) add(m);
    for (const char *e : {"GAB_VOXEL", "GAB_K"}) key += getenv(e) ? getenv(e) : "-";
    std::vector<Fall> down;
    {
        Keep keep("heavy-feather", "crockery", Keep::name(with({"crockery.cpp", "crockery.h", "feather.h"}), key));
        if (!keep.reading) {
            C.fall(way.back(), hits, down);
            for (int k = 0; k < 7; k++) {
                auto s = C.shards(C.ware[k], k, T);
                for (auto &q : s) shard.push_back(std::move(q));
            }
        }
        for (auto &w : C.ware) keep & w;
        keep & shard & down;
    }
    way.insert(way.end(), down.begin() + 1, down.end());
    const Fall on = C.ware[0].out;
    add(on);
    {
        Keep keep("heavy-feather", "oak", Keep::name(with({"oak.cpp", "oak.h"}), key));
        if (!keep.reading) {
            oak.lay();
            oak.strike(on, 5);
            oak.cut(M, T);
        }
        keep & oak;
    }
    oak.start = on.t;
    for (size_t i = 1; i < oak.load.size(); i++)
        way.push_back({on.t + i * oak.every, on.x + oak.load[i].x, on.y + oak.load[i].y, on.a + oak.load[i].z});
    const double t1 = now();
    std::string line = "vessels break at";
    for (int k = 6; k >= 0; k--) {
        char b[60];
        snprintf(b, 60, " %.1f", C.ware[k].start * 1e3f);
        line += b;
    }
    fprintf(stderr, "%s, the oak at %.1f ms\n", line.c_str(), oak.start * 1e3f);
    bodies(T);
    oak.at(-.001f);
    H.floor = [&](f3 p, float) { return oak.floor(p); };
    H.before = [&](float s) { oak.at(s), wide = open(s); };
    H.floorTop = 6 * MM;
    H.fastest = 3.8f;
    H.every = [](float s) { return s < .17f ? 1 : s < .75f ? 3 : 8; };
    H.calm = 1.1f;
    const bool bare = getenv("GAB_BARE");  // only the oak, for looking at it
    if (const char *e = getenv("GAB_TAKE")) dice = uint32_t(atoi(e));
    ready = H;
    {
        const std::string both = key + std::to_string(H.b.size()) + std::to_string(EGG) + std::to_string(EGG_X) + std::to_string(dice);
        id = bare ? 0
                  : Keep::name(with({"take.cpp", "take.h", "oak.cpp", "oak.h", "crockery.cpp", "crockery.h", "feather.cpp", "feather.h",
                                   "../../engine/rubble.h", "../../engine/physics.h"}),
                        both);
        Keep keep("heavy-feather", "heap", id);
        if (!keep.reading) H.run(-.001f, bare ? 0 : CLOCK.sim(FRAMES + 1));
        keep & H.film & H.when & H.log & H.logPiece & H.tick;
        for (auto &k : H.b) keep & k.x & k.v & k.w & k.q & k.asleep & k.free;
    }
    if (!bare) F.whip([&](float s) { return feather(s).columns[3].y; }, way.front().t, way.back().t + .5f);
    int asleep = 0;
    for (auto &b : H.b) asleep += b.asleep;
    fprintf(stderr, "breaks %.1f s · heap of %zu bodies %.1f s: %d ticks, %zu log lines, %d asleep at the end\n", t1 - t0, H.b.size(),
        H.spent, H.tick, H.log.size(), asleep);
}
void Take::again(uint32_t d) {
    dice = d;
    H = ready;
    oak.at(-.001f);
    H.run(-.001f, CLOCK.sim(FRAMES + 1));
}
static std::vector<f3> quills() {  // where the feather can touch things
    std::vector<f3> p;
    for (int i = 0; i < 26; i++) {
        const float x = mix(-Feather::HALF, Feather::HALF * .96f, i / 25.f), w = (x > -.02f ? 9 : 3) * MM;
        for (int e = -1; e <= 1; e += 2)
            p.push_back(V(x, sq_(x - Feather::X0) * Feather::BEND * .5f + (x > -.02f ? .1f : -1.2f) * MM, e * w));
    }
    return p;
}
// Laying a piece down until it lies still, on the whole table, before anything happens.
static m4 settle(const Take &T, Body b, Heap::More m, f3 x, quat q) {
    Heap W;
    b.x = x;
    b.q = q;
    b.free = true;
    W.add(std::move(b), std::move(m));
    W.floor = [](f3 p, float) {
        Heap::Floor f;
        f.d = p.y - Oak::height(p.x, p.z);
        return f;
    };
    W.floorTop = 1 * MM;
    W.every = [](float) { return 60; };
    W.run(0, 3);
    return W.poseAt(0, 3);
}
static Shard makeSpoon(uint8_t mat) {  // turned steel is easy, a spoon is not: two curved sheets that melt into each other
    Shard s;
    auto half = [](float x) {  // width along its length, x in mm from the tip of the bowl
        const float bowl = x < 56 ? 17.2f * std::pow(std::max(0.f, std::sin(PI * std::pow(sat(x / 56), .80f))), .62f) : 0;
        const float stem = mix(3.0f, 8.6f, step01(70, 172, x)) * (x > 172 ? std::sqrt(std::max(0.f, 1 - sq_((x - 172) / 8.6f))) : 1);
        return x < 40 ? bowl : smax(bowl, stem, 5.f);
    };
    auto sd = [half](f3 p) {
        const f3 q = p * 1000.f;
        const float x = q.x + 90, w = half(std::clamp(x, .01f, 180.5f));
        const float bowl = step01(66, 44, x), dish = 8.5f * bowl * (1 - sat(sq_((x - 27) / 30) + sq_(q.z / 18.5f))),
                    arch = 9.5f * step01(44, 78, x) * (1 - .82f * step01(82, 172, x));
        const float mid = arch - dish + 8.2f, th = mix(1.05f, 1.55f, step01(50, 80, x)) + .5f * step01(150, 172, x);
        const float slope = 1.f / std::sqrt(1 + sq_(dish > 0 ? .55f : .22f)), a = (std::fabs(q.y - mid) - th * .5f) * slope,
                    b = std::max(std::fabs(q.z) - w, std::max(-x, x - 180.6f)) * .8f;
        return smax(a, b, .8f) * MM;
    };
    CutResult r = carve(
        sd, [](f3) { return -1.f; }, mat, mat, V(-.094f, -.002f, -.021f), V(.094f, .022f, .021f), .42f * MM, 7900, 4 * MM,
        [](f3, int) { return V(0); });
    s.mesh = std::move(r.mesh);
    s.mass = r.mass;
    s.field = std::move(r.field);
    s.field.lo -= s.mass.c;
    for (auto &p : s.mesh.p) p -= s.mass.c;
    s.pts = farthest(s.mesh, 70);
    return s;
}
// A flake: a splinter of the wall with some of its glaze still on.
static Shard makeFlake(uint32_t seed, const Tone &T) {
    Rng R(seed);
    std::vector<std::pair<f3, float>> cut;
    for (int i = 0; i < 5; i++) {
        const float a = (i + R.f(-.3f, .3f)) * TAU / 5;
        cut.push_back({unit(V(std::cos(a), R.f(-.7f, .7f), std::sin(a))), R.f(1.3f, 3.2f)});
    }
    const f3 under = unit(V(R.g() * .3f, -1, R.g() * .3f));
    const float thick = R.f(.8f, 1.7f), o = seed * 3.7f;
    Shard s;
    auto shape = [&](bool shut) {
        return carve([](f3 p) { return p.y; },
            [&](f3 p) {
                const f3 q = p * 1000.f;
                float d = dot(q, under) - thick;
                for (auto &c : cut) d = std::max(d, dot(q, c.first) - c.second);
                d += .22f * noise(q * 1.1f + V(o)) + .08f * noise(q * 3.1f + V(o));
                if (shut) d = std::max({d, std::fabs(q.x) - 3.5f, std::fabs(q.z) - 3.5f, -q.y - 2.5f});
                return d * MM;
            },
            T.glaze, T.clay, V(-4, -3, -4) * MM, V(4, .5f, 4) * MM, .16f * MM, 2350, 3 * MM,
            [](f3 p, int k) { return k ? V(sat(-p.y / (2.5f * MM)), 0, 0) : V(.15f, 1, 1); }, [](f3) { return V(0, 1, 0); });
    };
    CutResult r = shape(false);
    s.mesh = std::move(r.mesh);
    s.mass = r.mass;
    for (auto &p : s.mesh.p) p -= s.mass.c;
    s.pts = farthest(s.mesh, 10);
    if (r.open) {  // the breaks can leave a wedge without an end. Then the box is the last of them
        s.mesh = shape(true).mesh;
        for (auto &p : s.mesh.p) p -= s.mass.c;
    }
    return s;
}
// A splinter of oak: split clean along the grain, torn off fibre by fibre at both ends.
static Shard makeChip(uint32_t seed, const Tone &T) {
    Rng R(seed);
    const float L = R.f(3.2f, 13), W = R.f(.42f, 1.5f), H_ = R.f(.22f, .70f), o = seed * 2.3f,
                bow = R.f(-.012f, .012f);  // half sizes in mm
    Shard s;
    CutResult r = carve(
        [&](f3 p) {
            const f3 q = p * 1000.f;
            const float u = q.x / L, y = q.y - bow * q.x * q.x,
                        comb = .20f * noise(V(q.x * .10f, y * 2.4f, q.z * 2.4f + o)) + .09f * noise(V(q.x * .3f + o, y * 6, q.z * 6));
            const float side =
                std::max(std::fabs(y) - H_ * (1 - .55f * u * u), std::fabs(q.z) - W * (1 - .70f * std::pow(std::fabs(u), 1.8f))) + comb;
            const float end = L * (.74f + .30f * noise(V(o, y * 2.1f, q.z * 2.1f)) + .12f * noise(V(o, y * 6.3f, q.z * 6.3f)));
            return std::max(side * .85f, (std::fabs(q.x) - end) * .35f) * MM;
        },
        [](f3) { return -1.f; }, T.split, T.split, V(-L * 1.12f, -2.4f, -2.4f) * MM, V(L * 1.12f, 2.4f, 2.4f) * MM, .15f * MM, 680, 4 * MM,
        [](f3, int) { return V(1, 0, 0); });
    s.mesh = std::move(r.mesh);
    s.mass = r.mass;
    for (auto &p : s.mesh.p) p -= s.mass.c;
    s.pts = farthest(s.mesh, 12);
    s.size = H_ * 2 * MM;
    return s;
}
void Take::bodies(const Tone &T) {
    Rng R(9);
    size_t dense = 0;
    for (int k = 0; k < int(shard.size()); k++) {
        const Shard &s = shard[k];
        const Ware &w = C.ware[s.ware];
        Body b;
        b.mass(s.mass);
        b.points(s.pts, k + 1);
        b.field = &s.field;
        b.mu = .38f;
        b.e = .16f;
        b.tag = 2;
        b.carry = [this, k](float t) { return carry(k, t); };
        const float most = std::clamp(
            2.7f * std::pow(16 * MM / b.rad, .45f), 1.6f, 3.6f);  // what is squeezed out like a cherry stone crumbles before it gets fast
        size_t go = w.path.size() - 2;
        for (size_t i = 0; i < go; i++)
            if (len(w.path[i][s.piece].v) > most * 1.5f) go = i;
        b.release = w.start + go * w.every;
        b.onRelease = [this, k, most](Body &q, float) {
            const float l = len(q.v), a = len(q.w);
            if (l > 1e-6f) q.v *= most * std::tanh(l / most) / l;
            if (a > 260) q.w *= 260 / a;
            Rng r(k * 7919u + dice * 104729u);  // what differs from take to take: two centimetres a second, less than anybody could measure
            q.v += r.dir() * .02f;
        };
        Heap::More m;
        m.family = s.ware;
        m.solid = true;
        m.from = w.start;
        m.most = most;
        m.fine = s.pts;
        spread(m.fine, m.face, m.nearest, s.mesh, 2.6f * MM);
        dense += m.fine.size();
        H.add(std::move(b), std::move(m));
    }
    for (int k = 0; k < 7; k++) {  // until its moment comes a vessel is one piece, and stands
        const Ware &w = C.ware[k];
        Heap::Rail r;
        const m4 at = w.place();
        r.pose = [at](float) { return at; };
        r.sd = [&w](f3 p) { return w.sd(p); };
        r.grad = [&w](f3 p) {
            f3 n;
            w.sd(p, &n);
            return n;
        };
        r.to = w.start;
        r.family = k;
        r.mu = .28f;
        H.rails.push_back(std::move(r));
    }
    {  // the feather: for the shards it is a thing that nothing can push aside
        Body b;
        Mass m;
        m.m = .020f;
        m.I = simd_diagonal_matrix(V(m.m * 1e-5f * 6, m.m * .0021f, m.m * .0021f));
        b.mass(m);
        b.points(quills(), 3);
        b.tag = 1;
        b.carry = [this](float t) { return feather(t); };
        b.release = 1e8f;
        Heap::More e;
        e.sd = [this](f3 q) { return Feather::sd(q, wide); };
        e.grad = [this](f3 q) { return sdfGrad([this](f3 a) { return Feather::sd(a, wide); }, q, .1f * MM); };
        e.solid = true;
        iFeather = H.add(std::move(b), std::move(e));
    }
    {
        Body b;
        Mass m;
        const f3 g = V(shell.L, shell.B, shell.B) * .5f;
        m.m = .060f;
        m.I = simd_diagonal_matrix(V(g.y * g.y + g.z * g.z, g.x * g.x + g.z * g.z, g.x * g.x + g.y * g.y) * (m.m / 5));
        b.mass(m);
        b.pts = {V(0)};
        b.on.assign(1, {});
        b.edge = {1};
        b.rad = shell.L * .5f;
        b.mu = .4f;
        b.e = .3f;
        b.tag = 1;
        Heap::More e;
        const Egg *egg = &shell;
        e.sd = [egg](f3 p) { return egg->sd(p); };
        e.grad = [egg](f3 p) { return egg->grad(p); };
        e.support = [egg](f3 d) {
            float lo = -egg->L * .5f, hi = egg->L * .5f;
            const float k = std::hypot(d.y, d.z);
            auto f = [&](float x) { return d.x * x + k * egg->r(x); };
            for (int i = 0; i < 40; i++) {
                const float a = lo + (hi - lo) * .382f, c = lo + (hi - lo) * .618f;
                f(a) < f(c) ? lo = a : hi = c;
            }
            const float x = (lo + hi) * .5f, r = egg->r(x);
            return k > 1e-7f ? V(x, d.y / k * r, d.z / k * r) : V(x, 0, 0);
        };
        e.solid = true;
        const m4 at =
            settle(*this, b, e, V(EGG_X, .0226f, .020f), simd_mul(axisAngle(V(0, 1, 0), EGG * DEG), axisAngle(V(1, 0, 0), 70 * DEG)));
        b.carry = [at](float) { return at; };
        b.release = oak.start - .002f;
        iEgg = H.add(std::move(b), std::move(e));
    }
    {
        spoon = makeSpoon(T.silver);
        Body b;
        b.mass(spoon.mass);
        b.points(spoon.pts, 4);
        b.field = &spoon.field;
        b.mu = .22f;
        b.e = .34f;
        b.tag = 1;
        Heap::More e;
        e.solid = true;
        const m4 at = settle(*this, b, e, V(.232f, .012f, .012f), axisAngle(V(0, 1, 0), -11 * DEG));
        b.carry = [at](float) { return at; };
        b.release = oak.start - .002f;
        iSpoon = H.add(std::move(b), std::move(e));
    }
    chipOf.assign(oak.n, -1);
    for (int k = 0; k < oak.n; k++) {  // splinters of the plank
        const Oak::Piece &p = oak.piece[k];
        if (p.leaves > 1e8f) continue;
        Body b;
        b.mass(p.mass);
        b.points(p.pts, 900 + k);
        b.field = &p.field;
        b.mu = .5f;
        b.e = .12f;
        b.drag = .8f;
        b.tag = 4;
        b.carry = [this, k](float t) { return oak.pose(k, t) * move(oak.piece[k].mass.c - oak.piece[k].c); };
        b.release = oak.start + p.leaves;
        b.onRelease = [](Body &q, float) {
            const float l = len(q.v), a = len(q.w);
            if (l > 3.2f) q.v *= 3.2f / l;
            if (a > 90) q.w *= 90 / a;
        };
        Heap::More m;
        m.solid = true;
        m.from = b.release;
        m.deep = 38 * MM;
        chipOf[k] = H.add(std::move(b), std::move(m));
    }
    fprintf(stderr, "shards touch with %zu points\n", dense);
    // Flakes jump off where the cracks ran, the more the harder it was hit.
    for (int i = 0; i < 12; i++) flake.push_back(makeFlake(300 + i, T));
    std::vector<int> first(8, 0);
    for (auto &s : shard) first[s.ware + 1]++;
    for (int k = 0; k < 7; k++) first[k + 1] += first[k];
    for (int n = 0; n < 520; n++) {
        const int k = n < 90 ? 6 : int(R.u() % 6);
        const Ware &w = C.ware[k];
        const Weld *q = nullptr;
        for (int go = 0; go < 200; go++) {
            q = &w.bond.w[R.u() % w.bond.w.size()];
            if (q->broke < 1) break;
        }
        if (!q || q->broke > 1) continue;
        const f3 at = w.bond.g[q->a].m.c + q->ra;  // in the vessel
        const int s = first[k] + w.of[q->a];
        const float born = w.start + q->broke + R.f(0, .0006f), sc = mix(.10f, .62f, std::pow(R.f(), 2.2f));
        f3 up;
        w.sd(at, &up);
        up = dir(w.place(), up);
        const f3 local = at - shard[s].mass.c;
        const quat turn = simd_quaternion(rot(R.dir(), R.f(0, 6)));
        Body b;
        b.mass(flake[n % 12].mass, sc);
        b.points(flake[n % 12].pts, 700 + n, sc);
        b.mu = .4f;
        b.e = .28f;
        b.drag = .5f * MM / (sc * 2.5f * MM);
        b.tag = 3;
        b.carry = [this, s, local, turn](float t) { return move(pt(carry(s, t), local)) * simd_matrix4x4(turn); };
        b.release = born;
        const uint32_t sd = R.u();
        b.onRelease = [sd, up](Body &q, float) {
            Rng r(sd);
            const float e = .35f - std::log(std::max(.02f, r.f())) * .85f;
            q.v = q.v * .8f + unit(up * r.g() + V(q.x.x, 0, q.x.z) * (r.f(.2f, 1.6f) / std::max(.01f, std::hypot(q.x.x, q.x.z))) +
                                   V(0, r.f(0, .9f), 0) + r.dir() * .7f) *
                                  e * 1.6f;
            q.w = r.dir() * r.f(20, 260);
        };
        Heap::More m;
        m.family = -2;
        flakes.push_back({n % 12, 0, sc, at});
        flakes.back().body = H.add(std::move(b), std::move(m));
    }
    // Where the oak tears, splinters jump off, thrown by the wood that snaps under them.
    const int shapes = int(flake.size());
    for (int i = 0; i < 12; i++) flake.push_back(makeChip(500 + i, T));
    std::vector<int> open;
    for (size_t i = 0; i < oak.bond.w.size(); i++) {
        const Weld &q = oak.bond.w[i];
        const f3 at = oak.bond.g[q.a].m.c + q.ra;
        if (q.broke < 1 && std::fabs(at.x) < .21f && at.y > -11 * MM && oak.of[q.a] >= 0) open.push_back(int(i));
    }
    for (int n = 0; n < 230 && !open.empty(); n++) {
        const Weld &q = oak.bond.w[open[R.u() % open.size()]];
        const int k = oak.of[q.a], shape = shapes + n % 12;
        const float born = oak.start + q.broke + R.f(0, .004f), sc = mix(.40f, 1.15f, std::pow(R.f(), 1.6f));
        const f3 at = oak.bond.g[q.a].m.c + q.ra + V(R.f(-12, 12), 2, R.f(-1.5f, 1.5f)) * MM, local = at - oak.piece[k].c;
        const quat turn = simd_quaternion(rot(unit(V(R.g() * .2f, 1, R.g() * .2f)), R.g() * .22f));
        Body b;
        b.mass(flake[shape].mass, sc);
        b.points(flake[shape].pts, 1700 + n, sc);
        b.mu = .5f;
        b.e = .22f;
        b.drag = .6f * 1.2f / (680 * flake[shape].size * sc);
        b.tag = 5;
        b.carry = [this, k, local, turn](float t) { return move(pt(oak.pose(k, t), local)) * simd_matrix4x4(turn); };
        b.release = born;
        const uint32_t sd = R.u();
        b.onRelease = [sd](Body &q, float) {
            Rng r(sd);
            const float e = .5f - std::log(std::max(.03f, r.f())) * .75f;
            q.v = V(0, .7f * std::max(0.f, q.v.y), 0) + (V(0, 1, 0) + V(r.g() * .35f, 0, r.g() * .55f)) * e;
            q.w = V(r.g() * 30, r.g() * 20, r.g() * 70);
        };
        Heap::More m;
        m.family = -2;
        m.deep = 14 * MM;
        flakes.push_back({shape, 0, sc, at});
        flakes.back().body = H.add(std::move(b), std::move(m));
    }
    // Powder: the glaze and clay that the cracks grind up.
    for (int n = 0; n < 5200; n++) {
        const int k = n < 900 ? 6 : int(R.u() % 6);
        const Ware &w = C.ware[k];
        const Weld *q = nullptr;
        for (int go = 0; go < 200; go++) {
            q = &w.bond.w[R.u() % w.bond.w.size()];
            if (q->broke < 1) break;
        }
        if (!q || q->broke > 1) continue;
        Mote g;
        const f3 at = w.bond.g[q->a].m.c + q->ra + R.dir() * 1.5f * MM;
        g.birth = w.start + q->broke + R.f(0, .001f);
        g.x = pt(carry(first[k] + w.of[q->a], g.birth), at - shard[first[k] + w.of[q->a]].mass.c);
        f3 up;
        w.sd(at, &up);
        const f3 out = V(g.x.x, 0, g.x.z) / std::max(.01f, std::hypot(g.x.x, g.x.z));
        g.v = (dir(w.place(), up) * R.g() * .7f + out * R.f(.2f, 1.8f) + V(0, R.f(-.1f, 1.0f), 0) + R.dir() * .5f) *
              (.3f - std::log(std::max(.02f, R.f())) * 1.0f);
        g.size = mix(.030f, .17f, std::pow(R.f(), 3.f)) * MM;
        g.tau = mix(.015f, .10f, sat(g.size / (.17f * MM)));
        motes.push_back(g);
    }
}
