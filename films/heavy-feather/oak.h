// The Heavy Feather · the plank under the plates, and what a weight that nobody expected does to it.
#pragma once
#include "film.h"
#include "rubble.h"
#include "shatter.h"

constexpr float OAK_X = .42f, OAK_T = 22 * MM;  // the part of the middle plank that may break; its thickness
struct Oak {
    float z0 = 0, z1 = 0;  // edges of the middle plank, in the world
    Cracks cracks;
    Bonded bond;
    std::vector<int> of;
    int n = 0;
    float start = 0, every = .2e-3f;  // when the load arrives; time between two pictures of the break
    std::vector<std::vector<Bonded::Flight>> path;
    std::vector<f3> load;  // what the feather does on it, for every picture: how far it slides, sinks and tips
    struct Piece {
        Mesh mesh;
        f3 c;
        float leaves = 1e9f;  // seconds after the blow when it flies off and becomes a body of its own
        Mass mass;            // and what that body is
        Field field;
        std::vector<f3> pts;
        template <class K> void keep(K &k) { k & mesh & c & leaves & mass & field & pts; }
    };
    std::vector<Piece> piece;
    int mw = 0, mh = 0;
    std::vector<int16_t> map, below;  // which piece makes the surface at a spot, and which one if that flies off
    std::vector<float> depth;         // how deep the second one lies
    struct Sliver {                   // a fibre bundle torn loose, still held at one end
        int piece;
        m4 at;
        float size;
        int kind;
    };
    std::vector<Sliver> sliver;
    float longest = 0;  // how far the split runs
    int torn = 0;
    float turnAt = 0;  // when the feather has reached its lowest point

    static float height(float x, float z);  // of the table top, in the world
    float sd(f3 p) const;
    void lay();  // where the fibres would part
    Fall strike(const Fall &, uint32_t seed);
    void cut(const Mats &, const Tone &);
    m4 pose(int k, float t) const;  // from where it was to where it is
    void at(float t);               // prepares floor() for a moment
    Heap::Floor floor(f3 p) const;
    std::vector<m4> P, Q;
    std::vector<f3> pv, pw;
    float now_ = -1;
    template <class K> void keep(K &k) {
        k & z0 & z1 & cracks & bond.g & bond.w & bond.into & of & n & every & path & load & piece & mw & mh & map & below & depth & sliver &
            longest & torn & turnAt;
    }
};
