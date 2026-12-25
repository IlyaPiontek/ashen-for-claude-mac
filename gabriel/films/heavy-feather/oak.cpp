// The Heavy Feather · oak: strong along the fibres, thirty times weaker between them.
#include "oak.h"
#include <map>

float Oak::height(float x, float z) {  // flat where the plates stand, a little hollow and uneven elsewhere, as planks are
    const int pl = int(std::floor((z + TABLE_Z) / PLANK));
    const float zt = z + TABLE_Z, w = PLANK - 1.8f * MM, a = pl * PLANK + .9f * MM;
    return (.35f * std::cos(TAU * ((zt - a) / w - .5f) * .5f) + .18f * noise(V(x * 3.1f, pl * 7.3f, zt * 9))) * MM *
           step01(.105f, .17f, std::hypot(x, z));
}
float Oak::sd(f3 p) const {
    const float a = (z1 - z0) * .5f - .9f * MM, R = 1.6f * MM, H = height(p.x, std::clamp(p.z, z0 + R, z1 - R)), b = (H + OAK_T) * .5f;
    const float side = sdBox2(p.z - (z0 + z1) * .5f, p.y - (H - OAK_T) * .5f, a - R, b - R) - R;
    return std::max(side, std::fabs(p.x) - OAK_X);
}
static Stuff oakStuff(f3 n) {  // an old, dry board: between the fibres about half of what a handbook gives for sound oak
    const float c = sq_(sq_(n.x));
    return {680, mix(1.0e9f, 12e9f, c), mix(3.0f * 1e6f, 92e6f, c), mix(5.5f * 1e6f, 60e6f, c), mix(11e6f, 55e6f, c)};
}
void Oak::lay() {
    z0 = -TABLE_Z;
    z1 = PLANK - TABLE_Z;
    Rng R(77);
    struct Job {
        std::vector<int> id;
        int parent, kid;
    };
    std::vector<f3> p(90000);
    for (auto &q : p) q = V(R.f(-OAK_X, OAK_X), R.f(-OAK_T, .2f * MM), R.f(z0 + .9f * MM, z1 - .9f * MM));
    std::vector<Job> todo(1);
    for (int i = 0; i < int(p.size()); i++) todo[0].id.push_back(i);
    todo[0].parent = -1;
    int grains = 0;
    while (!todo.empty()) {
        Job j = std::move(todo.back());
        todo.pop_back();
        f3 lo = V(1e9f), hi = V(-1e9f), c = V(0);
        for (int i : j.id) lo = simd_min(lo, p[i]), hi = simd_max(hi, p[i]), c += p[i];
        c /= float(j.id.size());
        const f3 d = hi - lo;
        const float far = std::min(1.f, std::fabs(c.z) / .055f), tz = mix(8.5f, 17, far) * MM, ty = 7.6f * MM,
                    tx = mix(74, 120, std::min(1.f, std::fabs(c.x) / .3f)) * MM;
        const float rz = d.z / tz, ry = d.y / ty, rx = d.x / tx;
        auto link = [&](int k) { (j.parent < 0 ? cracks.root : cracks.cut[j.parent].kid[j.kid]) = k; };
        bool done = std::max({rz, ry, rx}) < 1.45f || j.id.size() < 40;
        for (int go = 0; go < 8 && !done; go++) {
            Cracks::Cut q;
            q.seed = R.u() >> 8;
            q.o = c + V(R.f(-.14f, .14f) * d.x, R.f(-.12f, .12f) * d.y, R.f(-.16f, .16f) * d.z);
            if (rz > 1.45f && (rz > ry * .8f || d.z > .03f)) {  // long splits first: they have the whole length of the plank to run
                q.kind = Cracks::ALONG;
                q.n = unit(V(R.g() * .010f, R.g() * .16f, 1));
                q.t = V(1, 0, 0);
                q.bend = R.g() * .012f;
            } else if (ry > 1.45f) {
                q.kind = Cracks::ALONG;
                q.n = unit(V(R.g() * .012f, 1, R.g() * .22f));
                q.t = V(1, 0, 0);
            } else {
                q.kind = Cracks::ACROSS;
                q.n = unit(V(1, R.g() * .10f, R.g() * .10f));
                q.t = V(0, 0, 1);
            }
            Job s[2];
            for (int i : j.id) s[cracks.side(q, p[i]) > 0].id.push_back(i);
            if (std::min(s[0].id.size(), s[1].id.size()) < std::max<size_t>(14, j.id.size() / 7)) continue;
            const int me = int(cracks.cut.size());
            link(me);
            cracks.cut.push_back(q);
            for (int k = 0; k < 2; k++) s[k].parent = me, s[k].kid = k, todo.push_back(std::move(s[k]));
            goto next;
        }
        link(~grains++);
    next:;
    }
    cracks.grains = grains;
}
Fall Oak::strike(const Fall &in, uint32_t seed) {
    Bonded &B = bond;
    B.build([&](f3 p) { return sd(p); }, [&](f3 p) { return cracks.grain(p); }, cracks.grains, V(-OAK_X, -OAK_T - 1 * MM, z0),
        V(OAK_X, 1 * MM, z1), 1.9f * MM, V(30, 8.5f, 8.5f) * MM, oakStuff, 1.1e-6f);
    B.flaws(seed, 7);
    {  // Growth rings and rays give a board a few weak planes that run right through it. Those part first; what lies between them holds on.
        std::vector<int> up(cracks.cut.size(), -1), deep(cracks.cut.size(), 0), leaf(cracks.grains, -1);
        for (size_t k = 0; k < cracks.cut.size(); k++)
            for (int c : cracks.cut[k].kid) c < 0 ? (void)(leaf[~c] = int(k)) : (void)(up[c] = int(k));
        for (size_t k = 0; k < up.size(); k++)
            for (int c = up[k]; c >= 0; c = up[c]) deep[k]++;
        for (auto &q : B.w) {
            int a = leaf[q.a], b = leaf[q.b];
            while (a != b) (deep[a] >= deep[b] ? a : b) = up[deep[a] >= deep[b] ? a : b];
            const float s = mix(.75f, 1.35f, step01(2.5f, 6.5f, float(deep[a])));
            q.pull *= s;
            q.shear *= s;
        }
    }
    B.Gc = 300;
    B.weigh = 9.81f;
    B.slip = .8e-3f;
    Rng R(seed + 1);
    for (auto &g : B.g) {
        if (g.m.m <= 0) continue;
        const int i = int(&g - B.g.data());
        const f3 low = V(0, g.lo.y - g.m.c.y, 0);
        const float x = std::fabs(g.m.c.x);
        for (int k = -1; k <= 1; k += 2) B.foot.push_back({i, low + V(k * .3f * (g.hi.x - g.lo.x), 0, 0), 4e5f, 24 * MM});
        if (x > .30f && g.lo.y < -OAK_T + 3 * MM) {  // the bearer it lies on, and the screw that holds it there
            B.foot.push_back({i, low, 3e6f});
            if (x > .34f && x < .38f) B.foot.push_back({i, low, 8e5f, 0, true});
        }
    }
    const f3 d = line(), e = V(-d.z, 0, d.x), c = d * in.x + V(0, in.y, 0);
    const int N = 90;
    for (int k = 0; k < N; k++) {  // the rubble under the feather spreads the load
        const float a = R.f(0, TAU), r = std::sqrt(R.f());
        f3 p = d * (in.x + r * std::cos(a) * .035f) + e * (r * std::sin(a) * .008f);
        p.y = height(p.x, p.z) - 1 * MM;
        const int i = B.into[cracks.grain(p)];
        if (B.g[i].m.m > 0) B.press.push_back({i, p - B.g[i].x, 5.5e6f / N, p - c, V(0, -1, 0), R.f(0, 1.2f) * MM, 6});
    }
    B.load.kg = WEIGHT;
    B.load.heft = HEFT;
    B.load.rub = .3f;
    B.load.axis = cross(d, V(0, 1, 0));
    B.load.v = d * in.u + V(0, in.v, 0);
    B.load.spin = in.w;
    B.prepare(.30f, 1.0e-6f);
    constexpr float RUB = .70f, T = .190f, UNDER = .85f,
                    BESIDE = .20f;  // how much of their bend the fibres keep, under the feather and next to it
    float next = 0, turned = 1e9f;
    int total = 0;
    std::vector<std::vector<Bonded::Grain>> film;
    while (B.t < T) {
        if (B.t >= next) film.push_back(B.g), load.push_back(V(dot(B.load.x, d), B.load.x.y, B.load.turn)), next += every;
        if (turned > 1 && B.load.v.y >= 0) {  // the lowest point
            turned = B.t;
            const f3 m = c + d * dot(B.load.x, d);
            B.set([&](f3 p) { return mix(UNDER, BESIDE, step01(1, 1.8f, std::hypot(dot(p - m, d) / .080f, dot(p - m, e) / .014f))); });
        }
        // There it stays. The strips are wedged into each other, and friction between them holds whatever weighs more than the wood can lift.
        const float s = sat((B.t - turned) / .002f), end = sat((B.t - T + .040f) / .030f);
        B.calm = 14 + 300 * end;
        B.load.dry = RUB * s;
        B.load.calm = 200 * end;
        total += B.step();
    }
    // Pieces: what still holds together, but no longer than a span that bends too little to see
    std::map<std::pair<int, int>, float> hold;
    for (auto &q : B.w)
        if (q.broke > B.t) hold[{q.a, q.b}] += q.area;
    std::vector<std::pair<float, std::pair<int, int>>> order;
    for (auto &h : hold) order.push_back({-h.second, h.first});
    std::sort(order.begin(), order.end());
    std::vector<int> up(B.g.size());
    std::iota(up.begin(), up.end(), 0);
    std::vector<f2> span(B.g.size());
    for (size_t k = 0; k < up.size(); k++) span[k] = simd_make_float2(B.g[k].lo.x, B.g[k].hi.x);
    std::function<int(int)> top = [&](int k) { return up[k] == k ? k : up[k] = top(up[k]); };
    for (auto &q : order) {
        const int a = top(q.second.first), b = top(q.second.second);
        const float l = std::min(span[a].x, span[b].x), h = std::max(span[a].y, span[b].y);
        if (a == b || h - l > .185f || B.g[a].fixed != B.g[b].fixed) continue;
        up[a] = b;
        span[b] = simd_make_float2(l, h);
    }
    std::vector<int> name(B.g.size(), -1);
    of.assign(B.g.size(), -1);
    n = 0;
    for (size_t k = 0; k < of.size(); k++) {
        if (B.g[B.into[k]].m.m <= 0) continue;
        const int r = top(B.into[k]);
        if (name[r] < 0) name[r] = n++;
        of[k] = name[r];
    }
    for (auto &f : film) path.push_back(Bonded::flight(f, of, n));
    // What holds on to nothing any more and has jumped up is not plank any longer: it leaves the floor and flies.
    piece.assign(n, {});
    {
        std::vector<int> on(B.g.size());
        std::iota(on.begin(), on.end(), 0);
        std::function<int(int)> root = [&](int k) { return on[k] == k ? k : on[k] = root(on[k]); };
        for (auto &q : B.w)
            if (q.broke > B.t) on[root(q.a)] = root(q.b);
        std::vector<f3> lo(B.g.size(), V(1e9f)), hi(B.g.size(), V(-1e9f));
        std::vector<float> last(B.g.size(), 0);
        for (size_t k = 0; k < B.g.size(); k++)
            if (B.g[k].m.m > 0)
                lo[root(int(k))] = simd_min(lo[root(int(k))], B.g[k].lo), hi[root(int(k))] = simd_max(hi[root(int(k))], B.g[k].hi);
        for (auto &q : B.w)
            if (q.broke < 1 && root(q.a) != root(q.b))
                for (int g : {q.a, q.b}) last[root(g)] = std::max(last[root(g)], q.broke);
        int fly = 0;
        for (size_t k = 0; k < of.size(); k++) {
            if (of[k] < 0 || piece[of[k]].leaves < 1e8f) continue;
            const int r = root(B.into[k]), p = of[k];
            if (hi[r].x - lo[r].x > .17f || std::max(-lo[r].x, hi[r].x) > .34f) continue;
            for (size_t f = size_t(last[r] / every) + 1; f < path.size(); f++)
                if (path[f][p].x.y - path[f][p].c.y > 2 * MM && path[f][p].v.y > .25f) {
                    piece[p].leaves = f * every;
                    fly++;
                    break;
                }
        }
        fprintf(stderr, "oak: %d splinters fly off\n", fly);
    }
    torn = total;
    turnAt = turned;
    for (auto &q : B.w)
        if (q.broke < 1 && q.give == 0 && len(B.g[q.a].x - B.g[q.a].m.c - B.g[q.b].x + B.g[q.b].m.c) > .15f * MM)
            longest = std::max(longest, std::fabs((B.g[q.a].m.c + q.ra).x));
    const Fall out = {
        in.t + B.t, in.x + dot(B.load.x, d), in.y + B.load.x.y, in.a + B.load.turn, dot(B.load.v, d), B.load.v.y, B.load.spin};
    fprintf(stderr,
        "oak: %d cells, %zu welds, step %.2f µs · %d welds broke, split reaches %.0f mm from the middle · %d pieces · peak %.1f kN · "
        "feather comes at %.2f m/s, is at its lowest after %.0f ms, %.1f mm down, and rests at %.1f mm\n",
        cracks.grains, B.w.size(), B.dt * 1e6f, total, longest * 1e3f, n, B.peak * 1e-3, -in.v, turned * 1e3f,
        -load[size_t(std::min(T, turned) / every)].y * 1e3f, -B.load.x.y * 1e3f);
    return out;
}
static Mesh fibre(uint32_t seed, uint8_t mat) {  // a bundle of fibres, torn off at one end and ragged at the other
    Mesh m;
    m.name = "fibre";
    m.mat = mat;
    Rng R(seed);
    const float L = R.f(9, 26) * MM;
    const int n = 2 + int(R.u() % 3);
    for (int k = 0; k < n; k++) {
        const float l = L * (k ? R.f(.45f, .95f) : 1), w = R.f(.20f, .62f) * MM, away = R.f(.02f, .13f);
        const f3 off = k ? V(0, R.g() * .45f, R.g() * .45f) * MM : V(0);
        std::vector<f3> p;
        for (int i = 0; i <= 12; i++) {
            const float u = i / 12.f;
            p.push_back(off + V(u * l, noise(V(u * 2.2f, seed, 1 + k)) * u * u * l * away * 1.4f,
                                  noise(V(u * 2.2f, seed, 7 + k)) * u * u * l * away * 1.4f));
        }
        tube(
            m, ident(), p, [&](float u) { return w * (1 - .92f * std::pow(u, 1.3f)) * (1 + .25f * noise(V(u * 7, seed, 3 + k))); }, 6,
            R.f(.35f, .8f));
    }
    for (auto &a : m.a) a = V(1, 0, 0);
    return m;
}
void Oak::cut(const Mats &m, const Tone &t) {
    const Bonded &B = bond;
    std::vector<f3> lo(n, V(1e9f)), hi(n, V(-1e9f));
    for (size_t k = 0; k < of.size(); k++)
        if (of[k] >= 0 && B.g[k].m.m > 0) lo[of[k]] = simd_min(lo[of[k]], B.g[k].lo), hi[of[k]] = simd_max(hi[of[k]], B.g[k].hi);
    const float vox = .55f * MM;
    parallel(n, [&](size_t g) {
        auto attr = [&](f3 p, int k) { return k ? V(sat(-sd(p) / (4 * MM)), 0, 0) : V(0); };
        auto normal = [&](f3 p) { return unit(sdfGrad([&](f3 q) { return sd(q); }, p, .1f * MM)); };
        auto shape = [&](float more) {
            const f3 mid = (lo[g] + hi[g]) * .5f, e = V(4 * MM) + V(more, more * .2f, more * .2f);
            const Cracks C = cracks.near(mid, len(hi[g] - lo[g]) * .5f + 6 * MM + 1.1f * more, of, int(g));
            return carve([&](f3 p) { return sd(p); }, [&](f3 p) { return C.border(p, of, int(g), 5 * MM); }, m.oak, t.split, lo[g] - e,
                hi[g] + e, vox, 680, 5 * MM, attr, normal);
        };
        CutResult r = shape(0);
        piece[g].c = path[0][g].c;
        if (piece[g].leaves < 1e8f) {
            piece[g].mass = r.mass;
            piece[g].field = std::move(r.field);
            piece[g].field.lo -= r.mass.c;
            piece[g].pts = farthest(r.mesh, 40);
            for (auto &q : piece[g].pts) q -= r.mass.c;
        }
        for (float more = 12 * MM; r.open && more < .2f; more *= 2)
            r = shape(more);  // where two splits meet at a flat angle, a splinter runs out thinner than its grains
        if (r.open) fprintf(stderr, "piece %d of the oak sticks out of its box\n", int(g));
        piece[g].mesh = std::move(r.mesh);
        piece[g].mesh.name = "oak";
        for (auto &p : piece[g].mesh.p) p -= piece[g].c;
    });
    mw = int(2 * OAK_X / MM);
    mh = int((z1 - z0) / MM);
    map.assign(size_t(mw) * mh, -1);
    below = map;
    depth.assign(map.size(), 31 * MM);
    parallel(mh, [&](size_t z) {
        for (int x = 0; x < mw; x++) {
            f3 p = V(-OAK_X + (x + .5f) * MM, -.6f * MM, z0 + (z + .5f) * MM);
            const int top = of[cracks.grain(p)];
            map[z * mw + x] = int16_t(top);
            if (top < 0 || piece[top].leaves > 1e8f) continue;
            for (; p.y > -OAK_T; p.y -= 1 * MM) {
                const int k = of[cracks.grain(p)];
                if (k < 0 || piece[k].leaves < 1e8f) continue;
                below[z * mw + x] = int16_t(k);
                depth[z * mw + x] = -p.y;
                break;
            }
        }
    });
    // Fibres that tore instead of parting stand out of the broken faces, combed along the grain.
    Rng R(5);
    for (auto &q : B.w) {
        if (q.broke > 1) continue;
        const f3 at = B.g[q.a].m.c + q.ra, d = (B.g[q.a].x - B.g[q.a].m.c) - (B.g[q.b].x - B.g[q.b].m.c);
        const float open = len(d);
        if (open < .5f * MM || at.y < -16 * MM || !R.chance(.62f)) continue;
        const int side = R.chance(.5f), g = side ? q.b : q.a;
        const f3 out = q.n * (side ? -1.f : 1.f);
        const float along = std::fabs(q.n.x) > .5f ? (out.x > 0 ? 1 : -1) : (R.chance(.5f) ? 1 : -1);
        const f3 dir_ = unit(V(along, 0, 0) + out * R.f(.02f, .30f) + V(0, R.f(-.03f, .07f), 0));
        const f3 up = unit(cross(cross(dir_, V(0, 1, 0)), dir_));
        m4 M = ident();
        M.columns[0] = simd_make_float4(dir_, 0);
        M.columns[1] = simd_make_float4(up, 0);
        M.columns[2] = simd_make_float4(cross(dir_, up), 0);
        M.columns[3] = simd_make_float4(
            at - out * .4f * MM + V(R.f(-3, 3), std::min(0.f, R.f(-3, 3) + at.y > -1.5f * MM ? -1.5f : 0.f), 0) * MM - piece[of[g]].c, 1);
        sliver.push_back({of[g], M, std::min(1.f, .25f + open / (9 * MM)) * R.f(.45f, 1.15f), int(R.u() & 7)});
    }
    std::vector<Mesh> shape;
    for (uint32_t i = 0; i < 8; i++) shape.push_back(fibre(610 + i, t.split));
    for (auto &q : sliver) piece[q.piece].mesh.add(shape[q.kind], q.at * scale(q.size));
    fprintf(stderr, "oak: %zu fibres stand out of the break\n", sliver.size());
}
m4 Oak::pose(int k, float t) const {
    const float u = std::clamp((t - start) / every, 0.f, float(path.size()) - 1.001f);
    const size_t i = size_t(u);
    const float f = u - i;
    const Bonded::Flight &a = path[i][k], &b = path[i + 1][k];
    const f3 x = mix(a.x, b.x, f), w = mix(a.turn, b.turn, f);
    const float l = len(w);
    return gab::pose(l > 1e-9f ? axisAngle(w, l) : simd_quaternion(0.f, 0.f, 0.f, 1.f), x);
}
void Oak::at(float t) {
    if (t == now_) return;
    now_ = t;
    P.resize(n), Q.resize(n), pv.resize(n), pw.resize(n);
    for (int k = 0; k < n; k++) {
        P[k] = pose(k, t);
        Q[k] = simd_inverse(P[k]);
        const m4 o = pose(k, t - 1e-4f);
        pv[k] = (P[k].columns[3].xyz - o.columns[3].xyz) / 1e-4f;
        const float l = len(pv[k]);
        if (l > 1e-6f) pv[k] *= 1.5f * std::tanh(l / 1.5f) / l;
        pw[k] = spin(simd_quaternion(P[k]), simd_quaternion(o), 1e-4f);
    }
}
Heap::Floor Oak::floor(f3 p) const {
    Heap::Floor f;
    auto look = [&](f3 q, float &deep) {
        const int x = int((q.x + OAK_X) / MM), z = int(std::floor((q.z - z0) / MM));
        deep = 0;
        if (x < 0 || x >= mw || z < 0 || z >= mh) return -1;
        const size_t i = size_t(z) * mw + x;
        const int k = map[i];
        if (k < 0 || now_ < start + piece[k].leaves) return k;
        deep = depth[i];
        return below[i] < 0 ? -2 : int(below[i]);
    };
    auto bump = [&](f3 q, float deep) {
        const float e = 1 * MM, y = height(q.x, q.z);
        f.n = unit(V(-(height(q.x + e, q.z) - y) / e, 1, -(height(q.x, q.z + e) - y) / e));
        f.d = (q.y - y + deep) * f.n.y;
    };
    if (p.x < -1.15f || p.x > 1.25f || p.z > 4 * PLANK - TABLE_Z || p.z < -6 * PLANK - TABLE_Z) {  // over the edge
        f.d = p.y + .73f;
        return f;
    }
    if (p.y < -28 * MM) {  // it has fallen through the crack
        f.d = p.y + (p.y < -.06f ? .73f : 38 * MM);
        return f;
    }
    float deep = 0;
    int k = look(p, deep);
    for (int go = 0; go < 3 && k > -2; go++) {
        if (k < 0) {
            bump(p, 0);
            return f;
        }
        const f3 q = pt(Q[k], p) + piece[k].c;
        const int j = look(q, deep);
        if (j == k) {
            bump(q, deep);
            f.n = dir(P[k], f.n);
            f.piece = k;
            f.v = pv[k] + cross(pw[k], p - P[k].columns[3].xyz);
            f.m = .030f;             // a torn strip with what still hangs on it
            if (f.d < -2.2f * MM) {  // too deep to have been pressed in: it stands in a crack, and the wall is next to it
                float best = 8 * MM;
                f3 n = f.n;
                for (int a = 0; a < 12; a++) {
                    const f3 o = V(std::cos(a * TAU / 12), 0, std::sin(a * TAU / 12));
                    for (float r = .7f * MM; r < best; r += .7f * MM) {
                        const f3 w = p + o * r;
                        float dd = 0;
                        int kk = look(w, dd);
                        if (kk >= 0) kk = look(pt(Q[kk], w) + piece[kk].c, dd);
                        if (kk == -2 || (kk >= 0 && w.y - (P[kk].columns[3].y - piece[kk].c.y) - height(w.x, w.z) + dd > 0)) {
                            best = r, n = o;
                            break;
                        }
                    }
                }
                if (best < 8 * MM) f.n = n, f.d = -std::min(best, 1.2f * MM);
            }
            return f;
        }
        k = j;
    }
    f.d = p.y + 31 * MM;  // it has found the crack
    return f;
}
