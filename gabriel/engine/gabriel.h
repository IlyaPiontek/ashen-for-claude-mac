// GABRIEL · what a film sees of the engine. A film builds a scene once, then answers one question over and
// over: where is everything at time t? Nothing depends on the previous frame, so any frame can be rendered alone.
#pragma once
#include "geo.h"
#include "shared.h"
#include <memory>

namespace gab {
enum { SOLID = 1, GLASS = 2, SKIN = 4, DUST = 8 };

struct Inst {
    int mesh = 0;
    m4 xf = ident();
    f4 param = simd_make_float4(0, 0, 0, 0), org = simd_make_float4(0, 0, 0, 1);  // org: where a broken piece sat in the whole
    uint32_t seed = 0, mask = SOLID;
    uint32_t id = 0;  // the same number for the same thing in every frame, so that frames can follow it; 0 when it never moves
};

// Marks left in a surface by the physics log. shape: slope x, slope z, height in mm, moment of contact (half floats).
// tint: bare wood, powder (bytes).
struct Damage {
    int w = 0, h = 0;
    float x0 = 0, z0 = 0, sx = 1, sz = 1;
    std::vector<uint16_t> shape;
    std::vector<uint8_t> tint;
};

// Procedural materials are functions of space and expensive to ask. Where the lens looks most, they are asked once per
// texel before the first frame and kept with all their coarser versions. The patch is a grid of surface points.
struct Bake {
    uint8_t mat = 0;
    float x0 = 0, y0 = 0, sx = 1, sy = 1;  // plane: object x and z · turned: x and the angle, 0..1 of a turn
    int w = 0, h = 0, gw = 2, gh = 2;
    std::vector<f3> p, n;
};

// Powder in the air, on a grid. Every cell holds four half floats: how much of the light a metre of it stops, how much of two far
// lights still gets there, and what kind it is, 0 to 1. It gets a layer of its own in the picture: it moves with nothing else.
struct Veil {
    int nx = 0, ny = 0, nz = 0;  // 0: the air is clean
    f3 lo = {0, 0, 0}, size = {1, 1, 1}, tint[2] = {{.8f, .7f, .6f}, {.8f, .6f, .4f}};
    float sky = 0;                // how much of the room gradient (`Scene::env`) lights it too; the second shadow then says how open each cell is
    uint32_t lights[2] = {0, 0};  // bits: which lights the two shadows are meant for
    std::vector<__fp16> d;
    uint64_t version = 0;  // another number for another moment
};

struct Scene {
    std::vector<Mesh> mesh;
    std::vector<GMat> mat;
    std::vector<GLight> light;
    std::vector<Inst> inst;
    std::vector<Bake> bake;  // slots, in order
    Damage damage[2];        // the whole surface, and a finer patch where the lens gets close
    f4 env[3] = {}, fog = {}, fogTint = {1, 1, 1, 1};
    // Light memory: how finely the still part of the set remembers its light, in metres (0: not at all), and the box around
    // everything that moves, with room for its shadows. Inside the box all light is traced. The lights must not change.
    float patch = 0;
    Veil air;
    f3 live[2] = {{0, 0, 0}, {0, 0, 0}};
    float simTime = 0;
    std::vector<int> fresh;  // meshes that `Film::shape` has just made anew. They keep their number, their form is of this picture only
    int add(Mesh &&m) {
        mesh.push_back(std::move(m));
        return int(mesh.size()) - 1;
    }
    int put(int m, const m4 &xf = ident(), uint32_t mask = SOLID, uint32_t seed = 0) {
        Inst i;
        i.mesh = m;
        i.xf = xf;
        i.mask = mask;
        i.seed = seed;
        inst.push_back(i);
        return int(inst.size()) - 1;
    }
    uint8_t material(const GMat &m) {
        mat.push_back(m);
        return uint8_t(mat.size() - 1);
    }
    // Solid glass: it bends light and swallows some of it on the way. `left` is what remains of white light after `deep` metres.
    // Put it as SOLID. Any closed shape will do, and a hole in it is a bubble. But only a mesh from `glassBall` gathers the sun into a
    // bright patch; behind every other shape there is a plain shadow.
    uint8_t glass(f3 left, float deep, float ior = 1.52f) {
        GMat m = {};
        m.base = simd_make_float4(left, .02f);
        m.spec.x = ior;
        m.tp.x = deep;
        m.tex.z = 16;
        return material(m);
    }
};
struct Camera {
    f3 eye = {0, .1f, 1}, at = {0, 0, 0};
    float roll = 0, focal = 85, sensor = 36, fstop = 4, focus = 1, blades = 9, poly = .3f, cat = .35f, rim = .25f;
    float tilt = 0;  // tilt lens: 0 focuses on a plane facing the camera, 1 on the horizontal plane through the focus point
};

struct Report {                                                     // the numbers behind a finished film, read from its logs
    std::string hero, macro, chip, machine;                         // two large stills; what it was rendered on
    double seconds = 0, fps = 0, rays = 0, render = 0, encode = 0;  // length of the film; seconds spent on it
    double before = 0, after = 0, error = 0;                        // seconds for a test frame at the same error, in dB
    size_t triangles = 0, moments = 0;
    int frames = 0, w = 0, h = 0, lines = 0, testW = 0, testH = 0;
};

class Film {
public:
    std::string name = "film", title = "Film", benchFrames = "0";  // benchFrames: the frames `bench` times
    int frames = 1, samples = 64;                                  // samples a pixel in the final film, on average
    float fps = 24, shutter = .5f;
    uint64_t forms = 0;  // if `shape` makes forms: a number that changes with the way they are made, so that old frames are known as old
    virtual ~Film() {}
    virtual void build(Scene &) = 0;
    // Once before each picture: what bends, flows or splashes gets the form it has at t. Write into `mesh[k]` and name k in `fresh`.
    // Within the picture it moves by its place alone, so cut a long thing into pieces that each move almost stiffly.
    virtual void shape(Scene &, float) {}
    virtual void pose(Scene &, float t) = 0;
    virtual Camera camera(float t) = 0;
    virtual GPost look(float t) = 0;
    virtual std::vector<float> sound(int) { return {}; }                      // interleaved stereo
    virtual int check() { return 0; }                                         // number of failed checks
    virtual int cast(int) { return 0; }                                       // play the scene many times, report the best take
    virtual bool card(const Report &, const std::string &) { return false; }  // the numbers on one sheet
};
Film *makeFilm();      // every film source provides this
inline float gpuShare = .7f;  // how much of the time the chip may work for us. Set it before the first Renderer
inline int trial = 0;  // 1 while `bench --versus` runs the second side: whatever is to be compared may ask for it

// What a quick, small run of the film found out about every tile of a frame: how much noise one sample a pixel would leave in the
// finished picture, after pooling and smoothing, as the eye sees it (squared); and how many rays such a sample takes.
struct Guide {
    int w = 0, h = 0;
    std::vector<float> need, cost;
    bool load(const std::string &path);
    void save(const std::string &path) const;
};
struct Settings {
    int w = 1920, h = 1080, spp = 128, slices = 32, bounces = 9;
    uint32_t seed = 1;
    float denoise = 1, target = 0;  // target: noise level at which a frame counts as finished, 0 keeps spp fixed
    float lessons = 33;             // million paths that teach the light memory
    float step = 3;                 // no solid thing jumps further than this many pixels between two moments of one exposure
    bool look = false, adapt = true, memory = true, learn = false;  // learn: fill the light memory instead of the picture
    Camera view;
    const Guide *guide = nullptr;  // shares out the samples from the start, instead of a pilot
    float rate =
        0;  // samples a pixel for a tile whose need is as big as its cost. The same for the whole film: calm frames get less. 0: spp decides
};
struct Stats {
    double trace = 0 /* seconds of the chip, breaks not counted */, post = 0, cpu = 0, rays = 0, spp = 0, noise = 0;
    size_t tris = 0, inst = 0;
    int slices = 0;  // moments the shutter really saw
};

class Renderer {
public:
    Renderer();
    ~Renderer();
    void load(Scene &);                                       // meshes, materials, damage map to the GPU
    Stats trace(Film &, Scene &, float t, const Settings &);  // samples into the accumulators
    void resolve(const Settings &, bool denoise);             // accumulators to a clean linear picture
    void develop(const GPost &);                              // linear picture to the graded print
    void read(std::vector<uint16_t> &half4);
    void half(int k, std::vector<uint16_t> &half4);  // the two halves of the samples, each a picture of its own
    // Frames lend each other their samples: hold a few after tracing, then finish one with the help of its neighbours.
    void hold(int frame, Film &, Scene &, float t, const Settings &);
    bool holds(int frame) const;
    void steady(int frame, int reach);
    void tune(const std::string &numbers);
    void rival(const std::string &define);  // a second set of kernels, compiled with other switches
    void use(int side);                     // 0: the normal ones, 1: the rival
    void spent(int frame, std::vector<float> &samples,
        std::vector<float> &rays) const;  // of a frame that is held: per pixel, tile by tile; rays of a sample
    void write(const std::vector<uint16_t> &half4, int w, int h);
    bool png(const std::string &path);
    void *print();  // the graded texture (id<MTLTexture>)
    size_t sceneTris() const;
    std::string gpu() const;
    double loadSeconds() const;
    double lab();        // seconds the chip spent on pooling and smoothing since this was last asked
    double yardstick();  // seconds for a fixed piece of arithmetic: the clock the chip is running at right now

private:
    struct Impl;
    std::unique_ptr<Impl> d;
    void renew(Scene &);                            // the meshes named in `Scene::fresh`
    void learn(Film &, Scene &, const Settings &);  // the light of everything that stands still
};

class Movie {  // hardware encoder
public:
    Movie(const std::string &path, int w, int h, float fps, bool hevc, double mbit);
    ~Movie();
    void frame(void *texture);
    void audio(const std::vector<float> &stereo, int rate);
    bool finish();

private:
    struct Impl;
    std::unique_ptr<Impl> d;
};
}  // namespace gab
