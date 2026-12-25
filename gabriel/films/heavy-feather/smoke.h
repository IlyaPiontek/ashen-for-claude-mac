// The Heavy Feather · what hangs in the air afterwards.
#pragma once
#include "dust.h"
#include "take.h"

inline f3 sunDir() { return unit(V(-.768f, .469f, -.435f)); }  // the beam on the table, and the shadow of the dust in it

struct Smoke {
    struct P {
        int16_t x, y, z;  // 40 µm a step · y at its lowest: it has come down
    };
    int from = TOUCH - 2;  // the film frame of the first picture
    std::vector<std::vector<P>> fine,
        coarse;  // where every grain is, film frame by film frame: powder that the air carries, and motes one can see singly
    std::vector<float> born, much, kind;  // of the powder: when, how large its shadow is in m², clay 0 to wood 1
    void blow(const Take &);
    void at(int frame, Veil &) const;
    f3 mote(int i, float frame) const;
    template <class K> void keep(K &k) { k & from & fine & coarse & born & much & kind; }
};
