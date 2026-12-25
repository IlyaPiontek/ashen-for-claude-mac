// The Impossible Kitchen · the other three walls, for shots that walk around the table.
// Every light of the scene has a place to come from: two windows and a curtained garden door on the left, a warm hall on the
// right, a lamp on the dresser. All of it is only ever seen out of focus, so the shapes are right and the details are few.
#include "kitchen.h"

static std::vector<f2> P2(std::initializer_list<std::pair<float, float>> l, int n = 6) {
    std::vector<f2> v;
    for (auto &p : l) v.push_back(simd_make_float2(p.first, p.second) * MM);
    return n > 1 ? curve2(v, n) : v;
}
int buildRoom(Scene &s, const Mats &m) {
    Mesh k;
    k.name = "room";
    Rng R(31);
    const float FL = -.75f, TOP = 1.85f, L = ROOM_L, RT = 2.70f, BACK = 2.62f, FRONT = -3.02f;
    GMat w = tx(mk(V(.60f, .585f, .55f), .85f), TEX_PLASTER, 19);
    const uint8_t plaster = s.material(w);
    const uint8_t white = s.material(tx(mk(V(.66f, .65f, .62f), .38f, 0, 1.5f, .3f, .2f), TEX_PAINT, 23, simd_make_float4(0, 0, 0, 0)));
    const uint8_t blue = s.material(mk(V(.075f, .125f, .20f), .92f));
    GMat veil = tx(mk(V(.80f, .79f, .76f), .9f), TEX_NONE, 0, simd_make_float4(.55f, 0, 0, 0), 8);
    const uint8_t linen = s.material(veil);
    const uint8_t gold = s.material(mk(V(.62f, .42f, .14f), .55f)), red = s.material(mk(V(.34f, .070f, .045f), .5f)),
                  lemon = s.material(mk(V(.74f, .52f, .07f), .42f)), sage = s.material(mk(V(.20f, .25f, .17f), .7f)),
                  ink = s.material(mk(V(.05f, .07f, .10f), .6f)), paper = s.material(mk(V(.68f, .63f, .53f), .8f));
    auto box = [&](uint8_t mt, f3 a, f3 b, float r = .004f) {
        k.mat = mt;
        rbox(k, move((a + b) * .5f), simd_abs(b - a), r, 2);
    };
    // floor, ceiling with beams, walls with their openings
    box(m.floor, V(-2.1f, FL - .04f, 1.2f), V(2.9f, FL, 2.9f));
    box(plaster, V(-2.1f, TOP, FRONT - .1f), V(2.9f, TOP + .06f, BACK + .2f));
    for (int i = 0; i < 5; i++) box(m.board2, V(-2.0f, TOP - .13f, -2.3f + i * 1.12f), V(2.8f, TOP + .01f, -2.17f + i * 1.12f), .008f);
    struct Hole {
        float z0, z1, y0, y1;
    };
    const Hole H[3] = {{WINDOW_B.z0, WINDOW_B.z1, WINDOW_B.y0, WINDOW_B.y1}, {WINDOW_A.z0, WINDOW_A.z1, WINDOW_A.y0, WINDOW_A.y1},
        {DOOR_C.z0, DOOR_C.z1, DOOR_C.y0, DOOR_C.y1}};
    float at = FRONT - .1f;
    for (auto &h : H) {
        box(plaster, V(L - .16f, FL, at), V(L, TOP, h.z0));
        box(plaster, V(L - .16f, FL, h.z0), V(L, h.y0, h.z1));
        box(plaster, V(L - .16f, h.y1, h.z0), V(L, TOP, h.z1));
        // casing around the opening, and a sill to put things on
        const float c = .055f;
        box(white, V(L - .10f, h.y0 - .0f, h.z0 - c), V(L + .016f, h.y1 + c, h.z0 + .012f), .003f);
        box(white, V(L - .10f, h.y0 - .0f, h.z1 - .012f), V(L + .016f, h.y1 + c, h.z1 + c), .003f);
        box(white, V(L - .10f, h.y1 - .012f, h.z0 - c), V(L + .018f, h.y1 + c, h.z1 + c), .003f);
        if (h.y0 > FL + .1f) box(white, V(L - .10f, h.y0 - .03f, h.z0 - .09f), V(L + .10f, h.y0, h.z1 + .09f), .005f);
        at = h.z1;
    }
    box(plaster, V(L - .16f, FL, at), V(L, TOP, BACK + .2f));
    box(plaster, V(L - .1f, FL, BACK), V(RT + .1f, TOP, BACK + .1f));
    box(plaster, V(RT, FL, .15f), V(RT + .1f, TOP, BACK + .1f));
    box(white, V(L, FL, BACK - .018f), V(RT, FL + .12f, BACK));
    box(white, V(RT - .018f, FL, -1.2f), V(RT, FL + .12f, BACK));

    auto turned = [&](uint8_t mt, const m4 &X, std::initializer_list<std::pair<float, float>> p, int seg = 40, int n = 5) {
        k.mat = mt;
        lathe(k, X, P2(p, n), seg);
    };
    auto bowl = [&](uint8_t mt, f3 p, float sc) {
        turned(mt, move(p) * scale(sc),
            {{.01f, 3}, {38, 3}, {40, 0}, {45, 0}, {47, 6}, {70, 22}, {95, 55}, {108, 96}, {110, 100}, {107.5f, 101}, {104, 97}, {91, 57},
                {66, 26}, {40, 12}, {.01f, 10}},
            48);
    };
    auto dish = [&](uint8_t mt, const m4 &X, float r) {
        turned(mt, X, {{.01f, 2}, {r * .55f, 0}, {r * .60f, 3}, {r * .95f, 11}, {r, 14}, {r * .97f, 15}, {r * .6f, 6}, {.01f, 5}}, 48);
    };
    auto jar = [&](uint8_t mt, uint8_t lid, f3 p, float r, float h) {
        turned(
            mt, move(p), {{.01f, 0}, {r * .9f, 0}, {r, 6}, {r, h * .78f}, {r * .82f, h * .9f}, {r * .8f, h * .92f}, {.01f, h * .92f}}, 36);
        turned(lid, move(p + V(0, h * .92f * MM, 0)), {{.01f, 0}, {r * .84f, 0}, {r * .84f, 14}, {r * .2f, 18}, {.01f, 18}}, 36, 1);
    };
    auto pot = [&](f3 p, float sc, int leaves, float tall) {
        turned(m.clay, move(p) * scale(sc), {{.01f, 0}, {42, 0}, {58, 84}, {63, 84}, {64, 104}, {58, 104}, {54, 88}, {.01f, 86}}, 36, 1);
        for (int i = 0; i < leaves; i++) {
            f3 d = R.dir();
            d.y = std::fabs(d.y) * tall;
            const f3 c = p + V(0, .10f * sc, 0) + d * (std::cbrt(R.f()) * .13f * sc);
            const float a = R.f(.014f, .030f) * sc;
            const m4 X = move(c) * rot(R.dir(), R.f(0, 6));
            k.mat = m.leaf;
            uint32_t v[4];
            const f3 q[4] = {V(-a, 0, 0), V(0, .3f * a, .55f * a), V(a, 0, 0), V(0, .3f * a, -.55f * a)};
            for (int j = 0; j < 4; j++) v[j] = k.v(pt(X, q[j]), dir(X, V(0, 1, 0)));
            k.t(v[0], v[1], v[2]);
            k.t(v[0], v[2], v[3]);
        }
    };
    // hangs in the y-z plane
    auto cloth = [&](uint8_t mt, float x, float z0, float z1, float y0, float y1, float folds, float deep, float gather) {
        k.mat = mt;
        const int nz = 90, ny = 14;
        std::vector<uint32_t> id;
        const float ph = R.f(0, 6);
        auto P = [&](float u, float v) {
            const float a = u * folds * TAU + ph + .7f * std::sin(u * 5 + v),
                        z = mix(mix(z0, z1, u), mix(z0, z1, .5f) + (u - .5f) * (z1 - z0) * (1 - gather), step01(0, 1, v));
            return V(x + deep * std::sin(a) * mix(.55f, 1.f, v), mix(y1, y0, v), z + deep * .35f * std::cos(a * 1.3f));
        };
        for (int j = 0; j <= ny; j++)
            for (int i = 0; i <= nz; i++) {
                const float u = float(i) / nz, v = float(j) / ny, e = 1e-3f;
                const f3 p = P(u, v), n = unit(cross(P(u, v + e) - p, P(u + e, v) - p));
                id.push_back(k.v(p, n));
            }
        for (int j = 0; j < ny; j++)
            for (int i = 0; i < nz; i++)
                k.q(id[j * (nz + 1) + i], id[j * (nz + 1) + i + 1], id[(j + 1) * (nz + 1) + i + 1], id[(j + 1) * (nz + 1) + i]);
    };
    // the window: blue linen on either side, herbs on the sill
    {
        const Opening &a = WINDOW_A;
        k.mat = m.iron;
        tube(k, ident(), {V(L + .09f, a.y1 + .07f, a.z0 - .42f), V(L + .09f, a.y1 + .07f, a.z1 + .42f)}, [](float) { return .011f; }, 12);
        cloth(blue, L + .085f, a.z0 - .36f, a.z0 - .02f, FL + .06f, a.y1 + .065f, 6, .030f, .25f);
        cloth(blue, L + .085f, a.z1 + .02f, a.z1 + .36f, FL + .06f, a.y1 + .065f, 6, .030f, .25f);
        pot(V(L + .02f, a.y0, a.z0 + .20f), 1.05f, 170, 1.4f);
        pot(V(L + .02f, a.y0, a.z0 + .46f), .85f, 120, .9f);
        turned(m.stripe, move(V(L + .03f, a.y0, a.z1 - .23f)),
            {{.01f, 1}, {52, 0}, {60, 8}, {64, 60}, {50, 118}, {40, 150}, {46, 176}, {42, 176}, {36, 150}, {.01f, 140}}, 44);
        pot(V(L + .02f, a.y0, a.z1 - .02f), .9f, 120, 1.1f);
    }
    // the garden door
    {
        const Opening &d = DOOR_C;
        const float zm = (d.z0 + d.z1) * .5f;
        for (float z : {d.z0 + .03f, zm - .035f, zm + .035f, d.z1 - .03f})
            box(white, V(L - .055f, d.y0, z - .032f), V(L - .015f, d.y1, z + .032f), .004f);
        for (float y : {d.y0 + .10f, d.y0 + .62f, d.y0 + 1.10f, d.y0 + 1.58f, d.y1 - .03f})
            box(white, V(L - .052f, y - (y < d.y0 + .2f ? .10f : .016f), d.z0), V(L - .018f, y + .016f, d.z1), .004f);
        cloth(blue, L + .085f, d.z1 - .10f, d.z1 + .20f, FL + .03f, d.y1 + .12f, 6, .032f, .30f);
        cloth(blue, L + .085f, d.z0 - .20f, d.z0 + .10f, FL + .03f, d.y1 + .12f, 6, .032f, .30f);
        k.mat = m.iron;
        tube(k, ident(), {V(L + .09f, d.y1 + .125f, d.z0 - .26f), V(L + .09f, d.y1 + .125f, d.z1 + .24f)}, [](float) { return .011f; }, 12);
    }
    // the wall on the right: a sideboard, shelves over it, copper on hooks, and the door to the hall
    {
        const float z0 = -1.05f, z1 = 1.25f, d = .44f, y = .16f;
        box(m.cab, V(RT - d + .02f, FL + .10f, z0 + .02f), V(RT, y - .035f, z1 - .02f));
        box(m.dark, V(RT - d + .06f, FL, z0 + .04f), V(RT, FL + .10f, z1 - .04f));
        box(m.counter, V(RT - d - .01f, y - .035f, z0), V(RT, y, z1), .006f);
        for (int i = 0; i < 4; i++) {
            const float a = mix(z0, z1, i / 4.f) + .03f, b = mix(z0, z1, (i + 1) / 4.f) - .03f;
            box(m.cab, V(RT - d, FL + .13f, a), V(RT - d + .02f, y - .26f, b), .003f);
            box(m.cab, V(RT - d, y - .235f, a), V(RT - d + .02f, y - .055f, b), .003f);
            k.mat = m.brass;
            lathe(k, move(V(RT - d, y - .145f, (a + b) * .5f)) * rot(V(0, 0, 1), PI / 2),
                P2({{.01f, 0}, {5, 0}, {5, 8}, {13, 14}, {15, 20}, {10, 26}, {.01f, 27}}), 20);
        }
        for (int r = 0; r < 2; r++) {
            const float ys = .62f + r * .40f;
            box(m.board, V(RT - .24f, ys, z0 + .08f), V(RT, ys + .028f, z1 - .08f), .004f);
            for (float z : {z0 + .30f, z1 - .30f}) box(m.iron, V(RT - .20f, ys - .12f, z - .01f), V(RT - .006f, ys, z + .01f), .002f);
            float z = z0 + .18f;
            while (z < z1 - .2f) {
                const f3 p = V(RT - .12f, ys + .028f, z);
                const int what = int(R.u() % 6);
                if (what == 0) jar(m.cream, m.board, p, 48, 170), z += .13f;
                else if (what == 1) {
                    for (int i = 0; i < 6; i++) dish(i % 2 ? m.cream : m.navy, move(p + V(0, .012f * i, 0)), 98);
                    z += .23f;
                } else if (what == 2) bowl(R.chance(.5f) ? m.stripe : m.cream, p, .78f), z += .19f;
                else if (what == 3) jar(R.chance(.5f) ? gold : sage, m.chrome, p, 40, 140), z += .11f;
                else if (what == 4) jar(m.navy, m.brass, p, 55, 200), z += .15f;
                else {
                    for (int i = 0; i < 5; i++) {
                        const float t = R.f(.018f, .036f), h = R.f(.17f, .24f);
                        const uint8_t c[5] = {red, ink, paper, sage, gold};
                        box(c[R.u() % 5], V(RT - .19f, ys + .028f, z - .05f), V(RT - .03f, ys + .028f + h, z - .05f + t), .002f);
                        z += t + .002f;
                    }
                    z += .07f;
                }
            }
        }
        k.mat = m.iron;
        tube(k, ident(), {V(RT - .06f, .50f, z0 + .15f), V(RT - .06f, .50f, z1 - .15f)}, [](float) { return .006f; }, 10);
        for (int i = 0; i < 5; i++) {
            const float r = 58 + 11 * i, z = z0 + .30f + i * .36f;
            const m4 X = move(V(RT - .075f, .50f - .05f - r * MM * 1.5f, z)) * rot(V(0, 0, 1), PI / 2);
            turned(i % 2 ? m.iron : m.copper, X, {{.01f, 1}, {r - 8, 1}, {r, 10}, {r + 5, 44}, {r + 3, 45}, {r - 3, 12}, {.01f, 5}}, 40);
            k.mat = m.iron;
            tube(k, ident(), {V(RT - .06f, .50f, z), V(RT - .068f, .50f - .05f - r * MM * .5f, z)}, [](float) { return .008f; }, 8, .5f);
        }
        bowl(m.board, V(RT - .22f, y, -.30f), 1.5f);
        for (int i = 0; i < 9; i++) {
            const float a = i * 2.4f, r = i < 6 ? .085f : .035f;
            k.mat = i % 3 == 0 ? m.leaf : lemon;
            lathe(k, move(V(RT - .22f + r * std::cos(a), y + (i < 6 ? .12f : .17f), -.30f + r * std::sin(a))) * rot(R.dir(), R.f(0, 6)),
                P2({{.01f, -40}, {14, -34}, {29, -14}, {31, 4}, {20, 28}, {.01f, 40}}), 20);
        }
        turned(m.cream, move(V(RT - .24f, y, .42f)), {{.01f, 1}, {75, 0}, {86, 12}, {88, 90}, {70, 150}, {74, 160}, {60, 168}, {.01f, 172}},
            48);
        jar(m.copper, m.copper, V(RT - .16f, y, .95f), 60, 190);
        pot(V(RT - .20f, y, -.82f), 1.2f, 220, 1.3f);
        // the hall: its casing, and the door standing open into the room
        const Opening &h = HALL_D;
        const float c = .07f;
        box(white, V(RT - .022f, FL, h.z0 - c), V(RT + .01f, h.y1 + c, h.z0), .003f);
        box(white, V(RT - .022f, FL, h.z1), V(RT + .01f, h.y1 + c, h.z1 + c), .003f);
        box(white, V(RT - .022f, h.y1, h.z0 - c), V(RT + .01f, h.y1 + c, h.z1 + c), .003f);
    }
    // the wall we never look at for long: a dresser with the good plates, pictures, a lamp that somebody left on
    {
        const float x0 = -.75f, x1 = 1.05f, z = BACK, y = .12f;
        box(m.board2, V(x0, FL + .06f, z - .50f), V(x1, y - .03f, z));
        box(m.board2, V(x0 - .02f, y - .03f, z - .53f), V(x1 + .02f, y, z), .006f);
        for (int i = 0; i < 4; i++) {
            const float a = mix(x0, x1, i / 4.f) + .02f, b = mix(x0, x1, (i + 1) / 4.f) - .02f;
            box(m.board2, V(a, FL + .10f, z - .515f), V(b, y - .27f, z - .50f), .004f);
            box(m.board2, V(a, y - .245f, z - .515f), V(b, y - .05f, z - .50f), .004f);
            k.mat = m.brass;
            lathe(k, move(V((a + b) * .5f, y - .145f, z - .515f)) * rot(V(1, 0, 0), -PI / 2),
                P2({{.01f, 0}, {5, 0}, {5, 8}, {13, 14}, {15, 20}, {10, 26}, {.01f, 27}}), 20);
        }
        box(m.board2, V(x0, y, z - .02f), V(x1, 1.45f, z));
        for (float x : {x0, x1 - .03f}) box(m.board2, V(x, y, z - .27f), V(x + .03f, 1.45f, z));
        box(m.board2, V(x0 - .04f, 1.42f, z - .31f), V(x1 + .04f, 1.47f, z), .008f);
        for (int r = 0; r < 3; r++) {
            const float ys = .50f + r * .32f;
            box(m.board2, V(x0, ys, z - .26f), V(x1, ys + .022f, z));
            for (int i = 0; i < 6; i++) {
                const float x = mix(x0 + .17f, x1 - .17f, i / 5.f);
                if (R.chance(.14f)) continue;
                const uint8_t c[4] = {m.navy, m.cream, m.stripe, m.navy};
                dish(c[(i + r) % 4], move(V(x, ys + .022f + .108f, z - .055f)) * rot(V(1, 0, 0), -PI / 2 - .20f), 112 - 8.f * r);
            }
            for (int i = 0; i < 9; i++) {  // cups on hooks
                if (r == 2 || R.chance(.25f)) continue;
                const float x = mix(x0 + .10f, x1 - .10f, i / 8.f);
                turned(i % 3 ? m.cream : m.navy, move(V(x, ys - .095f, z - .20f)) * rot(V(1, 0, 0), .35f),
                    {{.01f, 2}, {22, 0}, {30, 10}, {36, 40}, {38, 66}, {35, 66}, {30, 20}, {.01f, 8}}, 28);
            }
        }
        bowl(m.stripe, V(-.45f, y, z - .28f), 1.15f);
        jar(m.navy, m.brass, V(-.16f, y, z - .24f), 60, 210);
        jar(m.cream, m.board, V(.02f, y, z - .22f), 50, 165);
        // the lamp on the dresser
        const f3 l = DRESSER_LAMP;
        turned(m.brass, move(V(l.x, y, l.z)), {{.01f, 1}, {70, 0}, {74, 6}, {60, 16}, {16, 26}, {9, 60}, {9, 230}, {.01f, 232}}, 40);
        k.mat = m.bulb;
        lathe(k, move(l), P2({{.01f, -25}, {16, -20}, {25, 0}, {20, 18}, {10, 32}, {.01f, 34}}), 32);
        k.mat = linen;
        lathe(k, move(l), P2({{150, -90}, {100, 95}, {99, 95}, {149, -90}}, 1), 56);
        auto frame = [&](float x, float yc, float a, float b, uint8_t f, uint8_t in, uint8_t mark) {
            box(f, V(x - a, yc - b, z - .025f), V(x + a, yc + b, z - .001f), .004f);
            box(paper, V(x - a + .025f, yc - b + .025f, z - .028f), V(x + a - .025f, yc + b - .025f, z - .02f), .001f);
            box(in, V(x - a * .62f, yc - b * .62f, z - .030f), V(x + a * .62f, yc + b * .62f, z - .022f), .001f);
            box(mark, V(x - a * .40f, yc - b * .10f, z - .032f), V(x + a * .35f, yc + b * .38f, z - .024f), .001f);
        };
        frame(-1.32f, .82f, .24f, .32f, m.dark, sage, gold);
        frame(-1.30f, .16f, .19f, .15f, m.board, ink, paper);
        frame(1.62f, .90f, .20f, .27f, m.board, red, paper);
        frame(2.12f, .74f, .22f, .20f, m.dark, ink, gold);
        // a chair by the wall
        for (int i = 0; i < 4; i++)
            box(m.board, V(1.66f + (i & 1) * .38f, FL, z - .55f + (i >> 1) * .38f),
                V(1.70f + (i & 1) * .38f, (i >> 1) ? .22f : FL + .45f, z - .51f + (i >> 1) * .38f), .006f);
        box(m.board, V(1.64f, FL + .43f, z - .57f), V(2.10f, FL + .465f, z - .11f), .01f);
        for (int i = 0; i < 3; i++) box(m.board, V(1.70f, -.14f + i * .13f, z - .165f), V(2.04f, -.07f + i * .13f, z - .145f), .006f);
    }
    {  // a pendant over the far end of the room
        const f3 p = V(1.75f, 1.05f, 1.35f);
        k.mat = m.dark;
        tube(k, ident(), {p + V(0, .20f, 0), V(p.x, TOP, p.z)}, [](float) { return .004f; }, 8);
        turned(m.navy, move(p), {{190, -10}, {192, -6}, {180, 60}, {110, 130}, {40, 170}, {36, 205}, {.01f, 208}}, 64);
        turned(m.cream, move(p), {{188, -9}, {176, 58}, {106, 126}, {36, 164}, {.01f, 166}}, 64);
    }
    return s.add(std::move(k));
}

// ---- light that comes from those openings ----------------------------------------------------------
void opening(Scene &s, const Opening &o, float x, float nx, f3 e, f4 pane) {
    GLight l = {};
    l.o = simd_make_float4(x, (o.y0 + o.y1) * .5f, (o.z0 + o.z1) * .5f, LIGHT_RECT);
    l.u = simd_make_float4(0, 0, (o.z1 - o.z0) * .5f * -nx, pane.x > 0 ? 1 : 0);
    l.v = simd_make_float4(0, (o.y1 - o.y0) * .5f, 0, 0);
    l.n = simd_make_float4(nx, 0, 0, (o.z1 - o.z0) * (o.y1 - o.y0));
    l.e = simd_make_float4(e, 1);
    l.p = pane;
    s.light.push_back(l);
}
