// The Heavy Feather · the feather: shaft, some eight hundred barbs, and on every barb several hundred barbules.
#pragma once
#include "film.h"

struct Feather {
    static constexpr float HALF = 80 * MM, X0 = 6 * MM, BEND = 1 / .43f;  // half its length, its lowest point, its curvature
    static constexpr int SEG = 60, VANE = 24, SEMI = 12, DOWN = 16, GROUPS = 28;
    struct Barb {
        float s, len, angle, twist, droop;  // place on the shaft; length; the way it leaves; ...
        int shape, side, group;             // shapes: first those of the vane, then half loose ones, then down
        bool down;
    };
    std::vector<Barb> barb;
    std::vector<int> meshShaft, meshBarb;  // two for every shape: as it is, and its mirror image
    std::vector<std::vector<f3>> line;     // centre line of every shape, 30 mm long, along x
    void grow();
    void build(Scene &, const Tone &);
    static float radius(float x);          // of the shaft
    static f3 spine(float x, float bend);  // centre of the shaft in the frame of the feather
    static m4 frame(float x, float bend);
    m4 hold(const Barb &b, float bend, float lift) const;  // barb → feather
    int mesh(const Barb &b) const { return meshBarb[b.shape * 2 + (b.side < 0)]; }
    f3 along(const Barb &b, float u) const;  // a point of its centre line, in the frame hold() gives
    static float sd(f3 p, float open = 0);   // what others can touch: the shaft and the vane, which stands up on both sides once it is open

    // It lies with its tip raised by the angle a. How high is its underside over a spot beside the lowest point of the shaft, and how
    // high is the lowest place of all?
    static float keel(float beside, float a) {
        float s = beside;
        for (int go = 0; go < 4; go++) s = (beside + s * s * BEND * .5f * std::sin(a)) / std::cos(a);
        return s * std::sin(a) + s * s * BEND * .5f * std::cos(a);
    }
    static float lowest(float a) {
        const float s = std::clamp(-std::tan(a) / BEND, -HALF - X0, HALF * .97f - X0);
        return s * std::sin(a) + s * s * BEND * .5f * std::cos(a);
    }

    // Barbs are springs. When the shaft is stopped or thrown they swing on, and the wind of its own fall bends them back.
    std::vector<std::vector<float>> swing;  // for every group, step by step
    float t0 = 0, dt = 1;
    void whip(const std::function<float(float)> &height, float from, float to);
    float lift(int group, float t) const;
};
