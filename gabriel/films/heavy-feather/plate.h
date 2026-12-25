// The Heavy Feather · what the air does to a feather, as long as it weighs what a feather weighs.
#pragma once
#include "core.h"

using namespace gab;

// ---- the flight: a thin plate in air (Andersen, Pesavento and Wang, J. Fluid Mech. 541, 2005) -------
// Lift from the speed and from the turning, drag that depends on which side meets the wind, and the air that has to be moved
// along. Where it starts is free, what it does then is not. Of many starts the one is kept that ends level over the cup.
struct Plate {
    static constexpr float rho = 1.2f, l = .12f, m = .030f * l, m22 = .25f * PI * rho * l * l, I = m * l * l / 12,
                           Ia = PI * rho * l * l * l * l / 128;
    // how its speed along itself, its speed across itself and its turning change
    static f3 rate(float gx, float gy, float u, float v, float w) {  // gx, gy: how much of the plate's own two directions points up
        const float U = std::hypot(u, v) + 1e-6f, G = l * (-1.2f * u * v / U + PI * l * .5f * w),
                    D = .5f * rho * l * (1.4f - (u * u - v * v) / (U * U)) * U;
        return V(((m + m22) * w * v - rho * G * v - m * 9.81f * gx - D * u) / m,
            (-m * w * u + rho * G * u - m * 9.81f * gy - D * v) / (m + m22),
            (-m22 * u * v - PI * rho * sq_(l * l) / 16 * .2f * (U / l + std::fabs(w)) * w) / (I + Ia));
    }
};
struct S {
    float x, y, a, u, v, w;
    void step(float h) {
        const f3 d = Plate::rate(std::sin(a), std::cos(a), u, v, w);
        u += d.x * h, v += d.y * h, w += d.z * h, a += w * h;
        x += (u * std::cos(a) - v * std::sin(a)) * h;
        y += (u * std::sin(a) + v * std::cos(a)) * h;
    }
};
