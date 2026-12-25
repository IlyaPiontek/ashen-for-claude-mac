// GABRIEL · cause and effect.
// Rigid bodies are solved in very small steps (extended position based dynamics, Müller et al. 2020). Every touch is
// written to one log: where, when, how hard, in which direction. Nothing downstream invents an effect: the scratch in
// the wood, the powder next to it and the sound of it are all read from the same line of that log.
#pragma once
#include "fracture.h"
#include <unordered_map>

namespace gab {
struct Touch {
    float t;
    f3 a, b, side;  // a to b is the path of the contact point, side the sideways velocity it arrived with
    float force, vn, vt;
    int body, point, other;  // other: -1 ground, -2 kinematic, else a body
    bool hit;
};

struct Body {
    f3 x = {0, 0, 0}, v = {0, 0, 0}, w = {0, 0, 0};
    quat q = simd_quaternion(0.f, 0.f, 0.f, 1.f);
    float im = 1, rad = 0, mu = .34f, e = .22f, release = 0, drag = 0;
    simd_float3x3 I, iI;
    std::vector<f3> pts;
    std::vector<float> edge;
    const Field *field = nullptr;
    std::function<m4(float)> carry;
    std::function<void(Body &, float)> onRelease;
    bool free = false, asleep = false;
    float still = 0;
    int tag = 0;
    bool touched = false;
    f3 xp = {0, 0, 0}, vp = {0, 0, 0}, wp = {0, 0, 0};
    quat qp = simd_quaternion(0.f, 0.f, 0.f, 1.f);
    struct On {
        float t = -1;
        f3 p;
        float F = 0;
    };
    std::vector<On> on;
    void mass(const Mass &m, float scale = 1) {
        im = 1 / (m.m * scale * scale * scale);
        float k = std::pow(scale, 5.f);
        I = simd_mul(k, m.I);
        float u = (I.columns[0].x + I.columns[1].y + I.columns[2].z) / 3;  // a flake's inertia is ~1e-14: its determinant would underflow
        iI = simd_mul(1 / u, simd_inverse(simd_mul(1 / u, I)));
    }
    void points(const std::vector<f3> &p, uint32_t seed, float scale = 1) {
        Rng r(seed);
        pts = p;
        rad = 0;
        edge.clear();
        for (auto &k : pts) {
            k *= scale;
            rad = std::max(rad, len(k));
            edge.push_back(std::tan(r.f(32, 62) * DEG));
        }
        on.assign(pts.size(), On());
    }
    f3 rotv(f3 a) const { return simd_act(q, a); }
    f3 inv(f3 a) const { return simd_act(simd_inverse(q), a); }
    f3 iIw(f3 a) const { return rotv(simd_mul(iI, inv(a))); }
    f3 Iw(f3 a) const { return rotv(simd_mul(I, inv(a))); }
    f3 at(f3 r) const { return v + cross(w, r); }
    void push(f3 r, f3 p) {
        x += p * im;
        f3 a = iIw(cross(r, p));
        q = simd_normalize(simd_add(q, simd_mul(.5f, simd_mul(simd_quaternion(a.x, a.y, a.z, 0.f), q))));
    }
    void kick(f3 r, f3 p) {
        v += p * im;
        w += iIw(cross(r, p));
    }
};
// A solid that moves on rails: the handle in the hand.
struct Rail {
    std::function<m4(float)> pose;
    std::function<float(f3)> sd;
    float rad = 0;
    float mu = .3f, e = .2f;
    m4 now, inv, prev;
};

inline f3 spin(quat to, quat from, float dt) {
    quat d = simd_mul(to, simd_inverse(from));
    return d.vector.xyz * ((d.vector.w < 0 ? -2.f : 2.f) / dt);
}

struct World {
    std::vector<Body> b;
    std::vector<Rail> rails;
    std::vector<Touch> log;
    float g = 9.81f, h = 1 / 6000.f, t = 0;
    int round = -1;
    static constexpr float PUSH = .22f;  // round: index of the one body with a closed-form shape
    std::function<float(f3)> roundSd;
    std::function<f3(f3)> roundGrad;
    std::function<f3(f3)> roundSupport;
    std::function<float(float)> pit = [](float) { return 0.f; };  // how deep the round body sits at a distance from the blow
    float roll = .010f, reach = .03f;                             // rolling resistance; bounding radius of the round body
    int every = 6;
    struct Key {
        f3 x;
        quat q;
    };
    std::vector<std::vector<Key>> film;
    float filmDt = 0;
    struct C {
        int a, o;
        f3 ra, rb, n;
        float ln, vn;
        int pt;
        f3 p, side;
    };
    std::vector<C> cs;
    std::vector<std::pair<int, int>> pairs;
    std::unordered_map<uint64_t, int> fused;
    int tick = 0;

    float weight(const Body &k, f3 r, f3 n) const {
        if (!k.free || k.asleep) return 0;
        f3 c = cross(r, n);
        return k.im + dot(c, k.iIw(c));
    }
    void contact(int a, int o, f3 ra, f3 rb, f3 n, float depth, float mu, int pt,
        f3 ov) {  // push apart, then hold sideways as far as friction allows
        Body &A = b[a];
        Body *B = o >= 0 ? &b[o] : nullptr;
        f3 p = A.x + ra;
        f3 va = A.vp + cross(A.wp, ra), vb = B ? B->vp + cross(B->wp, rb) : ov;
        float vn = dot(va - vb, n);
        if (vn < -.05f) {  // a knock wakes a sleeping piece; anything gentler finds it as solid as the table
            wake(A);
            if (B) wake(*B);
        }
        float wa = weight(A, ra, n), wb = B ? weight(*B, rb, n) : 0;
        if (wa + wb <= 0) return;
        depth = std::min(depth, (std::max(0.f, -vn) + PUSH) * h);
        float l = depth / (wa + wb);
        // depth is limited: a contact may stop what is coming in and ease an overlap apart, never fire it out
        if (wa > 0) A.push(ra, n * l);
        if (wb > 0) B->push(rb, -n * l);
        f3 a0 = A.xp + simd_act(A.qp, A.inv(ra)), d = (A.x + ra) - a0;
        if (B) {
            f3 b0 = B->xp + simd_act(B->qp, B->inv(rb));
            d -= (B->x + rb) - b0;
        } else d -= ov * h;
        d -= n * dot(d, n);
        float dl = len(d);
        if (dl > 1e-9f) {
            f3 tn = d / dl;
            float wt = weight(A, ra, tn) + (B ? weight(*B, rb, tn) : 0), lt = dl / wt;
            if (lt < mu * 1.25f * l) {
                if (wa > 0) A.push(ra, tn * -lt);
                if (wb > 0) B->push(rb, tn * lt);
            }
        }
        cs.push_back({a, o, ra, B ? rb : ov, n, l, vn, pt, p, (va - vb) - n * vn});
    }
    static void wake(Body &k) {
        k.asleep = false;
        k.still = 0;
    }
    void touchRound(int i) {
        Body &k = b[i], &E = b[round];
        f3 dv = k.x - E.x;
        float rr = k.rad + reach;
        if (simd_length_squared(dv) >= rr * rr) return;
        for (size_t j = 0; j < k.pts.size(); j++) {
            f3 r = k.rotv(k.pts[j]), p = k.x + r, q = E.inv(p - E.x);
            float d = roundSd(q);
            if (d >= 0 || d < -5e-3f) continue;
            wake(k);
            contact(i, round, r, p - E.x, E.rotv(roundGrad(q)), -d, .22f, int(j), V(0));
        }
    }
    void note(const C &c) {  // one line in the log
        Body &A = b[c.a];
        if (c.pt < 0) return;
        float F = c.ln / (h * h);
        Body::On &o = A.on[c.pt];
        f3 u = A.at(c.ra), tv = u - c.n * dot(u, c.n);
        if (t - o.t > 4 * h) {
            log.push_back({t, c.p, c.p, c.side, F, -c.vn, len(c.side), c.a, c.pt, c.o, true});
            o.p = c.p;
            o.F = F;
        } else {
            o.F = std::max(o.F, F);
            if (len(c.p - o.p) > .10e-3f) {
                log.push_back({t, o.p, c.p, tv, o.F, 0, len(tv), c.a, c.pt, c.o, false});
                o.p = c.p;
                o.F = F;
            }
        }
        o.t = t;
        A.touched = true;
    }
    void step() {
        t += h;
        tick++;
        for (auto &r : rails) {
            r.prev = r.now;
            r.now = r.pose(t);
            r.inv = simd_inverse(r.now);
        }
        for (auto &k : b) {
            if (!k.free) {
                if (t < k.release) {  // still carried: it moves, so whatever touches it has to feel that speed
                    m4 m = k.carry(t);
                    k.xp = k.x;
                    k.qp = k.q;
                    k.x = m.columns[3].xyz;
                    k.q = simd_quaternion(m);
                    k.v = k.vp = (k.x - k.xp) / h;
                    k.w = k.wp = spin(k.q, k.qp, h);
                    continue;
                }
                m4 m = k.carry(t), n = k.carry(t - 1e-4f);
                k.x = m.columns[3].xyz;
                k.q = simd_quaternion(m);
                k.v = (k.x - n.columns[3].xyz) / 1e-4f;
                k.w = spin(k.q, simd_quaternion(n), 1e-4f);
                k.free = true;
                if (k.onRelease) k.onRelease(k, t);
            }
            if (k.asleep) {
                k.xp = k.x;
                k.qp = k.q;
                k.vp = k.wp = V(0);
                continue;
            }
            k.xp = k.x;
            k.qp = k.q;
            k.vp = k.v;
            k.wp = k.w;
            k.v.y -= g * h;
            if (k.drag > 0) k.v *= 1 - std::min(.5f, k.drag * len(k.v) * h);
            k.x += k.v * h;
            float wl = len(k.w), top = .25f / h;  // the gyroscopic term is explicit: beyond a quarter radian a step it would run away
            if (wl > top) k.w *= top / wl;
            k.w += k.iIw(-cross(k.w, k.Iw(k.w))) * h;
            k.q = simd_normalize(simd_add(k.q, simd_mul(.5f * h, simd_mul(simd_quaternion(k.w.x, k.w.y, k.w.z, 0.f), k.q))));
        }
        cs.clear();
        const f3 up = V(0, 1, 0);
        for (size_t i = 0; i < b.size(); i++) {
            Body &k = b[i];
            if (!k.free) continue;
            if (k.asleep) {  // a sleeping piece still has to notice the egg rolling into it
                if (round >= 0 && int(i) != round && !b[round].asleep) touchRound(int(i));
                continue;
            }
            if (int(i) == round) {
                f3 s = roundSupport(k.inv(-up)), r = k.rotv(s), p = k.x + r;
                float q = std::hypot(p.x, p.z), y = pit(q), e = 1e-5f, sl = (pit(q + e) - pit(std::max(0.f, q - e))) / (2 * e);
                if (p.y < y) {
                    f3 n = unit(V(-sl * p.x / std::max(q, 1e-6f), 1, -sl * p.z / std::max(q, 1e-6f)));
                    contact(int(i), -1, r, V(0), n, (y - p.y) * n.y, .45f, -1, V(0));
                }
            } else if (k.x.y < k.rad)
                for (size_t j = 0; j < k.pts.size(); j++) {
                    f3 r = k.rotv(k.pts[j]);
                    float y = k.x.y + r.y;
                    if (y < 0) contact(int(i), -1, r, V(0), up, -y, k.mu, int(j), V(0));
                }
            for (size_t c = 0; c < rails.size(); c++) {
                Rail &R = rails[c];
                f3 l = pt(R.inv, k.x);
                if (R.sd(l) > k.rad) continue;
                for (size_t j = 0; j < k.pts.size(); j++) {
                    f3 r = k.rotv(k.pts[j]), p = k.x + r, q = pt(R.inv, p);
                    float d = R.sd(q);
                    if (d < 0 && d > -4e-3f) {
                        f3 n = unit(dir(R.now, sdfGrad(R.sd, q, 1e-4f)));
                        contact(int(i), -2, r, V(0), n, -d, R.mu, int(j), (p - pt(R.prev, q)) / h);
                    }
                }
            }
            if (round >= 0 && int(i) != round) touchRound(int(i));
        }
        if (tick % 8 == 1) {
            pairs.clear();
            for (size_t i = 0; i < b.size(); i++)
                for (size_t j = i + 1; j < b.size(); j++) {
                    Body &p = b[i], &q = b[j];
                    if (int(i) == round || int(j) == round || !p.free || !q.free || (p.asleep && q.asleep) || (!p.field && !q.field))
                        continue;
                    float r = p.rad + q.rad + 2e-3f;
                    if (simd_length_squared(p.x - q.x) < r * r) pairs.push_back({int(i), int(j)});
                }
        }
        for (auto &pr : pairs) {
            uint64_t key = uint64_t(pr.first) << 32 | uint32_t(pr.second);
            auto fu = fused.try_emplace(key, 1).first;
            bool apart = true;
            for (int s = 0; s < 2; s++) {
                int i = s ? pr.second : pr.first, j = s ? pr.first : pr.second;
                Body &p = b[i], &q = b[j];
                if (!q.field || (p.asleep && q.asleep)) continue;
                const float skin = .45e-3f;
                for (size_t k = 0; k < p.pts.size(); k++) {
                    f3 r = p.rotv(p.pts[k]), w = p.x + r, l = q.inv(w - q.x);
                    if (simd_length_squared(l) > q.rad * q.rad) continue;
                    float d = q.field->at(l) + skin;
                    if (d >= 0 || d < -2.2e-3f) continue;
                    apart = false;
                    if (fu->second) break;
                    float e = q.field->h * .5f;
                    f3 gr = V(q.field->at(l + V(e, 0, 0)) - q.field->at(l - V(e, 0, 0)),
                        q.field->at(l + V(0, e, 0)) - q.field->at(l - V(0, e, 0)),
                        q.field->at(l + V(0, 0, e)) - q.field->at(l - V(0, 0, e)));
                    if (simd_length_squared(gr) < 1e-14f) continue;
                    contact(i, j, r, w - q.x, q.rotv(unit(gr)), std::min(-d, .04e-3f), .3f, int(k), V(0));
                }
            }
            if (apart) fu->second = 0;
        }  // shards that were one solid a moment ago ignore each other until they have come apart
        for (auto &k : b) {
            if (!k.free || k.asleep) continue;
            k.v = (k.x - k.xp) / h;
            k.w = spin(k.q, k.qp, h);
            k.touched = false;
        }
        for (auto &c : cs) {  // sliding friction and bounce
            Body &A = b[c.a];
            Body *B = c.o >= 0 ? &b[c.o] : nullptr;
            f3 u = A.at(c.ra) - (B ? B->at(c.rb) : c.rb);
            float vn = dot(u, c.n);
            f3 vt = u - c.n * vn;
            float tl = len(vt);
            auto put = [&](f3 dv) {
                float l = len(dv);
                if (l < 1e-12f) return;
                f3 n = dv / l;
                float w = weight(A, c.ra, n) + (B ? weight(*B, c.rb, n) : 0);
                if (w <= 0) return;
                f3 p = dv / w;
                if (A.free && !A.asleep) A.kick(c.ra, p);
                if (B && B->free && !B->asleep) B->kick(c.rb, -p);
            };
            if (tl > 1e-7f) {
                float w = weight(A, c.ra, vt / tl) + (B ? weight(*B, c.rb, vt / tl) : 0);
                put(vt * (-std::min(A.mu * c.ln / h * w, tl) / tl));
            }
            float e = std::fabs(c.vn) > 3 * g * h ? (c.a == round || c.o == round ? .30f : A.e) : 0;
            float want = c.vn < 0 ? -e * c.vn : c.vn;
            if (c.vn < 0 || vn > want) put(c.n * (want - vn));
            note(c);  // a contact can stop or bounce a body, but the push that removes an overlap must never leave it faster than it came
        }
        for (size_t i = 0; i < b.size(); i++) {
            Body &k = b[i];
            if (!k.free || k.asleep) continue;
            bool ground = false, leaning = false;
            for (auto &c : cs) {
                if (c.a == int(i) && c.o == -1) ground = true;
                if ((c.a == int(i) && (c.o == -2 || (c.o >= 0 && !b[c.o].asleep))) || (c.o == int(i) && !b[c.a].asleep)) leaning = true;
            }
            if (ground) {
                float wl = len(k.w);
                if (int(i) == round) {
                    float d = roll * g * k.rad * h / (.4f * k.rad * k.rad);
                    if (wl > 0) k.w *= std::max(0.f, 1 - d / wl);
                    k.v *= 1 - .15f * h;
                } else {
                    k.w *= 1 - 7.f * h;
                    k.v *= 1 - 2.5f * h;
                }
            }
            bool slow = len(k.v) < .012f && len(k.w) < 1.1f;
            k.still = slow && ground && (!leaning || int(i) == round) ? k.still + h : 0;
            if (int(i) == round) {
                if (k.still > .25f && len(k.v) < .0015f && len(k.w) < .06f) k.asleep = true;
            } else if (k.still > .06f) {
                k.asleep = true;
                k.v = k.w = V(0);
            }
        }
    }
    void run(float T) {
        filmDt = h * every;
        auto snap = [&] {
            std::vector<Key> r;
            for (auto &k : b) r.push_back({k.x, k.q});
            film.push_back(std::move(r));
        };
        for (auto &r : rails) {
            r.now = r.prev = r.pose(t);
            r.inv = simd_inverse(r.now);
        }
        for (auto &k : b)
            if (!k.free && k.carry) {
                m4 m = k.carry(0);
                k.x = m.columns[3].xyz;
                k.q = simd_quaternion(m);
            }
        snap();
        int n = int(T / h);
        for (int i = 1; i <= n; i++) {
            step();
            if (i % every == 0) {
                snap();
                bool done = true;
                for (auto &k : b) done = done && k.free && k.asleep;
                if (done) break;  // nothing moves any more, and nothing is left to let go
            }
        }
    }
    m4 poseAt(int i, float s) const {
        float u = std::max(0.f, s) / filmDt;
        size_t k = std::min(size_t(u), film.size() - 2);
        float f = std::min(1.f, u - k);
        const Key &a = film[k][i], &c = film[k + 1][i];
        return pose(simd_slerp(a.q, c.q, f), a.x + (c.x - a.x) * f);
    }
};
}  // namespace gab
