// Starter · an egg rocks to rest on the oak table while the camera comes closer. Every new film begins as a copy of this file.
//   ./gabriel new my-film "My Film"   makes films/my-film/film.cpp from it
// Replace the egg with what the film is about. Things: Mesh, lathe, rbox, sdfMesh in engine/geo.h. Surfaces: kitchen.h.
// When it grows, look at films/stubborn-egg/ for physics, marks, sound and a longer camera move.
#include "kitchen.h"

constexpr int FRAMES = 120;  // 5 seconds
constexpr float FPS = 24;

class Starter : public Film {
    Mats M;
    Egg E;
    int iTable[2], iRest, iKitchen, iGlass, iEgg;
    static constexpr float SINK = .055f;  // the kitchen stands a little lower than the table, so that it stays in frame

public:
    Starter() {
        name = "starter";
        title = "Starter";
        frames = FRAMES;
        fps = FPS;
        benchFrames = "0,60";
    }

    // ---- what there is: built once ------------------------------------------------------------------
    void build(Scene &s) override {
        makeMaterials(s, M);
        buildTable(s, M, {.0f, .004f}, iTable[0], iTable[1], iRest);
        buildKitchen(s, M, iKitchen, iGlass);
        iEgg = s.add(eggMesh(E, M.egg));
        light(s);
    }

    void light(Scene &s) {
        auto window = [&](f3 at, f3 to, float w, float h, f3 e, f4 pane, float isWindow) {
            f3 n = unit(to - at), u = unit(cross(V(0, 1, 0), n)), v = cross(n, u);
            GLight l = {};
            l.o = simd_make_float4(at, LIGHT_RECT);
            l.u = simd_make_float4(u * w * .5f, isWindow);
            l.v = simd_make_float4(v * h * .5f, 0);
            l.n = simd_make_float4(n, w * h);
            l.e = simd_make_float4(e, 1);
            l.p = pane;
            s.light.push_back(l);
        };
        auto lamp = [&](f3 at, float r, f3 e) {
            GLight l = {};
            l.o = simd_make_float4(at, LIGHT_SPHERE);
            l.n = simd_make_float4(r, 0, 0, 0);
            l.e = simd_make_float4(e, 0);
            s.light.push_back(l);
        };
        // the main light: a tall window on the left
        window(V(-1.30f, .62f, -.52f), V(0, .05f, -.02f), 1.05f, 1.15f, V(.80f, .93f, 1.12f) * 14.f, simd_make_float4(3, 4, .035f, .30f), 1);
        {  // low morning sun through a small window: one warm blade across the oak and the egg
            const f3 d = unit(V(-.80f, .42f, .16f)), n = unit(V(-d.x, 0, -d.z)), u = unit(cross(V(0, 1, 0), n));
            const float W = .075f, H = .090f;            // half its width and height
            const f3 c = d * (.350f / d.y) + V(0, .015f, 0);  // the light through its middle meets the egg
            GLight l = {};
            l.o = simd_make_float4(d, LIGHT_SUN);
            l.u = simd_make_float4(u * W, 1);
            l.v = simd_make_float4(V(0, H, 0), 0);
            l.n = simd_make_float4(.0080f, c.x, c.y, c.z);
            l.e = simd_make_float4(V(1.f, .75f, .48f) * 50000.f, 0);
            l.p = simd_make_float4(2, 1, .020f, 0);
            s.light.push_back(l);
        }
        // a warm edge from the back right
        window(V(1.25f, .70f, -1.15f), V(.05f, .05f, 0), .30f, .85f, V(1.f, .62f, .32f) * 16.f, simd_make_float4(0, 0, 0, .8f), 0);
        // a window for the kitchen behind
        window(V(-1.95f, .62f - SINK, -1.75f), V(.15f, .18f - SINK, -2.75f), .95f, .85f, V(.80f, .93f, 1.10f) * 10.5f,
            simd_make_float4(2, 3, .04f, .35f), 1);
        lamp(LAMP - V(0, SINK, 0), .019f, V(1.f, .52f, .185f) * 230.f);
        lamp(CANDLE - V(0, SINK, 0), .0095f, V(1.f, .52f, .185f) * 420.f);
        s.env[0] = simd_make_float4(.040f, .043f, .047f, 0);
        s.env[1] = simd_make_float4(.028f, .027f, .026f, 0);
        s.env[2] = simd_make_float4(.010f, .008f, .007f, 0);
        // The set stands still, so its light is learned once. Whatever moves must stay inside this box, with its shadow.
        s.patch = .05f;
        s.live[0] = V(-.3f, -.05f, -.3f);
        s.live[1] = V(.3f, .4f, .3f);
    }

    // ---- where everything is at second t: never ask what was before -----------------------------------
    void pose(Scene &s, float t) override {
        s.inst.clear();
        const m4 table = move(V(0, 0, -TABLE_Z)), room = move(V(0, -SINK, 0));
        s.put(iTable[0], table);
        s.put(iRest, table);
        s.put(iKitchen, room);
        s.put(iGlass, room, GLASS);
        // the egg rolls without slipping, a little less each time
        const float R = E.B * .5f, a = .55f * std::exp(-t * .75f) * std::cos(t * 4.4f);
        s.put(iEgg, move(V(0, R, a * R)) * rot(V(0, 1, 0), -28 * DEG) * rot(V(1, 0, 0), a), SKIN);
        s.inst.back().id = 1;  // everything that moves has its own number
    }

    Camera camera(float t) override {
        const float k = step01(0, FRAMES / FPS, t), away = mix(.72f, .46f, k), around = mix(10.f, -8.f, k) * DEG, up = mix(4.f, 7.f, k) * DEG;
        Camera c;
        c.at = V(0, mix(.072f, .044f, k), 0);
        c.eye = c.at + V(std::sin(around) * std::cos(up), std::sin(up), std::cos(around) * std::cos(up)) * away;
        c.focal = 85;
        c.fstop = 8;
        c.focus = len(c.eye - V(0, E.B * .5f, E.B * .35f));
        return c;
    }

    GPost look(float) override {
        GPost p = {};
        p.expo = simd_make_float4(1.48f, 1, 1, 1);
        p.bloom = simd_make_float4(.045f, .15f, 1.7f, .70f);
        p.look = simd_make_float4(1.40f, 1.10f, .0015f, .06f);
        p.shadowTint = simd_make_float4(.92f, 1.0f, 1.08f, 1);
        p.highTint = simd_make_float4(1.03f, 1.0f, .955f, 1);
        p.film = simd_make_float4(.017f, .62f, .0020f, 0);
        return p;
    }
};
namespace gab {
Film *makeFilm() { return new Starter(); }
}  // namespace gab
