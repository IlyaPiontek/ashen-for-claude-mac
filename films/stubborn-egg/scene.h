// The Stubborn Egg · the blow in numbers, and what it does to the wood.
#pragma once
#include "damage.h"
#include "film.h"

// One swing, followed through: speed and mass give energy, energy and hardness give the dent, and the tiny
// distance between the blow and the egg's crown gives the push that makes it roll.
struct Blow {
    float speed = 0, energy = 0, dent = 0, radius = 0, force = 0, roll = 0, off = .70f * MM;
    static constexpr float OAK = 34e6f, HAND = .24f, INTO_WOOD = .40f, EGG = .058f;
    void solve(float head, float v, float eggWidth) {
        speed = v;
        float m = head + HAND;
        energy = .5f * m * v * v;
        dent = dentDepth(energy * INTO_WOOD, OAK, eggWidth);
        radius = std::sqrt(eggWidth * dent - dent * dent);
        force = OAK * PI * eggWidth * dent;
        float J = head * v * 1.25f;
        roll = J * (off / (eggWidth * .5f)) / (EGG * 1.4f);
    }
};
inline f3 splinterPoint(float u) { return V(12.5f * u, .10f + 2.7f * std::pow(u, 1.55f), .25f * std::sin(u * 2.6f)) * MM; }
Mesh splinterMesh(uint8_t mat);
void strikeMarks(Wounds &, const Blow &);
