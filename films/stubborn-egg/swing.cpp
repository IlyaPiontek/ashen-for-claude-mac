// The Stubborn Egg · the clock and the hand.
#include "take.h"

static const Track RATE = {{42, .030f}, {48, .030f}, {54, .055f}, {62, .080f}, {78, .098f}, {88, .165f}, {98, .56f}, {106, 1}, {400, 1}};
Clock::Clock() {
    float a = 0;
    for (int i = 0; i < 400 * 40; i++) {
        s.push_back(a);
        a += RATE(HIT + (i + .5f) * D) * D / FPS;
    }
}
float Clock::sim(float f) const {
    if (f <= HIT) return (f - HIT) / FPS;
    float u = (f - HIT) / D;
    size_t k = std::min(size_t(u), s.size() - 2);
    return mix(s[k], s[k + 1], u - k);
}
float Clock::frame(float t) const {
    if (t <= 0) return HIT + t * FPS;
    size_t k = std::upper_bound(s.begin(), s.end(), t) - s.begin();
    k = std::clamp<size_t>(k, 1, s.size() - 1);
    return HIT + (k - 1 + (t - s[k - 1]) / std::max(1e-9f, s[k] - s[k - 1])) * D;
}
const Clock CLOCK;

// Two aiming taps, a breath, the swing. Heights in millimetres above the egg.
constexpr float ARM = 255 * MM, STRIKE_T = 2.75f, TOP = 108, SPEED = 134 * 3.1f,  // wrist to head; the last frames of the swing
    STRIKE_P = SPEED / TOP;                                                       // a lower swing that lands just as fast
static const Track GAP = {
    {0, 38}, {3, 31}, {8, 5.5f}, {9.5f, 6}, {14, 30}, {18.6f, .5f}, {20.2f, 1.2f}, {25, 33}, {33.5f, 101.5f}, {37, 107.6f}, {39.25f, TOP}};
static const Track LIFT = {{0, 0}, {112, 0}, {124, 17}, {131, 20}, {140, 34}, {152, 78}, {168, 150}, {210, 190}},
                   TILT = {{0, 0}, {110, 0}, {122, 9.0f}, {128, 12.5f}, {134, 11.5f}, {146, 15}, {170, 17}};
float swingSpeed() { return 134 * MM * 3.1f / (STRIKE_T / FPS); }
const float CRUSH = 5.6f * MM;
m4 hammerPose(float f) {
    float s = CLOCK.sim(f), gap = f < HIT - STRIKE_T ? GAP(f)
                                  : f < HIT          ? TOP * (1 - std::pow((f - HIT + STRIKE_T) / STRIKE_T, STRIKE_P))
                                                     : 0;
    gap *= MM;
    float x = -1.0f * MM, z = .6f * MM, yaw = -15.5f * DEG, phi = std::asin(std::min(.9f, gap * .80f / ARM)),
          y = 44.6f * MM + 64.5f * MM + gap;
    float wob = std::exp(-std::max(0.f, f - 40) * .8f);
    x += (.9f * std::sin(f * .37f) + .5f * std::sin(f * .83f + 1)) * MM * wob * step01(HIT, 30, f);
    z += (1.1f * std::sin(f * .29f + 2) + .4f * std::sin(f * .71f)) * MM * wob * step01(HIT, 30, f);
    phi += .3f * DEG * std::sin(f * .33f) * step01(HIT, 34, f);
    if (s > 0) {
        float tau = CRUSH / swingSpeed();
        y -= CRUSH * (1 - std::exp(-s / tau));
        y += 7.5f * MM * (1 - std::exp(-std::max(0.f, s - .012f) / .05f));
        phi += .85f * DEG * std::sin(TAU * 38 * s) * std::exp(-s / .05f);  // the handle rings in the hand
        y += LIFT(f) * MM;
        phi += .12f * DEG * std::sin(f * .21f) * step01(100, 120, f);
    }
    // when the hand lifts what is left, it rises faster than the broken end: the stump points down, and lets go of the claw
    float tilt = s > 0 ? TILT(f) * DEG : 0;
    m4 R = rot(V(0, 1, 0), yaw) * rot(V(0, 0, 1), tilt - phi);
    f3 pivot = V(x, y + std::sin(tilt - phi) * ARM, z) + dir(rot(V(0, 1, 0), yaw), V(ARM, 0, 0));
    return move(pivot) * R * move(V(-ARM, 0, 0));
}
