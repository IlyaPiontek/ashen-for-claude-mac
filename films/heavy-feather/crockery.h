// The Heavy Feather · a cup, a saucer and five plates, thrown on a wheel and fired once.
#pragma once
#include "film.h"
#include "shatter.h"

// A closed outline turned around the y axis: from the middle of the underside out to the lip and back over the inside.
struct Turned {
    std::vector<f2> p, n;
    std::vector<float> s;  // length along the outline
    size_t lip = 0;        // where the outside ends
    f2 lo;
    int nx = 0, ny = 0;
    std::vector<int> near;
    void make(const std::vector<f2> &keys_mm, size_t lipKey, const std::function<float(float, float)> &ribs = {});
    float sd(f3 q, f3 *normal = nullptr) const;
};

struct Shard {
    Mesh mesh;
    Mass mass;
    Field field;
    std::vector<f3> pts;
    float size = 0;
    int ware = 0, piece = 0;
    template <class K> void keep(K &k) { k & mesh & mass & field & pts & size & ware & piece; }
};
struct Ware {
    enum Kind { PLATE, SAUCER, CUP } kind = PLATE;
    f3 at = {0, 0, 0};
    float turn = 0;
    const Turned *body = nullptr;
    Cracks cracks;
    Bonded bond;
    std::vector<int> of;  // grain → shard
    int n = 0;
    std::vector<std::vector<Bonded::Grain>> film;  // the break itself, a picture every few microseconds
    std::vector<std::vector<Bonded::Flight>> path;
    std::vector<Fall> load;                 // what the feather does meanwhile, in the same steps
    float every = 0, start = 0, first = 0;  // seconds between pictures · when the load arrived · until the first crack
    Fall in, out;                           // the feather when it comes, and when it has got to the next vessel
    template <class K> void keep(K &k) {
        k & cracks & bond.g & bond.w & bond.into & of & n & path & load & every & start & first & in & out;
    }
    float height() const;
    m4 place() const { return move(at) * rot(V(0, 1, 0), turn); }
    float sd(f3 q, f3 *normal = nullptr) const;
};
struct Crockery {
    Turned plate, saucer, cup;
    std::vector<f3> ear;  // centre line of the handle
    std::vector<Ware> ware;
    Crockery();
    // The way of the feather through all of them, from its first touch, which is at these spots of the cup.
    Fall fall(Fall, const std::vector<f3> &hits, std::vector<Fall> &way);
    void smash(Ware &, const std::vector<f3> &hits, uint32_t seed);  // breaks one vessel. Fills film, of, path
    std::vector<Shard> shards(const Ware &, int index, const Tone &) const;
};
Stuff stoneware(f3 n);
constexpr float CUP_R = 42.5f * MM, CUP_H = 80 * MM, PLATE_R = 98 * MM, FOOT_R = 54.5f * MM;
