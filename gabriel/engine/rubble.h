// GABRIEL · heaps. The laws of physics.h for many hundred pieces at once, on a floor that may move and break itself.
// Who could touch whom is asked rarely, who does touch is found on all cores, and the pushes are handed out one after the
// other, so the same take always ends the same way.
#pragma once
#include "physics.h"

namespace gab {
// More points on the surface of a mesh, none closer to another than `gap`, and which way the surface faces at each of them.
// nearest: which of the first ones lies closest to each.
inline void spread(std::vector<f3> &pts, std::vector<f3> &face, std::vector<int> &nearest, const Mesh &m, float gap, f3 off = V(0)) {
    const int own = int(pts.size());
    std::vector<float> best(own, 1e9f);
    face.resize(own);
    for (size_t v = 0; v < m.p.size(); v++)
        for (int i = 0; i < own; i++) {
            const float l = simd_length_squared(m.p[v] + off - pts[i]);
            if (l < best[i]) best[i] = l, face[i] = m.n[v];
        }
    f3 lo = V(1e9f), hi = V(-1e9f);
    for (f3 p : m.p) lo = simd_min(lo, p + off), hi = simd_max(hi, p + off);
    for (f3 p : pts) lo = simd_min(lo, p), hi = simd_max(hi, p);
    const int nx = int((hi.x - lo.x) / gap) + 3, ny = int((hi.y - lo.y) / gap) + 3, nz = int((hi.z - lo.z) / gap) + 3;
    std::vector<int> head(size_t(nx) * ny * nz, -1), next;
    auto cell = [&](f3 p) {
        const f3 q = (p - lo) / gap;
        return (long(q.z + 1) * ny + long(q.y + 1)) * nx + long(q.x + 1);
    };
    auto enter = [&](int i) {
        const long c = cell(pts[i]);
        next.push_back(head[c]);
        head[c] = i;
    };
    for (int i = 0; i < own; i++) enter(i);
    for (size_t v = 0; v < m.p.size(); v++) {
        const f3 p = m.p[v] + off;
        const long c = cell(p);
        bool lonely = true;
        for (int k = 0; k < 27 && lonely; k++)
            for (int i = head[c + ((k / 9 - 1) * ny + k / 3 % 3 - 1) * nx + k % 3 - 1]; i >= 0 && lonely; i = next[i])
                lonely = simd_length_squared(pts[i] - p) > gap * gap;
        if (lonely) pts.push_back(p), face.push_back(m.n[v]), enter(int(pts.size()) - 1);
    }
    nearest.resize(pts.size());
    for (size_t i = 0; i < pts.size(); i++) {
        float best = 1e9f;
        for (int k = 0; k < own; k++) {
            const float l = simd_length_squared(pts[i] - pts[k]);
            if (l < best) best = l, nearest[i] = k;
        }
    }
}
struct Heap {
    struct More {                     // what a piece in a heap knows beyond a single body
        int family = -1;              // pieces of one solid ignore each other until they have come apart; -2: ignores everybody at first
        std::function<float(f3)> sd;  // a closed form instead of a field
        std::function<f3(f3)> grad, support;
        bool solid = false;  // others can touch it
        simd_float3x3 R, W;  // turned how, and its willingness to turn, both in the world
        f3 dx = {0, 0, 0}, dq = {0, 0, 0};
        std::vector<int> with;  // who it rests against while it sleeps
        float busy = 0;         // it may not fall asleep before this moment
        float from = -1e9f;     // nobody can touch it before this moment
        float deep =
            0;  // it was part of the floor. Its points do not feel the floor until they have been above it, only what lies this deep below
        std::vector<char> out;
        std::function<void(Body &, float)> air;  // forces of the air, for what is light enough to feel them
        float most = 1e9f;                       // the same limit as `fastest`, for this piece alone
        std::vector<char>
            shy;  // rails that it is wedged into when it begins (say so with one entry): it does not feel them until they have come apart
        std::vector<f3> fine,
            face;  // where it can touch other pieces: its own points first, then many more in between; which way its surface faces there
        std::vector<int> nearest;  // for each of these, which of its own points speaks for it in the log
    };
    struct Rail {  // solids on rails: the feather, and every vessel that is still whole
        std::function<m4(float)> pose;
        std::function<float(f3)> sd;
        std::function<f3(f3)> grad;
        float rad = 0, from = -1e9f, to = 1e9f, mu = .3f, skin = 0;
        int family = -1;  // its own pieces do not feel it
        m4 now, inv, prev;
    };
    struct Floor {
        float d = 1;
        f3 n = {0, 1, 0}, v = {0, 0, 0};
        int piece = -1;
        float m = 0;  // how heavy the loose part of the floor is that has been touched; 0: it belongs to the house
    };
    std::vector<Body> b;
    std::vector<More> m;
    std::vector<Rail> rails;
    std::vector<Touch> log;  // other: -1 floor, -2 rail, else a body. For the floor, `piece` of the same line says which part of it
    std::vector<int> logPiece;
    std::function<Floor(f3, float)> floor;
    std::function<void(float)> before;  // told the time at the start of every step
    float floorTop = .3e-3f, g = 9.81f, h = 1 / 6000.f, t = 0, skin = .22e-3f;
    float calm = 1e9f;     // from here on friction inside the heap grows: the last small trembling is not worth a picture
    float fastest = 1e9f;  // what is squeezed harder than this between two things that do not give way would crumble
    static constexpr float PUSH = .22f;
    struct Key {
        f3 x;
        quat q;
    };
    std::vector<std::vector<Key>> film;
    std::vector<float> when;
    std::function<int(float)> every = [](float) { return 6; };  // ticks between two pictures, as a function of time

    struct C {
        int a, o, pt, piece;
        f3 ra, rb, n, p, ov, side;
        float depth, mu, ln, vn;
    };
    struct Spot {  // a point of one piece close to another piece
        int k;
        bool in = false;
        float given = 0;  // how deep it already was when the two met. That is taken back slowly, not with a bang
        f3 out = {0, 0,
            0};  // the way out, as the other piece sees it: where it came in. A thin shard has two sides, and the nearer one may be the wrong one
    };
    struct Near {
        int j;
        std::vector<Spot> pt;
    };
    std::vector<std::vector<Near>> near, was;
    std::vector<std::vector<C>> found;
    std::vector<C> cs;
    std::unordered_map<uint64_t, bool> apart;  // pairs that began as one
    int tick = 0;
    double spent = 0;

    int add(Body &&k, More &&e) {
        b.push_back(std::move(k));
        m.push_back(std::move(e));
        return int(b.size()) - 1;
    }
    float dist(int j, f3 l) const { return m[j].sd ? m[j].sd(l) : b[j].field->at(l); }
    f3 slope(int j, f3 l) const {
        if (m[j].grad) return m[j].grad(l);
        const Field &F = *b[j].field;
        const float e = F.h * .5f;
        return V(F.at(l + V(e, 0, 0)) - F.at(l - V(e, 0, 0)), F.at(l + V(0, e, 0)) - F.at(l - V(0, e, 0)),
            F.at(l + V(0, 0, e)) - F.at(l - V(0, 0, e)));
    }
    void turn(int i) {
        const Body &k = b[i];
        m[i].R = simd_matrix3x3(k.q);
        m[i].W = simd_mul(m[i].R, simd_mul(k.iI, simd_transpose(m[i].R)));
    }
    void wake(int i) {
        if (!b[i].asleep) return;
        std::vector<int> todo = {i};
        while (!todo.empty()) {  // whatever leaned on it has to look again whether it still stands
            const int k = todo.back();
            todo.pop_back();
            if (!b[k].asleep) continue;
            b[k].asleep = false;
            b[k].still = 0;
            for (int j : m[k].with)
                if (b[j].asleep) todo.push_back(j);
            m[k].with.clear();
        }
    }
    float weight(int i, f3 r, f3 n) const {
        if (!b[i].free || b[i].asleep) return 0;
        const f3 c = cross(r, n);
        return b[i].im + dot(c, simd_mul(m[i].W, c));
    }
    void push(int i, f3 r, f3 p) {
        m[i].dx += p * b[i].im;
        m[i].dq += simd_mul(m[i].W, cross(r, p));
    }
    void kick(int i, f3 r, f3 p) {
        b[i].v += p * b[i].im;
        b[i].w += simd_mul(m[i].W, cross(r, p));
    }
    static uint64_t key(int i, int j) { return uint64_t(std::min(i, j)) << 32 | uint32_t(std::max(i, j)); }

    // Every few ticks: which points could reach which piece before we ask again?
    void survey() {
        const int n = int(b.size());
        std::swap(near, was);
        was.resize(n);
        near.assign(n, {});
        std::vector<int> S;
        for (int j = 0; j < n; j++)
            if (m[j].solid) S.push_back(j);
        const float dt = 8 * h;
        parallel(n, [&](size_t I) {
            const int i = int(I);
            const Body &p = b[i];
            if (p.pts.empty() || t < m[i].from) return;
            for (int j : S) {
                const Body &q = b[j];
                if (i == j || t < m[j].from || (p.asleep && q.asleep) || (!p.free && !q.free)) continue;
                const float speed = len(p.v - q.v) + len(p.w) * p.rad + len(q.w) * q.rad, m_ = 1.0e-3f + speed * dt, r = p.rad + q.rad + m_;
                if (simd_length_squared(p.x - q.x) > r * r) continue;
                const simd_float3x3 A = simd_mul(simd_transpose(m[j].R), m[i].R);
                const f3 o = simd_mul(simd_transpose(m[j].R), p.x - q.x);
                Near N;
                N.j = j;
                const Field *F = q.field;
                const std::vector<f3> &P = spots(i);
                const Near *old = nullptr;
                size_t at = 0;
                for (auto &w : was[i])
                    if (w.j == j) old = &w;
                for (int k = 0; k < int(P.size()); k++) {
                    const f3 l = o + simd_mul(A, P[k]);
                    if (simd_length_squared(l) > sq_(q.rad + m_)) continue;
                    if (F) {
                        const f3 hi = F->lo + V(F->nx - 1.001f, F->ny - 1.001f, F->nz - 1.001f) * F->h,
                                 c = simd_clamp(l, F->lo + V(1e-6f), hi);
                        const float out = len(l - c);
                        if (out > m_ || F->at(c) + out * .5f > m_) continue;
                    }
                    while (old && at < old->pt.size() && old->pt[at].k < k) at++;
                    if (old && at < old->pt.size() && old->pt[at].k == k) N.pt.push_back(old->pt[at]);
                    else N.pt.push_back({k});
                }
                if (!N.pt.empty()) near[i].push_back(std::move(N));
            }
        });
        // what begins inside something else: has it come out?
        std::unordered_map<uint64_t, bool> close;
        for (int i = 0; i < n; i++)
            for (auto &N : near[i]) {
                if (!born(i, N.j)) continue;
                const uint64_t k = key(i, N.j);
                auto f = apart.find(k);
                if (f != apart.end() && f->second) continue;
                bool in = false;
                for (auto &q : N.pt) {
                    const f3 l = b[N.j].inv(b[i].x + b[i].rotv(spots(i)[q.k]) - b[N.j].x);
                    if (dist(N.j, l) < skin) {
                        in = true;
                        break;
                    }
                }
                bool &c = close[k];
                c = c || in;
            }
        for (auto &[k, in] : close) apart[k] = !in;
    }
    const std::vector<f3> &spots(int i) const { return m[i].fine.empty() ? b[i].pts : m[i].fine; }
    bool kin(int i, int j) const { return m[i].family >= 0 && m[i].family == m[j].family; }
    bool born(int i, int j) const { return m[i].family == -2 || m[j].family == -2; }
    // Eight touches hold a pair as well as eighty: the deepest, then always the one farthest from those that were taken.
    static void few(std::vector<C> &o, size_t from, const std::vector<float> &deep) {
        const size_t n = o.size() - from, most = 8;
        if (n <= most) return;
        size_t next = size_t(std::max_element(deep.begin(), deep.end()) - deep.begin());
        std::vector<float> far(n, 1e9f);
        std::vector<C> keep;
        while (keep.size() < most) {
            const C c = o[from + next];
            keep.push_back(c);
            float best = 0;
            for (size_t k = 0; k < n; k++) {
                far[k] = std::min(far[k], simd_length_squared(o[from + k].p - c.p));
                if (far[k] > best) best = far[k], next = k;
            }
            if (best <= 0) break;
        }
        o.resize(from);
        o.insert(o.end(), keep.begin(), keep.end());
    }

    void look(int i) {  // all touches of one piece at this moment
        Body &k = b[i];
        auto &o = found[i];
        o.clear();
        if (!k.free || k.asleep) return;
        const simd_float3x3 &R = m[i].R;
        if (k.x.y < k.rad + floorTop) {
            const bool part = m[i].deep > 0;
            if (part) m[i].out.resize(k.pts.size(), 0);
            auto touch = [&](f3 r, int j) {
                const f3 p = k.x + r;
                if (p.y > floorTop) {
                    if (part) m[i].out[j] = 1;
                    return;
                }
                Floor f = floor(p, t);
                if (part) {
                    if (f.d >= 0) m[i].out[j] = 1;
                    else if (!m[i].out[j]) f = Floor(), f.d = p.y + m[i].deep;
                }
                if (f.m > 0) f.v *= f.m * k.im / (1 + f.m * k.im);  // a light strip cannot throw a heavy thing as fast as it moves itself
                if (f.d < 0 && f.d > -15e-3f) o.push_back({i, -1, j, f.piece, r, V(0), f.n, p, f.v, V(0), -f.d, k.mu, 0, 0});
            };
            if (m[i].support) {  // something round: its lowest point, and the ones around it, should there be an edge or a gap below
                const simd_float3x3 I = simd_transpose(R);
                touch(simd_mul(R, m[i].support(simd_mul(I, V(0, -1, 0)))), 0);
                for (int e = 0; e < 16; e++) {
                    const float a = (e & 7) * TAU / 8, s = e < 8 ? .57f : .91f;
                    touch(simd_mul(R, m[i].support(simd_mul(I, V(std::cos(a) * s, -std::sqrt(1 - s * s), std::sin(a) * s)))), -1);
                }
            } else
                for (int j = 0; j < int(k.pts.size()); j++) touch(simd_mul(R, k.pts[j]), j);
        }
        const bool first = m[i].shy.size() == 1 && rails.size() > 1;
        if (first) m[i].shy.assign(rails.size(), 1);
        for (size_t e = 0; e < rails.size(); e++) {
            const Rail &r = rails[e];
            if (t < r.from || t >= r.to || (r.family >= 0 && r.family == m[i].family)) continue;
            if (r.rad > 0 ? simd_length_squared(r.now.columns[3].xyz - k.x) > sq_(r.rad + k.rad) : r.sd(pt(r.inv, k.x)) > k.rad) {
                if (!m[i].shy.empty()) m[i].shy[e] = 0;
                continue;
            }
            if (!m[i].shy.empty() && m[i].shy[e]) {
                float gap = 1e9f;
                for (f3 q : k.pts) gap = std::min(gap, r.sd(pt(r.inv, k.x + simd_mul(R, q))));
                if (gap < r.skin + .2e-3f) continue;
                m[i].shy[e] = 0;
            }
            for (int j = 0; j < int(k.pts.size()); j++) {
                const f3 a = simd_mul(R, k.pts[j]), p = k.x + a, q = pt(r.inv, p);
                const float d = r.sd(q) - r.skin;
                if (d < 0 && d > -4e-3f) {
                    const f3 n = unit(dir(r.now, r.grad ? r.grad(q) : sdfGrad(r.sd, q, 1e-4f)));
                    o.push_back({i, -2, j, -1, a, V(0), n, p, (p - pt(r.prev, q)) / h, V(0), -d, r.mu, 0, 0});
                }
            }
        }
        const std::vector<f3> &P = spots(i);
        std::vector<float> deep;
        for (auto &N : near[i]) {
            const int j = N.j;
            const Body &q = b[j];
            if (q.asleep && k.asleep) continue;
            if (born(i, j)) {
                auto f = apart.find(key(i, j));
                if (f == apart.end() || !f->second) continue;
            }
            const simd_float3x3 Q = simd_transpose(m[j].R);
            const size_t from = o.size();
            deep.clear();
            f3 way = V(0);  // a crumb whose middle is inside the other piece: all of it takes the same way out
            if (const f3 mid = simd_mul(Q, k.x - q.x); dist(j, mid) < 0) way = slope(j, mid);
            else if (m[i].solid && (k.field || m[i].sd))
                if (const f3 its = simd_mul(simd_transpose(R), q.x - k.x); dist(i, its) < 0) way = simd_mul(Q, simd_mul(R, -slope(i, its)));
            const float wl = len(way);
            for (Spot &c : N.pt) {
                const f3 r = simd_mul(R, P[c.k]), p = k.x + r, l = simd_mul(Q, p - q.x);
                const float d = dist(j, l) - skin;
                if (d >= 0) {
                    c.in = false;
                    continue;
                }
                f3 s = slope(j, l);
                const float sl = len(s);
                if (sl > 1e-7f) s /= sl;
                else if (c.in) s = c.out;
                else continue;
                if (!c.in) {
                    if (d <
                        -.5e-3f) {  // it was fast. The nearest way out is wrong if it leads through its own body, or to the side where only a tip of it is
                        const f3 w = simd_mul(m[j].R, s);
                        const float a = m[i].face.empty() ? 0 : dot(w, simd_mul(R, m[i].face[c.k]));
                        if (a > .5f || (a > -.5f && dot(w, r) > 0)) s = -s;
                    }
                    c.in = true, c.out = s, c.given = kin(i, j) || d < -.6e-3f ? -d : 0;
                } else if (dot(s, c.out) > .2f) c.out = s;
                if (wl > 1e-7f) c.out = way / wl;
                c.given = std::max(0.f, c.given - .05f * h);
                if (-d <= c.given) continue;
                o.push_back({i, j, m[i].nearest.empty() ? c.k : m[i].nearest[c.k], -1, r, p - q.x, simd_mul(m[j].R, c.out), p, V(0), V(0),
                    std::min(-d - c.given, .25e-3f), .32f, 0, 0});
                deep.push_back(-d);
            }
            few(o, from, deep);
        }
    }
    void solve(C &c) {
        const Body &A = b[c.a];
        const bool B = c.o >= 0;
        const f3 va = A.vp + cross(A.wp, c.ra), vb = B ? b[c.o].vp + cross(b[c.o].wp, c.rb) : c.ov, dv = va - vb;
        c.vn = dot(dv, c.n);
        c.side = dv - c.n * c.vn;
        if (c.vn < -.05f) {
            wake(c.a);
            if (B) wake(c.o);
        }
        const float wa = weight(c.a, c.ra, c.n), wb = B ? weight(c.o, c.rb, c.n) : 0;
        if (wa + wb <= 0) return;
        auto gone = [&] {
            f3 d = m[c.a].dx + cross(m[c.a].dq, c.ra);
            if (B) d -= m[c.o].dx + cross(m[c.o].dq, c.rb);
            return d;
        };
        const float left = std::min(c.depth - dot(gone(), c.n), (std::max(0.f, -c.vn) + PUSH) * h);
        if (left <= 0) return;
        const float l = left / (wa + wb);
        if (wa > 0) push(c.a, c.ra, c.n * l);
        if (wb > 0) push(c.o, c.rb, c.n * -l);
        c.ln += l;
        // hold sideways as far as friction allows
        f3 d = (A.x - A.xp) + cross(A.w, c.ra) * h + m[c.a].dx + cross(m[c.a].dq, c.ra);
        if (B) {
            const Body &Q = b[c.o];
            d -= (Q.x - Q.xp) + cross(Q.w, c.rb) * h + m[c.o].dx + cross(m[c.o].dq, c.rb);
        } else d -= c.ov * h;
        d -= c.n * dot(d, c.n);
        const float dl = len(d);
        if (dl < 1e-9f) return;
        const f3 tn = d / dl;
        const float wt = weight(c.a, c.ra, tn) + (B ? weight(c.o, c.rb, tn) : 0), lt = dl / wt;
        if (lt < c.mu * 1.25f * l) {
            if (wa > 0) push(c.a, c.ra, tn * -lt);
            if (wb > 0) push(c.o, c.rb, tn * lt);
        }
    }
    void note(const C &c) {
        Body &A = b[c.a];
        if (c.pt < 0 || c.ln <= 0) return;
        const float F = c.ln / (h * h);
        Body::On &o = A.on[c.pt];
        if (c.o >= 0 && o.t == t) {  // several touches that one point speaks for
            o.F = std::max(o.F, F);
            return;
        }
        const f3 u = A.at(c.ra) - (c.o == -1 ? c.ov : V(0)), tv = u - c.n * dot(u, c.n);
        auto line = [&](Touch k) {
            log.push_back(k);
            logPiece.push_back(c.piece);
        };
        if (t - o.t > 4 * h) {
            line({t, c.p, c.p, c.side, F, -c.vn, len(c.side), c.a, c.pt, c.o, true});
            o.p = c.p;
            o.F = F;
        } else {
            o.F = std::max(o.F, F);
            if (len(c.p - o.p) > .12e-3f) {
                line({t, o.p, c.p, tv, o.F, 0, len(tv), c.a, c.pt, c.o, false});
                o.p = c.p;
                o.F = F;
            }
        }
        o.t = t;
    }
    void carried(int i) {
        Body &k = b[i];
        const m4 a = k.carry(t);
        k.xp = k.x;
        k.qp = k.q;
        k.x = a.columns[3].xyz;
        k.q = simd_quaternion(a);
        k.v = k.vp = (k.x - k.xp) / h;
        k.w = k.wp = spin(k.q, k.qp, h);
    }
    void step() {
        t += h;
        tick++;
        if (before) before(t);
        for (auto &r : rails) {
            r.prev = r.now;
            r.now = r.pose(t);
            r.inv = simd_inverse(r.now);
        }
        parallel((b.size() + 31) / 32, [&](size_t c) {
            for (int i = int(c) * 32; i < std::min(int(b.size()), int(c + 1) * 32); i++) {
                Body &k = b[i];
                if (!k.free && t < k.release) {
                    carried(i);
                    turn(i);
                    continue;
                }
                if (!k.free) {
                    carried(i);
                    k.free = true;
                    if (k.onRelease) k.onRelease(k, t);
                    m[i].busy = std::max(m[i].busy, t + .02f);
                }
                k.xp = k.x;
                k.qp = k.q;
                k.vp = k.asleep ? V(0) : k.v;
                k.wp = k.asleep ? V(0) : k.w;
                if (k.asleep) continue;
                k.v.y -= g * h;
                if (k.drag > 0) k.v *= 1 - std::min(.5f, k.drag * len(k.v) * h);
                if (m[i].air) m[i].air(k, h);
                const float wl = len(k.w), top = .22f / h;
                if (wl > top) k.w *= top / wl;
                k.w += k.iIw(-cross(k.w, k.Iw(k.w))) * h;
                k.x += k.v * h;
                k.q = simd_normalize(simd_add(k.q, simd_mul(.5f * h, simd_mul(simd_quaternion(k.w.x, k.w.y, k.w.z, 0.f), k.q))));
                turn(i);
                m[i].dx = m[i].dq = V(0);
            }
        });
        if (tick % 8 == 1) survey();
        found.resize(b.size());
        parallel((b.size() + 7) / 8, [&](size_t c) {
            for (int i = int(c) * 8; i < std::min(int(b.size()), int(c + 1) * 8); i++) look(i);
        });
        cs.clear();
        for (auto &o : found) cs.insert(cs.end(), o.begin(), o.end());
        for (auto &c : cs) solve(c);
        for (size_t i = cs.size(); i-- > 0;) solve(cs[i]);  // back again: what lies on top hears from the floor
        for (size_t i = 0; i < b.size(); i++) {
            Body &k = b[i];
            if (!k.free || k.asleep) continue;
            const f3 a = m[i].dq;
            k.x += m[i].dx;
            k.q = simd_normalize(simd_add(k.q, simd_mul(.5f, simd_mul(simd_quaternion(a.x, a.y, a.z, 0.f), k.q))));
            k.v = (k.x - k.xp) / h;
            k.w = spin(k.q, k.qp, h);
        }
        std::vector<char> &G = held, &L = loose;
        G.assign(b.size(), 0);
        L.assign(b.size(), 0);
        for (auto &c : cs) {
            if (c.ln <= 0) continue;
            const bool B = c.o >= 0;
            const f3 u = b[c.a].at(c.ra) - (B ? b[c.o].at(c.rb) : c.ov);
            const float vn = dot(u, c.n);
            const f3 vt = u - c.n * vn;
            auto put = [&](f3 dv) {
                const float l = len(dv);
                if (l < 1e-12f) return;
                const f3 n = dv / l;
                const float w = weight(c.a, c.ra, n) + (B ? weight(c.o, c.rb, n) : 0);
                if (w <= 0) return;
                const f3 p = dv / w;
                if (b[c.a].free && !b[c.a].asleep) kick(c.a, c.ra, p);
                if (B && b[c.o].free && !b[c.o].asleep) kick(c.o, c.rb, -p);
            };
            const float tl = len(vt);
            if (tl > 1e-7f) {
                const float w = weight(c.a, c.ra, vt / tl) + (B ? weight(c.o, c.rb, vt / tl) : 0);
                put(vt * (-std::min(c.mu * c.ln / h * w, tl) / tl));
            }
            const float e = c.vn < -.06f ? b[c.a].e : 0, want = c.vn < 0 ? -e * c.vn : c.vn;
            if (c.vn < 0 || vn > want) put(c.n * (want - vn));
            note(c);
            G[c.a] = 1;
            if (B) G[c.o] = 1;
            if (B && !b[c.o].asleep && b[c.o].still < .03f) L[c.a] = 1;
            if (B && !b[c.a].asleep && b[c.a].still < .03f) L[c.o] = 1;
            if (c.o == -1 && simd_length_squared(c.ov) > 1e-5f) L[c.a] = 1;
        }
        for (size_t i = 0; i < b.size(); i++) {
            Body &k = b[i];
            if (!k.free || k.asleep) continue;
            if (G[i]) {
                const bool round = bool(m[i].support);
                const float late = round ? 1 : 1 + 14 * sat((t - calm) / .5f) + 90 * sat((t - calm - .7f) / .5f);
                k.w *= 1 - (round ? 3.f : 7.f) * late * h;
                k.v *= 1 - (round ? 1.2f : 2.5f) * late * h;
                const float l = len(k.v), top = std::min(fastest, m[i].most);
                if (l > top) k.v *= top / l;
            }
            const bool slow = len(k.v) < .012f && len(k.w) * std::min(k.rad, .02f) < .018f;
            k.still = slow && G[i] && t > m[i].busy ? k.still + h : 0;
            if (k.still > .08f && !L[i]) {
                k.asleep = true;
                k.v = k.w = V(0);
                m[i].with.clear();
            }
        }
        for (auto &c : cs)
            if (c.o >= 0 && c.ln > 0) {
                if (b[c.a].asleep) join(c.a, c.o);
                if (b[c.o].asleep) join(c.o, c.a);
            }
    }
    std::vector<char> held, loose;
    void join(int a, int o) {
        auto &w = m[a].with;
        if (std::find(w.begin(), w.end(), o) == w.end()) w.push_back(o);
    }
    void snap() {
        std::vector<Key> r;
        r.reserve(b.size());
        for (auto &k : b) r.push_back({k.x, k.q});
        film.push_back(std::move(r));
        when.push_back(t);
    }
    void run(float from, float to) {
        const double t0 = now();
        t = from;
        for (auto &r : rails) {
            r.now = r.prev = r.pose(t);
            r.inv = simd_inverse(r.now);
        }
        for (size_t i = 0; i < b.size(); i++) {
            if (!b[i].free && b[i].carry) {
                const m4 a = b[i].carry(t);
                b[i].x = a.columns[3].xyz;
                b[i].q = simd_quaternion(a);
            }
            turn(int(i));
        }
        snap();
        int last = 0;
        while (t < to) {
            step();
            if (tick - last >= every(t)) {
                snap();
                last = tick;
                bool done = true;
                for (auto &k : b) done = done && k.free && k.asleep;
                if (done) break;
            }
        }
        spent = now() - t0;
    }
    m4 poseAt(int i, float s) const {
        if (s <= when.front()) return pose(film.front()[i].q, film.front()[i].x);
        if (s >= when.back()) return pose(film.back()[i].q, film.back()[i].x);
        const size_t k = size_t(std::upper_bound(when.begin(), when.end(), s) - when.begin()) - 1;
        const float f = (s - when[k]) / (when[k + 1] - when[k]);
        const Key &a = film[k][i], &c = film[k + 1][i];
        return pose(simd_slerp(a.q, c.q, f), a.x + (c.x - a.x) * f);
    }
};
}  // namespace gab
