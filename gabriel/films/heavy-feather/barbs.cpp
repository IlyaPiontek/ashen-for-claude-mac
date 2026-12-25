// The Heavy Feather · where every barb is: raised by the break, still swinging, and bent by whatever it meets.
#include "take.h"

namespace {
struct Near {  // a shard, or a vessel that is still whole
    m4 to, back;
    const Shard *s;
    const Ware *w;
    f3 c;
    float r;
    bool cut;  // The feather is just going through it. It comes from above, so its barbs stay on top
    float at(f3 p) const { return s ? s->field.at(pt(back, p)) : w->sd(pt(back, p)); }
    f3 out(f3 p) const {  // the shortest way out of it
        const f3 l = pt(back, p);
        f3 n = V(0);
        if (w) w->sd(l, &n);
        else {
            const Field &D = s->field;
            const float e = D.h * .5f;
            n = V(D.at(l + V(e, 0, 0)) - D.at(l - V(e, 0, 0)), D.at(l + V(0, e, 0)) - D.at(l - V(0, e, 0)),
                D.at(l + V(0, 0, e)) - D.at(l - V(0, 0, e)));
        }
        return simd_length_squared(n) > 1e-14f ? dir(to, unit(n)) : V(0);
    }
    // Follows a barb from the shaft to its tip and tells where it comes closer than `air`, or `n` if it never does. A plate is thin.
    // Whoever only asks for the shortest way out of it lets half of the barbs come out on the wrong side.
    int enter(const f3 *p, int n, float air, f3 &in) const {
        for (int i = 1; i < n; i++) {
            if (simd_length_squared(p[i] - c) > sq_(r) || at(p[i]) > air) continue;
            f3 a = p[i - 1], b = p[i];
            if (at(a) <= air) b = a;
            else
                for (int k = 0; k < 4; k++) {
                    const f3 m = (a + b) * .5f;
                    (at(m) > air ? a : b) = m;
                }
            in = b;
            return i;
        }
        return n;
    }
    // Later it may still stand up over a broken edge, like the bristles of a brush in a crack. But nothing goes into a plate that has
    // fallen on the feather and comes out on top.
    bool over(const f3 *p, int n, int first, f3 side) const {
        if (cut || side.y < -.5f || p[first].y - p[0].y > 6 * MM || at(p[0]) < -1 * MM) return cut;
        for (int k = first + 1; k < n; k++)
            if (at(p[k]) > 0) return out(p[k]).y > .5f && len(p[k] - p[first]) < 8 * MM;
        return true;
    }
};
}  // namespace

// The angle it would have if nothing were in its way.
static float loose(const Feather &F, const Feather::Barb &b, float t) {
    const float fold = std::atan(WEDGE) * Take::open(t) * mix(1, .45f, step01(.25f, 1.1f, t));  // once it lies still the vane sinks back
    return F.lift(b.group, t) + fold * (b.down ? .5f : 1);
}
void Take::groom() {
    const int B = int(F.barb.size()), N = (FRAMES - Comb::FROM) * Comb::PART + 1;
    Keep keep("heavy-feather", "barbs",
        Keep::name({"films/heavy-feather/barbs.cpp", "films/heavy-feather/calm.cpp", "films/heavy-feather/feather.cpp"},
            std::to_string(id) + (getenv("GAB_RAW") ? "r" : "")));
    if (keep.reading) {
        keep & comb.bent;
        return;
    }
    const double t0 = now();
    constexpr float AIR = .3f * MM;
    comb.bent.assign(size_t(N) * B, simd_make_float2(0, 1));
    float before = 0;
    for (int j = 1; j < N; j++) {
        const float t = CLOCK.sim(Comb::FROM + float(j) / Comb::PART), dt = t - (j > 1 ? before : t);
        before = t;
        const m4 X = feather(t);
        oak.at(t);
        std::vector<Near> near;
        const f3 mid = pt(X, V(0, 3 * MM, 0));
        for (int k = 0; k < int(shard.size()); k++) {
            if (t < C.ware[shard[k].ware].start) continue;
            const m4 P = t < H.b[k].release ? carry(k, t) : H.poseAt(k, t);
            if (len(P.columns[3].xyz - mid) < H.b[k].rad + .105f)
                near.push_back({P, simd_inverse(P), &shard[k], nullptr, P.columns[3].xyz, H.b[k].rad,
                    t < H.b[k].release + mix(.045f, .075f, hash1(k))});
        }
        for (auto &w : C.ware)
            if (t < w.start && mid.y - w.at.y < .13f) near.push_back({w.place(), simd_inverse(w.place()), nullptr, &w, w.at, .2f, false});
        parallel((B + 31) / 32, [&](size_t c) {
            std::vector<const Near *> by;
            for (int i = int(c) * 32; i < std::min(B, int(c + 1) * 32); i++) {
                const Feather::Barb &b = F.barb[i];
                const f2 last = comb.bent[size_t(j - 1) * B + i];
                const float free = loose(F, b, t), back = b.down ? 1 / .07f : 1 / .03f;  // it takes its time to stand up again
                const float was = free + last.x;
                float a = free + last.x * std::exp(-dt * back);
                const int n = std::clamp(int(b.len / (2.2f * MM)), 4, 12) + 1;
                f3 p[13];
                m4 M;
                auto lay = [&] {
                    for (int k = 0; k < n; k++) p[k] = pt(M, F.along(b, float(k) / (n - 1)));
                };
                by.clear();
                for (int go = 0; go < 6; go++) {
                    M = X * F.hold(b, Feather::BEND, a);
                    lay();
                    if (!go)
                        for (auto &q : near)
                            if (len(p[0] - q.c) < q.r + b.len * 1.1f) by.push_back(&q);
                    if (go == 5) break;
                    const f3 up = unit(M.columns[1].xyz);
                    float turn = 0;
                    auto press = [&](f3 way, float in, int k) {
                        const float arm = b.len * k / (n - 1), c = dot(up, way);
                        const float back = std::copysign(in / (arm * std::max(std::fabs(c), .35f)), c);
                        if (std::fabs(back) > std::fabs(turn)) turn = back;
                    };
                    for (int k = 1; k < n; k++)
                        if (p[k].y < 5 * MM && std::fabs(p[k].x) < 1)  // the table, or what has become of it
                            if (const Heap::Floor f = oak.floor(p[k]); f.d < .4f * MM && f.d > -15 * MM) press(f.n, .4f * MM - f.d, k);
                    for (const Near *q : by) {
                        f3 in;
                        const int first = q->enter(p, n, AIR, in);
                        if (first == n) continue;
                        const f3 side = q->out(in);  // the side the shaft is on, and there it stays, all the way to the tip
                        const bool over = q->over(p, n, first, side);
                        for (int k = first; k < n; k++) {
                            if (const float d = q->at(p[k]); d < AIR)
                                if (const f3 o = q->out(p[k]); over || dot(o, side) > .2f) press(o, AIR - d, k);
                            const float h = dot(p[k] - in, side);
                            if (!over && h < 0 && q->at(p[k] - side * (h + 1.2f * MM)) < 0) press(side, -h, k);
                        }
                    }
                    if (turn == 0) break;
                    a = std::clamp(a + std::clamp(turn, -.5f, .5f), -1.25f, 1.25f);
                }
                // Nothing pushes it faster than it moves itself, and no eye follows more than two centimetres in a picture.
                const float most = std::min(8 * dt + .4f * MM, 2.5f * MM) / b.len;
                a = was + std::clamp(a - was, -most, most);
                if (std::fabs(a - was) * b.len < .12f * MM) a = was;  // it sticks to what it leans on
                M = X * F.hold(b, Feather::BEND, a);
                lay();
                float room = 1;
                for (int go = 0; go < 3; go++) {  // jammed between two of them there is no way out, only less room
                    float less = 1;
                    for (const Near *q : by) {
                        f3 in;
                        const int first = q->enter(p, n, -.1f * MM, in);
                        if (first < n && !q->over(p, n, first, q->out(in))) less = std::min(less, len(in - p[0]) / len(p[n - 1] - p[0]));
                    }
                    if (less == 1) break;
                    room *= std::max(.1f, less);
                    M = M * scale(std::max(.1f, less));
                    lay();
                }
                comb.bent[size_t(j) * B + i] = simd_make_float2(a - free, last.y + std::clamp(room - last.y, -.05f, .03f));
            }
        });
    }
    for (int go = 0; go < 2; go++)  // what bends it does not start with a jerk
        parallel(B, [&](size_t i) {
            f2 a = comb.bent[i];
            for (int j = 1; j + 1 < N; j++) {
                f2 &b = comb.bent[size_t(j) * B + i];
                const f2 o = b;
                b = a * .25f + b * .5f + comb.bent[size_t(j + 1) * B + i] * .25f;
                a = o;
            }
        });
    fprintf(stderr, "barbs: %d of them followed through %d moments · %.1f s\n", B, N, now() - t0);
    keep & comb.bent;
}
void Take::hang(float frame, const m4 &X, std::vector<m4> &out) const {
    const size_t B = F.barb.size();
    const float t = CLOCK.sim(frame), at = std::clamp((frame - Comb::FROM) * Comb::PART, 0.f, float(comb.bent.size() / B) - 1.001f);
    const f2 *a = &comb.bent[size_t(at) * B], *b = a + B;
    out.resize(B);
    for (size_t i = 0; i < B; i++) {
        const f2 q = a[i] + (b[i] - a[i]) * (at - std::floor(at));
        out[i] = X * F.hold(F.barb[i], Feather::BEND, loose(F, F.barb[i], t) + q.x) * scale(q.y);
    }
}
