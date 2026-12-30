// The icon of Gabriel by Ashen: the clapperboard from the logo of GABRIEL, with a letter where the egg was, in graphite and orange.
//   app/icon/make.sh   draws it large, cuts it to the shape of a Mac icon and puts it where the app is built from
// There is no film.cpp here on purpose: the app lists films by that name, and this is none.
#include "kitchen.h"

class Logo : public Film {
    Egg E;
    Mats M;
    int iBoard = 0, iPin = 0, iArm = 0, iSign = 0, iHalo = 0, iRoom = 0, iWing = 0;
    static constexpr float W = 52 * MM, H = 35 * MM, STICK = 9 * MM, OPEN = 17 * DEG;  // the board, its sticks, and how far they are apart

    // Floor and wall in one sweep, so that nothing but light is behind the egg.
    static Mesh sweep(uint8_t mat) {
        Mesh m;
        m.name = "backdrop";
        m.mat = mat;
        const float back = -.10f, R = .30f;
        std::vector<f3> p, n;
        auto add = [&](float y, float z, float ny, float nz) { p.push_back(V(0, y, z)), n.push_back(V(0, ny, nz)); };
        add(0, 1.2f, 1, 0);
        for (int k = 0; k <= 48; k++) {
            float a = PI / 2 * k / 48;
            add(R - R * std::cos(a), back - R * std::sin(a), std::cos(a), std::sin(a));
        }
        add(1.2f, back - R, 0, 1);
        for (size_t k = 0; k < p.size(); k++) m.v(p[k] - V(1.5f, 0, 0), n[k]), m.v(p[k] + V(1.5f, 0, 0), n[k]);
        for (uint32_t k = 0; k + 1 < p.size(); k++) m.q(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2);
        return m;
    }
    static Mesh ring(uint8_t mat, float R, float r) {
        Mesh m;
        m.name = "halo";
        m.mat = mat;
        std::vector<f2> pr;
        for (int k = 0; k <= 96; k++) {
            float a = TAU * k / 96;
            pr.push_back(simd_make_float2(R + r * std::cos(a), r * std::sin(a)));
        }
        lathe(m, ident(), pr, 384);
        return m;
    }

    // A wing of smooth vanes, fanned out from the shoulder: long ones above, short ones below, each a little behind the last.
    static Mesh wing(uint8_t mat) {
        Mesh m;
        m.name = "wing";
        m.mat = mat;
        auto vane = [&](float len, float wide, float turn, float z, f3 root) {
            std::vector<f2> pr;
            for (int k = 0; k <= 64; k++) {
                float u = .5f - .5f * std::cos(PI * k / 64), w = std::sqrt(std::max(0.f, u * (1 - u))) * (.72f + .56f * u);
                pr.push_back(simd_make_float2(std::max(1e-7f, wide * w), len * u));
            }
            m4 flat = ident();
            flat.columns[2].z = .34f;
            lathe(m, move(root + V(0, 0, z)) * rot(V(0, 0, 1), turn) * rot(V(1, 0, 0), -5 * DEG) * flat, pr, 96);
        };
        const int N = 6;
        for (int k = 0; k < N; k++) {
            float u = float(k) / (N - 1);
            vane(mix(40.f, 17.f, std::pow(u, .9f)) * MM, mix(10.5f, 8.f, u) * MM, -mix(38.f, 128.f, u) * DEG, -u * 3.2f * MM, V(0, -u * 7.f * MM, 0));
        }
        for (int k = 0; k < 4; k++) {  // the short ones that cover the roots
            float u = k / 3.f;
            vane(mix(21.f, 11.f, u) * MM, mix(8.5f, 7.f, u) * MM, -mix(48.f, 118.f, u) * DEG, (2.6f - u * 1.6f) * MM, V(0, -u * 6.f * MM, 0));
        }
        return m;
    }

    // One of the two sticks, from its lower left corner: dark and light pieces cut at a slant, side by side.
    static void stick(Mesh &dark, Mesh &light, float lean) {
        const int N = 6;
        const float step = W / (N - .5f), slant = lean * STICK * .8f;
        for (int k = -2; k < N + 2; k++) {
            const float a = step * (k + (lean < 0 ? .5f : 0.f)), b = a + step;
            std::vector<f2> o = {simd_make_float2(a, 0), simd_make_float2(b, 0), simd_make_float2(b + slant, STICK), simd_make_float2(a + slant, STICK)};
            for (int side = 0; side < 2; side++) {  // what stands out at the ends is cut off
                std::vector<f2> cut;
                auto in = [&](f2 p) { return side ? W - p.x : p.x; };
                for (size_t j = 0; j < o.size(); j++) {
                    const f2 p = o[j], q = o[(j + 1) % o.size()];
                    const float u = in(p), v = in(q);
                    if (u >= 0) cut.push_back(p);
                    if ((u > 0 && v < 0) || (u < 0 && v > 0)) cut.push_back(p + (q - p) * (u / (u - v)));
                }
                o = cut;
            }
            if (o.size() > 2) slab(k & 1 ? light : dark, ident(), o, 8 * MM, .35f * MM, 5);
        }
    }

    // An A of three round bars, soft like the feathers of the wings.
    static void letter(Mesh &m) {
        auto bar = [&](f3 a, f3 b, float r) {
            const f3 d = b - a;
            const float L = len(d);
            std::vector<f2> pr;
            for (int k = 0; k <= 24; k++) pr.push_back(simd_make_float2(std::max(1e-7f, r * std::sin(PI * .5f * k / 24.f)), -r * std::cos(PI * .5f * k / 24.f)));
            for (int k = 0; k <= 24; k++) pr.push_back(simd_make_float2(std::max(1e-7f, r * std::cos(PI * .5f * k / 24.f)), L + r * std::sin(PI * .5f * k / 24.f)));
            m4 flat = ident();
            flat.columns[2].z = .62f;
            lathe(m, move(a) * flat * rot(V(0, 0, 1), std::atan2(-d.x, d.y)), pr, 96);
        };
        const float r = 2.9f * MM;
        bar(V(-8.4f * MM, -9.2f * MM, 0), V(0, 9.4f * MM, 0), r);
        bar(V(8.4f * MM, -9.2f * MM, 0), V(0, 9.4f * MM, 0), r);
        bar(V(-4.6f * MM, -3.6f * MM, 0), V(4.6f * MM, -3.6f * MM, 0), r * .86f);
    }

public:
    Logo() {
        name = "emblem", title = "Gabriel by Ashen";
        frames = 1, samples = 1024, shutter = 0;
    }
    void build(Scene &s) override {
        makeMaterials(s, M);
        const uint8_t wall = s.material(mk(V(.034f, .037f, .044f), .8f, 0, 1.35f, 0, .25f));
        GMat g = mk(V(1.f, .42f, .08f), .22f, 1);
        g.emit = simd_make_float4(V(1.f, .135f, .002f) * 1.7f, 1);
        const uint8_t gold = s.material(g);
        GMat shell = mk(V(.90f, .85f, .79f), .34f, 0, 1.46f, .35f, .16f);  // no speckles: at this size they are only dirt
        shell.spec.w = .8f;
        shell.sss = simd_make_float4(.0012f, .0006f, .0004f, 0);
        const uint8_t egg = s.material(shell);
        const uint8_t brass = s.material(mk(V(1.f, .45f, .10f), .22f, 1));
        const uint8_t slate = s.material(mk(V(.016f, .018f, .022f), .38f, 0, 1.5f, .6f, .18f));
        Mesh dark, light, pin;
        dark.name = "board", light.name = "stripes", pin.name = "hinge";
        dark.mat = slate, light.mat = egg, pin.mat = brass;
        Mesh armDark = dark, armLight = light;
        rbox(dark, move(V(0, H * .5f, 0)), V(W, H, 6.5f * MM), 2.2f * MM, 8);
        Mesh lowDark = armDark, lowLight = armLight;
        stick(lowDark, lowLight, 1);
        dark.add(lowDark, move(V(-W * .5f, H + .3f * MM, 0)));
        light.add(lowLight, move(V(-W * .5f, H + .3f * MM, 0)));
        stick(armDark, armLight, -1);
        const m4 hinge = move(V(-W * .5f + 5.2f * MM, H + STICK - .2f * MM, 0));  // it holds the two sticks together
        rbox(dark, hinge * move(V(0, -.6f * MM, 0)), V(8.6f * MM, 12.5f * MM, 9.4f * MM), 1.6f * MM, 6);
        const float R = 2.5f * MM, r = .8f * MM, z = 5.6f * MM;
        std::vector<f2> pr = {simd_make_float2(1e-7f, -z)};
        for (int k = 0; k <= 12; k++) pr.push_back(simd_make_float2(R - r + r * std::cos(PI * .5f * (1 - k / 12.f)), -z + r - r * std::sin(PI * .5f * (1 - k / 12.f))));
        for (int k = 0; k <= 12; k++) pr.push_back(simd_make_float2(R - r + r * std::cos(PI * .5f * k / 12.f), z - r + r * std::sin(PI * .5f * k / 12.f)));
        pr.push_back(simd_make_float2(1e-7f, z));
        lathe(pin, hinge * rot(V(1, 0, 0), PI / 2), pr, 96);
        iPin = s.add(std::move(pin));
        iBoard = s.add(std::move(dark)), s.add(std::move(light));
        iArm = s.add(std::move(armDark)), s.add(std::move(armLight));
        Mesh sign;
        sign.name = "sign", sign.mat = egg;
        letter(sign);
        iSign = s.add(std::move(sign));
        iHalo = s.add(ring(gold, 17.f * MM, 2.0f * MM));
        iWing = s.add(wing(egg));
        iRoom = s.add(sweep(wall));
        auto rect = [&](f3 c, f3 to, float w, float h, f3 e) {
            f3 n = unit(to - c), u = unit(cross(V(0, 1, 0), n)), v = cross(n, u);
            GLight l = {};
            l.o = simd_make_float4(c, LIGHT_RECT);
            l.u = simd_make_float4(u * w * .5f, 0);
            l.v = simd_make_float4(v * h * .5f, 0);
            l.n = simd_make_float4(n, w * h);
            l.e = simd_make_float4(e, 2);
            s.light.push_back(l);
        };
        rect(V(-.40f, .30f, .24f), V(0, .03f, 0), .20f, .26f, V(1.f, .94f, .85f) * 17.f);  // the window: large and soft
        rect(V(.33f, .14f, -.06f), V(0, .03f, 0), .08f, .30f, V(1.f, .96f, .92f) * 13.f);  // two cool edges from behind
        rect(V(-.30f, .16f, -.16f), V(0, .03f, 0), .08f, .26f, V(1.f, .50f, .16f) * 9.f);
        rect(V(.10f, .22f, .45f), V(0, .04f, 0), .24f, .20f, V(1.f, .95f, .88f) * 3.2f);  // a little from the front, so that white stays white
        auto ball = [&](f3 c, float r, f3 e) {
            GLight l = {};
            l.o = simd_make_float4(c, LIGHT_SPHERE);
            l.n = simd_make_float4(r, 0, 0, 0);
            l.e = simd_make_float4(e, 0);
            s.light.push_back(l);
        };
        ball(V(0, .112f, -.200f), .026f, V(1.f, .95f, .90f) * 13.f);  // the glow behind it
        // the halo gives more light than a picture can show without burning it out. This is the rest of it
        ball(V(-3 * MM, 73.f * MM, 0), .004f, V(1.f, .30f, .04f) * 20.f);
        s.env[0] = s.env[1] = s.env[2] = simd_make_float4(.10f, .098f, .096f, 0);
    }
    void pose(Scene &s, float) override {
        s.inst.clear();
        s.put(iRoom);
        s.put(iBoard), s.put(iBoard + 1), s.put(iPin);
        const m4 arm = move(V(-W * .5f, H + STICK + .6f * MM, 0)) * rot(V(0, 0, 1), OPEN);
        s.put(iArm, arm), s.put(iArm + 1, arm);
        s.put(iSign, move(V(0, H * .5f, 3.6f * MM)));
        for (float side : {1.f, -1.f}) {
            m4 mirror = ident();
            mirror.columns[0].x = side;
            s.put(iWing, mirror * move(V(23.f * MM, 24.f * MM, -7.f * MM)) * rot(V(0, 1, 0), 14 * DEG), SKIN);
        }
        s.put(iHalo, move(V(-3 * MM, 74.f * MM, 0)) * rot(V(0, 0, 1), OPEN) * rot(V(1, 0, 0), 12 * DEG));
    }
    Camera camera(float) override {
        Camera c;
        c.at = V(0, .0395f, 0);
        c.eye = c.at + V(0, .062f, .475f);
        c.focal = 88, c.fstop = 16;
        c.focus = len(c.eye - c.at) - .012f;
        return c;
    }
    GPost look(float) override {
        GPost p = {};
        p.expo = simd_make_float4(1.42f, 1, 1, 1);
        p.bloom = simd_make_float4(.13f, .30f, 1.2f, .5f);
        p.look = simd_make_float4(1.35f, 1.12f, .0f, .06f);
        p.shadowTint = simd_make_float4(1.f, 1.f, 1.f, 1);
        p.highTint = simd_make_float4(1.02f, 1.0f, .97f, 1);
        p.film = simd_make_float4(0, 1.f, 0, 0);
        return p;
    }
};
namespace gab {
Film *makeFilm() { return new Logo(); }
}  // namespace gab
