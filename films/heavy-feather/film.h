// The Heavy Feather · scene four of The Impossible Kitchen. Shared numbers.
#pragma once
#include "kitchen.h"

constexpr float WEIGHT = 142;                        // kilograms: what the feather weighs from the moment it touches something
constexpr float HEFT = WEIGHT * .160f * .160f / 12;  // and how hard it is to turn: a rod of its length
constexpr float WEDGE = .80f;  // its barbs stand up like the sides of a boat, so much for every step out: whatever it breaks it also parts
constexpr float YAW = 20 * DEG;  // its direction, from the quill to the tip. It moves in the upright plane above that line

struct
    Fall {  // the heavy feather at one moment: how far along its line, how high, how far its tip is raised, and how fast each of these changes
    float t = 0, x = 0, y = 0, a = 0, u = 0, v = 0, w = 0;
    Fall after(float s) const { return {t + s, x + u * s, y + (v - 4.905f * s) * s, a + w * s, u, v - 9.81f * s, w}; }
};
inline f3 line() { return V(std::cos(YAW), 0, -std::sin(YAW)); }

struct Tone {  // materials only this scene has
    uint8_t glaze, clay, vane, quill, silver, split;
};
void makeTones(Scene &, Tone &);
