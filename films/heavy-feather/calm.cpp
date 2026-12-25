// The Heavy Feather · what shivers faster than a film can show.
// Broken crockery clatters. A big shard that leans on others rocks a hundred times a second, by a millimetre, and slivers rattle in the
// crack. An eye sees the middle of that; twenty-four short exposures a second make a nervous twitch of it. So everything is shown at its
// mean place over about two pictures, but only as long as that is almost where it is. A knock, a hop or a fall differs by more than a
// shiver does, and stays exactly where physics has put it.
#include "take.h"

namespace {
constexpr float SPAN = 2.25f, WIDE = .9f;  // in frames: how far to look to either side, and how wide the mean is
struct Way {
    std::vector<f3> x;
    std::vector<quat> q;
};
float turned(quat a, quat b) { return 2 * std::acos(std::min(1.f, std::fabs(simd_dot(a, b)))); }
// f: the frame of every moment. Before `from` and after `to` the thing belongs to somebody else. `least`: up to here it is a shiver, and
// from twice as much on it is not. Returns the farthest that anything was moved.
float settle(const std::vector<float> &f, Way &p, float rad, float from, float to, float least) {
    const int n = int(f.size());
    Way o = p;
    std::vector<float> part(n, 1);
    std::vector<int> lo(n), hi(n), l1(n), h1(n);
    for (int i = 0, l = 0, h = 0, a = 0, b = 0; i < n; i++) {
        while (f[l] < f[i] - SPAN) l++;
        while (h + 1 < n && f[h + 1] <= f[i] + SPAN) h++;
        while (f[a] < f[i] - .75f) a++;
        while (b + 1 < n && f[b + 1] <= f[i] + .75f) b++;
        lo[i] = l, hi[i] = h, l1[i] = a, h1[i] = b;
        if (simd_equal(p.x[l], p.x[h]) && simd_equal(p.x[l], p.x[i])) continue;  // it lies still
        const float room = std::min({SPAN, f[i] - f[0], f[n - 1] - f[i]});
        const int step = std::max(1, (h - l) / 48);
        f3 x = V(0);
        f4 q = simd_make_float4(0, 0, 0, 0);
        float w = 0;
        for (int j = i - (i - l) / step * step; j <= h; j += step) {
            const float d = std::fabs(f[j] - f[i]);
            if (d > room + 1e-4f) continue;
            const float g = std::exp(-.5f * sq_(d / WIDE));
            x += p.x[j] * g;
            q += p.q[j].vector * (simd_dot(p.q[i], p.q[j]) < 0 ? -g : g);
            w += g;
        }
        o.x[i] = x / w;
        o.q[i] = simd_quaternion(simd_normalize(q));
        const float off = len(o.x[i] - p.x[i]) + rad * turned(o.q[i], p.q[i]);
        part[i] = step01(2 * least, least, off) * step01(from, from + 1.5f, f[i]) * step01(to, to - 1.5f, f[i]);
    }
    float most = 0;
    std::vector<float> low(n);
    for (int i = 0; i < n; i++) low[i] = *std::min_element(part.begin() + l1[i], part.begin() + h1[i] + 1);
    for (int i = 0; i < n; i++) {  // it begins and ends gently
        float s = 0;
        for (int j = l1[i]; j <= h1[i]; j++) s += low[j];
        s /= h1[i] - l1[i] + 1;
        o.x[i] = mix(p.x[i], o.x[i], s);
        o.q[i] = simd_slerp(p.q[i], o.q[i], s);
        most = std::max(most, len(o.x[i] - p.x[i]) + rad * turned(o.q[i], p.q[i]));
    }
    p = std::move(o);
    return most;
}
}  // namespace

void Take::calm() {
    const double t0 = now();
    std::vector<float> f(H.when.size());
    for (size_t i = 0; i < f.size(); i++) f[i] = CLOCK.frame(H.when[i]);
    std::vector<float> moved(H.b.size(), 0), shook(oak.n, 0);
    parallel(H.b.size(), [&](size_t k) {
        if (int(k) == iFeather) return;
        Way p;
        for (auto &m : H.film) p.x.push_back(m[k].x), p.q.push_back(m[k].q);
        moved[k] = settle(f, p, H.b[k].rad, CLOCK.frame(H.b[k].release), 1e9f, 2.5f * MM);
        for (size_t i = 0; i < f.size(); i++) H.film[i][k] = {p.x[i], p.q[i]};
    });
    // The plank. How far a piece has turned is the mean of what its grains did. Where a loose sliver rolls over in the crack that mean
    // changes its sign, and for a moment the sliver would be drawn the other way round: what it jumps by is taken out. One that flies off
    // later has to be back in its own turn by then.
    auto &path = oak.path;
    const int N = int(path.size());
    f.resize(N);
    for (int i = 0; i < N; i++) f[i] = CLOCK.frame(oak.start + i * oak.every);
    parallel(oak.n, [&](size_t k) {
        const bool flies = chipOf[k] >= 0;
        const float to = flies ? CLOCK.frame(H.b[chipOf[k]].release) : 1e9f;
        Way p;
        f3 off = V(0), was = path[0][k].turn;
        for (int i = 0; i < N; i++) {
            const f3 now = path[i][k].turn;
            if (len(now - was) > .12f) off += now - was;
            was = now;
            const f3 w = now - off * step01(to, to - 4, f[i]);
            const float l = len(w);
            p.x.push_back(path[i][k].x);
            p.q.push_back(l > 1e-9f ? axisAngle(w, l) : simd_quaternion(0.f, 0.f, 0.f, 1.f));
        }
        const f3 x = p.x.back();
        const quat q = p.q.back();
        shook[k] = settle(f, p, 20 * MM, f[0], to, 8 * MM);
        was = V(0);
        for (int i = 0; i < N; i++) {
            const float end = flies ? 0 : step01(f[N - 1] - 4, f[N - 1], f[i]);  // there the shards will find it
            const quat r = simd_slerp(p.q[i], q, end);
            const float s = len(r.vector.xyz);
            f3 v = V(0);
            if (s > 1e-9f) {  // of all the ways to say it the one nearest to the last: between two moments it is a straight line
                const f3 a = r.vector.xyz / s;
                float w = 2 * std::atan2(s, r.vector.w);
                w += TAU * std::round((dot(was, a) - w) / TAU);
                v = a * w;
            }
            path[i][k].x = mix(p.x[i], x, end);
            path[i][k].turn = was = v;
        }
    });
    oak.now_ = -1;
    auto tell = [](const std::vector<float> &v) { return std::count_if(v.begin(), v.end(), [](float x) { return x > .2f * MM; }); };
    fprintf(stderr, "calm: %ld of %zu bodies and %ld of %d pieces of the plank shiver, by %.1f and %.1f mm at most · %.1f s\n", tell(moved),
        moved.size(), tell(shook), oak.n, *std::max_element(moved.begin(), moved.end()) * 1e3f,
        *std::max_element(shook.begin(), shook.end()) * 1e3f, now() - t0);
}
