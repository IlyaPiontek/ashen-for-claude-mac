// The Stubborn Egg · one take: the same blow, the same laws, another roll of the dice for how the pieces leave.
#pragma once
#include "parts.h"
#include "physics.h"
#include "scene.h"
#include <memory>

// ---- time ---------------------------------------------------------------------------------------
// The blow lands on frame 42. From there physics runs on its own clock, which nearly stops while the cracks run
// and is back to real time when the pieces come down, so every landing has its true weight.
constexpr float FPS = 24, HIT = 42, CLAW_DROPS = 125.2f;
constexpr int FRAMES = 216;
struct Clock {
    std::vector<float> s;
    static constexpr float D = 1 / 40.f;
    Clock();
    float sim(float frame) const;  // simulation seconds since the blow
    float frame(float sim) const;  // and back
};
extern const Clock CLOCK;

m4 hammerPose(float frame);  // the hand
float swingSpeed();          // metres per second at contact, straight from the curve
extern const float CRUSH;    // how far the head keeps going while its face gives way

inline f3 sunDir() { return unit(V(-.80f, .335f, -.46f)); }
f3 closeEye();  // where the camera ends up, looking into the dent

// ---- everything a take needs to know, none of which it may change ---------------------------------
struct Stage {
    Egg egg;
    Blow blow;
    quat rest;
    std::vector<Part> parts, chips, crumbs;
    void lay();  // find the egg's own balance
    f3 support(f3 d) const;
};
struct Small {
    int mesh, body;  // mesh: chip index, or -1 - crumb index
    float scale;
};
struct Grain {
    f3 x, v;
    float tau, birth, land, size;
    f3 at(float t) const;
};
struct Take {
    uint32_t seed = 0;
    World W;
    std::vector<int> partBody;
    std::vector<Small> small;
    std::vector<Grain> grains;
    int claw = -1, ring = -1;
};
std::shared_ptr<Take> play(const Stage &, uint32_t seed);

struct Verdict {
    float score = 0, lit = 0, seen = 0, travel = 0, inside = 0, scratch = 0,
          far = 0;  // scratch, far: millimetres of it, close up and in the wide frame
    int left = 0, right = 0, litter = 0;
    f3 ring, claw, egg, mark;  // mark: middle of the best scratch in the last frame
    float maker = 1;           // how far from it the shard came to rest that made it
};
Verdict judge(const Stage &, const Take &);
std::vector<float> score(const Stage &, const Take &, int rate);  // the sound of it, stereo
