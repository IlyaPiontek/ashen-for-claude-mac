// The Stubborn Egg · torn oak: the splinter under the egg and the split fibres around the dent.
#include "scene.h"

Mesh splinterMesh(uint8_t mat) {  // a sliver of springwood still attached at one end
    Mesh m;
    m.name = "splinter";
    m.mat = mat;
    const int N = 40;
    std::vector<uint32_t> prev;
    for (int i = 0; i <= N; i++) {
        float u = float(i) / N, w = (.62f * std::pow(1 - u, .55f) + .035f) * (1 + .22f * noise(V(u * 9, 2, 1))) * MM,
              t = (.20f * (1 - u) + .035f) * MM;
        f3 c = splinterPoint(u), T = unit(splinterPoint(std::min(1.f, u + .02f)) - splinterPoint(std::max(0.f, u - .02f))),
           S = unit(cross(T, V(.12f * std::sin(u * 5), 1, .25f * u))), U = cross(S, T);
        std::vector<uint32_t> row;
        for (int k = 0; k <= 12; k++) {
            float a = TAU * k / 12, x = std::cos(a), y = std::sin(a),
                  q = std::pow(std::pow(std::fabs(x), 3.f) + std::pow(std::fabs(y), 3.f), -1 / 3.f),
                  rg = 1 + .16f * noise(V(k * 1.7f, u * 14, 4));
            row.push_back(m.v(c + S * (x * q * w * rg) + U * (y * q * t * rg), unit(S * (x * t) + U * (y * w))));
        }
        if (i)
            for (int k = 0; k < 12; k++) m.q(prev[k], prev[k + 1], row[k + 1], row[k]);
        prev = row;
    }
    for (int f = 0; f < 5; f++) {
        float u0 = .30f + .13f * f, s = f % 2 ? 1 : -1;
        f3 a = splinterPoint(u0), d = unit(V(1, .35f + .2f * hash1(f), s * (.25f + .3f * hash1(f + 7))));
        float L = (1.0f + 1.6f * hash1(f + 3)) * MM;
        std::vector<f3> p;
        for (int i = 0; i <= 5; i++) {
            float t = i / 5.f;
            p.push_back(a + V(0, 0, s * .35f * (1 - u0) * MM) + d * (L * t) + V(0, .25f * L * t * t, 0));
        }
        tube(m, ident(), p, [](float t) { return mix(.055f, .012f, t) * MM; }, 6);
    }
    return m;
}
void strikeMarks(Wounds &w, const Blow &b) {  // fibres crushed in the bowl, split along the grain beside it
    Rng R(9);
    float a = b.radius;
    f3 o = V(0, 0, TABLE_Z);
    w.each(o, o, a * 1.7f, [&](f4 &q, float, float, float X, float Z) {
        float z = Z - TABLE_Z / MM, r = std::hypot(X, z) / (a / MM), g = noise(V(X * .30f, 4, Z * 5.5f));
        if (r < 1.45f) {
            float rim = std::exp(-sq_((r - 1.04f) / .20f)), side = sq_(z / std::max(.1f, std::hypot(X, z)));
            q.x += .045f * g * (r < 1 ? 1 : 1.45f - r) - (g > .28f ? .10f * rim * side : 0);
            q.z = std::max(q.z, rim * side * step01(-.05f, .35f, g) * .95f);
            q.y = 0;
        }
    });
    for (int i = 0; i < 15; i++) {
        float s = i % 2 ? 1 : -1, z = s * a * R.f(.62f, 1.22f), x = R.f(-.6f, .5f) * a, L = R.f(2.2f, 7.5f) * MM;
        f3 p = o + V(x - L * .5f, 0, z), e = o + V(x + L * .5f, 0, z + R.f(-.25f, .25f) * MM);
        w.groove(p, e, R.f(.10f, .32f) * MM, R.f(.07f, .20f) * MM, 0, .95f);
    }
    f3 h = o + V(-3.0f * MM, 0, a * .93f), t = h + V(12.0f, 0, 1.2f) * MM;
    for (int i = 0; i < 26; i++) {
        float u = i / 26.f, v = (i + 1) / 26.f, wd = .58f * std::pow(1 - u, .5f) * MM;
        w.groove(mix(h, t, u), mix(h, t, v), .30f * MM * (1 - .6f * u), wd, 0, 1);
    }  // the bed the splinter was torn from
}
