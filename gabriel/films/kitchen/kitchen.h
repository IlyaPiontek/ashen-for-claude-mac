// The Impossible Kitchen · what every scene of the series shares: materials, egg, oak table, and the room behind it.
#pragma once
#include "gabriel.h"
using namespace gab;
constexpr float MM = .001f;

struct Mats {
    uint8_t oak, ash, steel, white, raw, egg, cab, brass, counter, tile, copper, chrome, navy, stripe, glass, board, board2, floor, wall,
        leaf, clay, dark, linen, bulb, fresh, water, cream, iron;
};
void makeMaterials(Scene &, Mats &);
inline GMat mk(f3 base, float rough, float metal = 0, float ior = 1.5f, float coat = 0, float coatRough = .1f) {
    GMat m = {};
    m.base = simd_make_float4(base, rough);
    m.emit = simd_make_float4(0, 0, 0, metal);
    m.spec = simd_make_float4(ior, coat, coatRough, 0);
    m.sss = simd_make_float4(.001f, .001f, .001f, 0);
    return m;
}
inline GMat tx(GMat m, uint32_t tex, uint32_t seed = 1, f4 tp = simd_make_float4(0, 0, 0, 0), uint32_t flags = 0) {
    m.tex = simd_make_uint4(tex, seed, flags, 0);
    m.tp = tp;
    return m;
}
// Which materials are asked in advance, and how finely.
void bakePlane(Scene &, uint8_t mat, float x0, float z0, float x1, float z1, float texel);
void bakeTurned(Scene &, uint8_t mat, float x0, float x1, int w, int h, const std::function<f3(float, float, f3 &)> &at);

// ---- the egg: Narushin's formula, blunt end towards -X, lying on its side -----------------------
struct Egg {
    float L = 57.f * MM, B = 44.6f * MM, w = 2.3f * MM;
    float r(float x) const {
        float q = std::max(0.f, (L * L - 4 * x * x) / (L * L - 8 * w * x + 4 * w * w));
        return .5f * B * std::sqrt(q);
    }
    float sd(f3 p) const;
    f3 grad(f3 p) const;
};
Mesh eggMesh(const Egg &, uint8_t mat);

// ---- the set ------------------------------------------------------------------------------------
constexpr float PLANK = 134 * MM, TABLE_Z = 82 * MM;  // plank width; where the strike point sits in table space
struct Dent {
    float depth, radius;
};  // pressed into the oak by the blow
void buildTable(Scene &, const Mats &, const Dent &, int &before, int &after, int &rest);
int buildSplitTable(Scene &, const Mats &, float gap, const std::function<float(float, float)> &height);
void buildKitchen(Scene &, const Mats &, int &solid, int &glass);
const f3 LAMP = V(.835f, .345f, -2.66f), CANDLE = V(-.615f, .262f, -2.52f);  // the two warm notes in the blur

// ---- the rest of the room, for a camera that walks around the table ---------------------------------
struct Opening {  // in the wall on the left or on the right: where along the wall, and how high
    float z0, z1, y0, y1;
};
constexpr float ROOM_L = -1.90f;  // face of the wall on the left
constexpr Opening WINDOW_A = {-1.61f, .09f, .10f, 1.72f}, WINDOW_B = {-2.88f, -1.99f, .32f, 1.24f}, DOOR_C = {.95f, 2.35f, -.73f, 1.42f},
                  HALL_D = {-2.25f, -1.50f, -.74f, 1.25f};
const f3 DRESSER_LAMP = V(.80f, .400f, 2.34f);
int buildRoom(Scene &, const Mats &);
// Light through an opening in the wall at x, facing along nx. pane.x > 0: with glazing bars.
void opening(Scene &, const Opening &, float x, float nx, f3 radiance, f4 pane);
