// The logo of GABRIEL · the stubborn egg has become an angel. One picture, drawn by the engine it stands for.
//   app/icon/make.sh   draws it large, cuts it to the shape of a Mac icon and puts it where the app is built from
// There is no film.cpp here on purpose: the app lists films by that name, and this is none.
#include "kitchen.h"

class Logo : public Film {
    Egg E;
    Mats M;
    int iEgg = 0, iHalo = 0, iRoom = 0, iWing = 0;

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

public:
    Logo() {
        name = "logo", title = "Gabriel";
        frames = 1, samples = 1024, shutter = 0;
    }
    void build(Scene &s) override {
        makeMaterials(s, M);
        const uint8_t wall = s.material(mk(V(.0075f, .046f, .066f), .8f, 0, 1.35f, 0, .25f));
        GMat g = mk(V(1.f, .66f, .24f), .22f, 1);
        g.emit = simd_make_float4(V(1.f, .30f, .020f) * 2.1f, 1);
        const uint8_t gold = s.material(g);
        GMat shell = mk(V(.90f, .85f, .79f), .34f, 0, 1.46f, .35f, .16f);  // no speckles: at this size they are only dirt
        shell.spec.w = .8f;
        shell.sss = simd_make_float4(.0012f, .0006f, .0004f, 0);
        const uint8_t egg = s.material(shell);
        iEgg = s.add(eggMesh(E, egg));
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
        rect(V(-.40f, .30f, .24f), V(0, .03f, 0), .18f, .24f, V(1.f, .94f, .85f) * 16.f);  // the window: large and soft
        rect(V(.33f, .14f, -.06f), V(0, .03f, 0), .08f, .30f, V(.30f, .80f, 1.f) * 16.f);  // two cool edges from behind
        rect(V(-.30f, .16f, -.16f), V(0, .03f, 0), .08f, .26f, V(.35f, .85f, 1.f) * 8.f);
        auto ball = [&](f3 c, float r, f3 e) {
            GLight l = {};
            l.o = simd_make_float4(c, LIGHT_SPHERE);
            l.n = simd_make_float4(r, 0, 0, 0);
            l.e = simd_make_float4(e, 0);
            s.light.push_back(l);
        };
        ball(V(0, .112f, -.200f), .026f, V(.05f, .66f, 1.f) * 27.f);  // the glow behind it
        // the halo gives more light than a picture can show without burning it out. This is the rest of it
        ball(V(0, 68.f * MM, 0), .004f, V(1.f, .47f, .10f) * 20.f);
        s.env[0] = s.env[1] = s.env[2] = simd_make_float4(.085f, .10f, .11f, 0);
    }
    void pose(Scene &s, float) override {
        s.inst.clear();
        s.put(iRoom);
        s.put(iEgg, move(V(0, E.L * .5f, 0)) * rot(V(0, 0, 1), -90 * DEG), SKIN);
        for (float side : {1.f, -1.f}) {
            m4 mirror = ident();
            mirror.columns[0].x = side;
            s.put(iWing, mirror * move(V(14.f * MM, 27.f * MM, -9.f * MM)) * rot(V(0, 1, 0), 14 * DEG), SKIN);
        }
        s.put(iHalo, move(V(0, 69.f * MM, 0)) * rot(V(0, 0, 1), -9 * DEG) * rot(V(1, 0, 0), 12 * DEG));
    }
    Camera camera(float) override {
        Camera c;
        c.at = V(0, .0385f, 0);
        c.eye = c.at + V(0, .066f, .47f);
        c.focal = 88, c.fstop = 16;
        c.focus = len(c.eye - c.at) - .012f;
        return c;
    }
    GPost look(float) override {
        GPost p = {};
        p.expo = simd_make_float4(1.42f, 1, 1, 1);
        p.bloom = simd_make_float4(.13f, .30f, 1.2f, .5f);
        p.look = simd_make_float4(1.35f, 1.12f, .0f, .06f);
        p.shadowTint = simd_make_float4(.94f, 1.0f, 1.06f, 1);
        p.highTint = simd_make_float4(1.02f, 1.0f, .97f, 1);
        p.film = simd_make_float4(0, 1.f, 0, 0);
        return p;
    }
};
namespace gab {
Film *makeFilm() { return new Logo(); }
}  // namespace gab
