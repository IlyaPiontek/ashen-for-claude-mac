#include "feather.h"

static constexpr float LONG = 30 * MM, ROOT = -.013f;  // how long the shapes are; where the vane begins
float Feather::radius(float x) {
    const float u = sat((x + HALF) / (2 * HALF));
    return (.86f * std::pow(1 - u, .80f) * step01(-.02f, .035f, u) + .13f) * MM;
}
f3 Feather::spine(float x, float bend) {
    return V(x, 1.1f * MM + sq_(x - X0) * bend * .5f + .45f * MM * std::sin(x * 27), 1.5f * MM * std::sin(x * 21 + .6f));
}
m4 Feather::frame(float x, float bend) {
    const f3 t = unit(spine(x + 1e-3f, bend) - spine(x - 1e-3f, bend)), z = unit(cross(t, V(0, 1, 0))), y = cross(z, t);
    m4 m = ident();
    m.columns[0] = simd_make_float4(t, 0);
    m.columns[1] = simd_make_float4(y, 0);
    m.columns[2] = simd_make_float4(z, 0);
    m.columns[3] = simd_make_float4(spine(x, bend), 1);
    return m;
}
float Feather::sd(f3 p, float open) {
    const float x = std::clamp(p.x, -HALF, HALF * .97f), y = sq_(x - X0) * BEND * .5f;
    const f3 q = V(p.x - x, p.y - y - 1.3f * MM, std::fabs(p.z));
    const float w = mix(1, mix(8, 23, open), step01(-.045f, -.01f, x) * step01(HALF, .5f * HALF, x)) * MM, k = WEDGE * open;
    const float u = std::clamp((q.z + q.y * k) / (1 + k * k), 0.f, w);  // the nearest spot of the vane, seen from the shaft
    return len(V(q.x, q.y - u * k, q.z - u)) - 1.3f * MM;
}
void Feather::grow() {
    Rng R(2025);
    const float a = ROOT, b = HALF * .99f;
    for (int side = -1; side <= 1; side += 2) {
        // The vane. Barbs hook into each other and part in tufts: neighbours lean the same way until a gap opens.
        float lean = 0, next = 0, tuft = 0, lift = 0;
        for (float x = a; x < b; x += mix(.40f, .30f, sat((x - a) / (b - a))) * MM) {
            const float s = (x - a) / (b - a), loose = step01(.42f, .02f, s);
            if (x > next) {
                next = x + R.f(4, 17) * MM;
                tuft = R.g() * mix(.050f, .11f, loose);
                lift = R.g() * mix(.030f, .10f, loose);
            }
            lean = mix(lean, tuft, .5f);
            Barb k;
            k.s = x;
            k.side = side;
            k.down = false;
            k.len = (side > 0 ? 34.f : 31.f) * MM * (1 - .66f * std::pow(s, 2.3f)) * (1 + mix(.030f, .10f, loose) * R.g());
            k.angle = mix(64, 17, std::pow(s, 1.65f)) * DEG + lean + mix(.010f, .045f, loose) * R.g();
            k.twist = mix(.014f, .11f, loose) * R.g();
            k.droop = -.035f + mix(.012f, .06f, loose) * R.g() + lift;
            k.shape = R.chance(sat(1.25f * loose)) ? VANE + int(R.u() % SEMI) : int(R.u() % VANE);
            k.group = int(sat(s) * 9.99f) + (side > 0 ? 10 : 0);
            barb.push_back(k);
        }
        // The down at the foot of it: long, soft, in all directions but mostly to the sides
        for (int i = 0; i < 205; i++) {
            Barb k;
            const float u = (i + R.f()) / 205;
            k.s = mix(-.066f, .003f, u);
            k.side = side;
            k.down = true;
            const float grown = step01(-.10f, .20f, u);
            k.len = mix(12, 30, grown) * MM * R.f(.72f, 1.10f) * mix(1, .86f, u);
            k.angle = mix(R.f(60, 128), R.f(48, 92), u) * DEG;
            k.twist = R.g() * mix(.62f, .30f, u);
            k.droop = R.g() * .26f + .05f;
            k.shape = VANE + SEMI + int(R.u() % DOWN);
            k.group = 20 + int(R.u() % 8);
            barb.push_back(k);
        }
    }
}
// A flat hair from a to b by way of c, w wide at its root.
static void hair(Mesh &m, f3 a, f3 c, f3 b, f3 across, float w, int n, float tint) {
    uint32_t pl = 0, pr = 0;
    for (int i = 0; i <= n; i++) {
        const float u = float(i) / n;
        const f3 p = a * (1 - u) * (1 - u) + c * 2 * u * (1 - u) + b * u * u, t = unit((c - a) * (1 - u) + (b - c) * u);
        const f3 s = unit(across - t * dot(across, t)), nn = unit(cross(t, s));
        const float h = w * .5f * (1 - .72f * u);
        const uint32_t l = m.v(p - s * h, nn, V(u, tint, 0)), r = m.v(p + s * h, nn, V(u, tint, 0));
        if (i) m.q(pl, pr, r, l);
        pl = l, pr = r;
    }
}
void Feather::build(Scene &s, const Tone &t) {
    for (int k = 0; k < SEG; k++) {  // the shaft in short lengths, so that it can bend
        const float x0 = mix(-HALF, HALF, float(k) / SEG), x1 = mix(-HALF, HALF, float(k + 1) / SEG);
        Mesh m;
        m.name = "shaft";
        m.mat = t.quill;
        std::vector<f3> p;
        for (int i = 0; i <= 3; i++) p.push_back(V((x1 - x0) * (i / 3.f * 1.10f - .05f), 0, 0));
        tube(m, ident(), p, [&](float u) { return radius(mix(x0, x1, u * 1.10f - .05f)); }, 20, 1, k == 0 || k == SEG - 1);
        for (size_t i = 0; i < m.p.size(); i++) {  // a groove runs along the underside
            f3 &q = m.p[i];
            const float r = std::hypot(q.y, q.z);
            if (r > 1e-7f && q.y < 0) q.y += r * .34f * std::exp(-sq_(q.z / (r * .42f)));
        }
        meshShaft.push_back(s.add(std::move(m)));
    }
    const float L = LONG;
    line.assign(VANE + SEMI + DOWN, {});
    std::vector<Mesh> made((VANE + SEMI + DOWN) * 2);
    parallel(line.size(), [&](size_t K) {
        const int k = int(K);
        Rng R(500 + k);
        const bool down = k >= VANE + SEMI, semi = !down && k >= VANE;
        const float hook = down ? R.f(-.25f, .35f) : R.f(.20f, .34f), sag = down ? R.f(-.05f, .22f) : R.f(.05f, .10f), wave = R.f(0, 90),
                    curl = down   ? R.f(.05f, .13f)
                           : semi ? .045f
                                  : .012f;
        std::vector<f3> &p = line[k];
        const int N = 48;
        for (int i = 0; i <= N; i++) {
            const float u = float(i) / N, e = u * u * (semi || down ? 1.f : u);
            p.push_back(V(u * L * (down ? .93f : 1.f), -sag * L * u * u + curl * L * e * noise(V(u * 2.7f, wave, 1)),
                -hook * L * u * u * .5f + curl * 1.3f * L * e * noise(V(u * 2.4f, wave, 5))));
        }
        Mesh m;
        m.name = down ? "down" : "barb";
        m.mat = t.vane;
        tube(
            m, ident(), p, [&](float u) { return down ? (.026f * (1 - u) + .010f) * MM : (.060f * std::pow(1 - u, .7f) + .012f) * MM; }, 5,
            down ? 1.f : .45f, false);
        auto at = [&](float u, f3 &tan) {
            const float q = std::clamp(u * N, 0.f, N - .001f);
            const int i = int(q);
            tan = unit(p[i + 1] - p[i]);
            return mix(p[i], p[i + 1], q - i);
        };
        const float tear = down ? 0 : semi ? R.f(.22f, .48f) : R.f(.80f, .97f);  // up to here the hooks hold, beyond they let go
        for (float x = .3f * MM; x < L;) {
            const float u = x / L, open = down ? 1 : step01(tear - .05f, tear + .06f, u + .03f * noise(V(u * 40, wave, 9)));
            f3 tan;
            const f3 o = at(u, tan), side = unit(cross(tan, V(0, 1, 0)));
            for (int e = -1; e <= 1; e += 2) {
                if (open < .5f) {  // a comb, flat and even: this is what makes a vane
                    if (R.chance(.012f)) continue;
                    const f3 z = side * float(e);
                    const float l = R.f(.62f, .82f) * MM * step01(0, .03f, u), a = R.f(.78f, .88f);
                    const f3 d = unit(tan * std::cos(a) + z * std::sin(a) + V(0, e > 0 ? .16f : -.10f, 0));
                    hair(m, o, o + d * l * .5f + V(0, .04f * MM, 0), o + d * l + V(0, -.04f * MM, 0), tan, .088f * MM, 2, R.f());
                } else {  // fluff: long and very thin, all round
                    const float a = R.f(0, TAU),
                                l = (down ? R.f(1.3f, 3.1f) : R.f(.9f, 2.4f)) * MM * (1 - .5f * u * u) * step01(-.02f, .06f, u);
                    const f3 up = cross(side, tan),
                             d = unit(side * std::cos(a) + up * (std::sin(a) * (down ? .8f : .45f)) + tan * R.f(.35f, 1.1f));
                    hair(m, o, o + d * l * .55f, o + d * l + (V(R.g(), R.g(), R.g()) * .15f + tan * .22f) * l, tan, R.f(.010f, .017f) * MM,
                        3, R.f());
                }
            }
            x += (open < .5f ? .085f : down ? .046f : .052f) * MM;
        }
        made[K * 2 + 1].name = m.name;
        made[K * 2 + 1].add(m, scale(V(1, 1, -1)));  // its mirror image for the other side of the shaft
        made[K * 2] = std::move(m);
    });
    for (auto &m : made) meshBarb.push_back(s.add(std::move(m)));
}
m4 Feather::hold(const Barb &b, float bend, float lift) const {
    const float r = radius(b.s) * .72f;
    m4 M = frame(b.s, bend) * move(V(0, .10f * r, b.side * r)) * rot(V(1, 0, 0), b.twist * b.side);
    // leaves the shaft at its angle towards the tip, then droops or is lifted
    return M * rot(V(0, 1, 0), -b.side * b.angle) * rot(V(0, 0, 1), b.droop + lift) * scale(b.len / LONG);
}
f3 Feather::along(const Barb &b, float u) const {
    const auto &p = line[b.shape];
    const float q = std::clamp(u, 0.f, .9999f) * (p.size() - 1);
    f3 o = mix(p[int(q)], p[int(q) + 1], q - int(q));
    if (b.side < 0) o.z = -o.z;
    return o;
}
void Feather::whip(const std::function<float(float)> &height, float from, float to) {
    t0 = from;
    dt = 2.5e-4f;
    const int n = int((to - from) / dt);
    swing.assign(GROUPS, {});
    std::vector<float> v(n + 1);
    for (int i = 0; i <= n; i++) v[i] = (height(from + (i + .5f) * dt) - height(from + (i - .5f) * dt)) / dt;
    parallel(GROUPS, [&](size_t g) {
        Rng R(60 + int(g));
        const bool down = g >= 20;
        const float s = down ? 0 : (g % 10 + .5f) / 10, w = TAU * (down ? R.f(9, 17) : mix(22, 52, s) * R.f(.9f, 1.1f)),
                    z = down ? .20f : .11f, arm = down ? .015f : mix(.019f, .009f, s), wind = down ? .9f : .35f;
        float a = 0, r = 0;
        for (int i = 1; i <= n; i++) {
            const float jolt = std::clamp((v[i] - v[i - 1]) / dt, -900.f, 900.f), u = v[i] + arm * r;
            r += (-w * w * a - 2 * z * w * r - .55f * jolt / arm - wind * u * std::fabs(u) / sq_(arm) * .10f) * dt;
            a += r * dt;
            const float most = down ? .60f : .34f;  // here its neighbours are in the way
            if (std::fabs(a) > most) a = std::copysign(most, a), r *= -.2f;
            swing[g].push_back(a);
        }
    });
}
float Feather::lift(int g, float t) const {
    if (swing.empty()) return 0;
    const float u = std::clamp((t - t0) / dt - 1, 0.f, float(swing[g].size()) - 1.001f);
    const int i = int(u);
    return mix(swing[g][i], swing[g][i + 1], u - i);
}
