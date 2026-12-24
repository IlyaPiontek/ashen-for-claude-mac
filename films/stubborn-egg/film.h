// The Stubborn Egg · scene one of The Impossible Kitchen. Shared numbers and parts.
#pragma once
#include "gabriel.h"
using namespace gab;
constexpr float MM = .001f;

struct Mats {
    uint8_t oak, ash, steel, white, raw, egg, cab, brass, counter, tile, copper, chrome, navy, stripe, glass, board, board2, floor, wall,
        leaf, clay, dark, linen, bulb, fresh, water, cream, iron;
};
void makeMaterials(Scene &, Mats &);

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
void buildKitchen(Scene &, const Mats &, int &solid, int &glass);
const f3 LAMP = V(.835f, .345f, -2.66f), CANDLE = V(-.615f, .262f, -2.52f);  // the two warm notes in the blur

// ---- the hammer: a porcelain shell that looks like forged steel ----------------------------------
// Head space: origin in the eye, face towards -Y, claws towards +Y, handle leaves along +X.
constexpr float FACE_Y = -64 * MM, WALL = 2.1f * MM;
float headSdf(f3 p);  // outer surface of the head
float handleSdf(f3 p);
Mesh handleMesh(const Mats &);
f3 handlePoint(float x, float turn, f3 &n);  // millimetres along the handle, angle around it
void bakeMaps(Scene &, const Mats &, const Egg &);
