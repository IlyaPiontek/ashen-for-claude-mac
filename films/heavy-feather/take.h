// The Heavy Feather · one take: a feather comes down, and everything that follows from what it weighs.
#pragma once
#include "crockery.h"
#include "feather.h"
#include "keep.h"
#include "oak.h"

constexpr float FPS = 24;
constexpr int FRAMES = 292, TOUCH = 60;
struct Clock {  // the feather touches the cup at zero, in frame TOUCH. Around it film time and real time part ways and meet again
    std::vector<float> s;
    static constexpr float D = 1 / 40.f;
    Clock();
    float sim(float frame) const;
    float frame(float sim) const;
    static float pace(float frame);  // seconds that pass in one frame
};
extern const Clock CLOCK;

struct Flake {
    int mesh = 0, body = 0;
    float scale = 1;
    f3 org = {0, 0, 0};
};
struct Mote {  // too light to roll: thrown out, and then the air does with it what it wants
    f3 x, v;
    float tau, birth, size;
};
struct Take {
    Crockery C;
    Oak oak;
    Heap H;
    Feather F;
    Egg shell;
    std::vector<Shard> shard;  // of all vessels, in order
    std::vector<Shard> flake;  // a few shapes, used many times
    Shard spoon;
    std::vector<Flake> flakes;
    std::vector<Mote> motes;
    int iEgg = -1, iSpoon = -1, iFeather = -1;  // bodies; shard k is body k
    std::vector<int> chipOf;                    // plank piece → its body once it has torn off, else -1
    std::vector<Fall> way;                      // the feather: up to zero as the air carries it, from there on as a heavy thing
    uint64_t id = 0;                            // the name of this take: what is worked out from it is kept under the same name
    std::function<f3(float)> eye, aim;          // where the camera is and what it looks at
    static constexpr int TAKE = 100;            // chosen by `./gabriel cast`
    uint32_t dice = TAKE;                       // which take this is
    float wide = 0;                             // open(), at the moment the heap has got to
    Heap ready;                                 // everything in its place, a moment before the blow
    void play(const Mats &, const Tone &);
    void again(uint32_t dice);  // the same blow once more, for casting
    Fall at(float t) const;     // the feather, seen from the side
    m4 feather(float t) const;
    static float open(float t) { return step01(.008f, .060f, t); }  // how far its vane has been pressed up
    // Barbs are springs, and springs remember where they were. What bends them is worked out once, in order, from the first touch to the end.
    struct Comb {
        static constexpr int FROM = 50, PART = 8;  // the first frame; moments in a frame
        std::vector<f2> bent;                      // moment by moment, barb by barb: by how much, and how much of its length finds room
    } comb;
    void groom();
    void calm();                                                      // takes the shivering out of what is shown
    void hang(float frame, const m4 &X, std::vector<m4> &out) const;  // every barb, bent by its own swing and by what it lies against
    m4 carry(int shard, float t) const;
    m4 plank(int piece, float t) const;  // where a piece of the oak is
    std::vector<f3> fly();               // finds a way down that ends in the cup, and says where it touches that
    void bodies(const Tone &);
    f2 seen(f3 eye,
        f3 sun) const;  // when all is over: which part of the feather can be seen from there, and which part of it also lies in the sun
    float top() const { return C.ware[6].at.y + CUP_H; }
};
