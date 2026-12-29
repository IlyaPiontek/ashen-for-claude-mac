// GABRIEL · data that C++ and Metal both read. Keep every struct a multiple of 16 bytes.
#ifndef GABRIEL_SHARED_H
#define GABRIEL_SHARED_H

#ifndef __METAL_VERSION__
#include <simd/simd.h>
#include <cstdint>
typedef uint32_t uint;
typedef simd_float4 float4;
typedef simd_uint4 uint4;
#endif

// One of these sits next to each triangle inside the acceleration structure, so a hit never
// has to fetch vertices: normals, material and attributes arrive with the intersection.
struct GPrim {
    uint ng;    // geometric normal, octahedral 16+16
    uint n[3];  // shading normals
    uint mat;   // material index
    uint a[3];  // three 10-bit attributes per vertex, meaning set by the material
};

struct GInst {
    float4 o2w[3];  // rows, object to world (rigid, uniform scale)
    float4 w2o[3];
    float4 param;  // film-defined, e.g. crack progress
    float4 org;    // where this piece sat in the whole: added to object space before texturing, w scales first
    uint4 info;    // x: seed  y: the number this thing keeps in every frame, 0 when it never moves  z: 1 when it stands still
                   // w: its first triangle in the list of all triangles
};

struct GMat {
    float4 base;  // rgb, roughness
    float4 emit;  // rgb, metal
    float4 spec;  // ior, coat, coat roughness, subsurface amount
    float4 sss;   // rgb mean free path in metres, anisotropy
    float4 tp;    // texture parameters
    uint4 tex;    // x: texture function  y: seed  z: flags (1 thin glass, 2 emission is for the eye only, 4 takes damage from contacts,
                  // 8 a leaf that lets light through, tp.x of it, 16 solid glass: base is what is left of the light after tp.x metres,
                  // 32 with 16: a cornea, put as GLASS, 64 a hair: tp.x its thickness, tp.y and tp.z how rough along and around)
                  // w: baked maps, kind + 16 * first slot (BAKE_PLANE has three slots from fine to coarse, BAKE_TURNED one)
};

enum { BALLS = 8 };  // of solid glass, that gather the sun: how many there may be
enum { LIGHT_RECT = 0, LIGHT_SUN = 1, LIGHT_SPHERE = 2, LIGHTS = 12 };  // the last one: how many there may be
struct GLight {
    float4 o;  // rect: centre, w type · sun: direction to the sun · sphere: centre
    float4 u;  // rect: half axis u, w = 1 when a window pattern is applied
    float4 v;  // rect: half axis v
    float4 n;  // rect: facing direction, w area · sun: x = tan of the angular radius · sphere: x = radius
    float4 e;  // radiance rgb, w: 1 when rays may meet it, between 1 and 2 the camera sees only 2 - w of it, at 2 nothing
    float4 p;  // window: panes across, panes up, bar half width, gradient
};

struct GFrame {
    float4 eye;    // xyz, w lens radius in metres
    float4 right;  // xyz, w tan(half horizontal field)
    float4 up;     // xyz, w tan(half vertical field)
    float4 fwd;    // xyz, w focus distance
    float4 sharp;  // the plane of focus: normal, and its distance from the lens along that normal
    float4 lens;   // blades, polygon amount, cat's eye amount, rim brightness
    float4 fog;    // density per metre, anisotropy, how fast the distance turns into sky (needs a sun as the first light and a surface from TEX_SKY on), how far along the view ray it is gathered
    float4 fogTint;
    float4 env[3];    // room gradient behind the camera: top, middle, bottom
    float4 time;      // film seconds, simulation seconds, film-defined, film-defined
    uint4 size;       // width, height, samples in this pass, first sample index
    uint4 ctl;        // bounces, light count, seed, flags
    float4 clampv;    // indirect clamp, minimum roughness after a diffuse bounce, -, -
    float4 dmg[2];    // damage maps: object-space x and z of the corner, 1/width, 1/depth, in metres
    float4 bake[8];   // baked maps: corner, 1/extent
    float4 bakeT[2];  // their texels per metre
    float4 live[2];   // the box where things move · w: size of a patch in the light memory (0: none), its number of slots
    float4 air[4];  // powder in the air: corner of its box · 1/extent · colour of the pale kind, w: bits of the lights whose shadow lies in
                    // green · colour of the brown kind, w: the same for blue
    uint4
        plan;  // x: 1 when the tile plan sets the sample count  y: planned slices before this one  z: samples before the plan  w: tiles across
    float4 ball[2 * BALLS];  // of solid glass: centre, radius (0: there are no more) · what a metre swallows, index of refraction
};
struct GView {                   // one frame's camera, for finding a pixel again in the frames before and after
    float4 eye, right, up, fwd;  // right and up carry the tangent of the half field in w
};
enum { TILE = 16 };    // pixels along the side of a tile in the sampling plan
enum { HOLD = 13 };    // frames kept for each other, six on either side
enum { SHEETS = 96 };  // distances for which the powder in the air is known in every direction
struct GPatch {        // one baking job
    uint4 size;        // texels across, down, grid points across, down
    uint4 what;        // material
};
enum { BAKE_NONE = 0, BAKE_PLANE = 1, BAKE_TURNED = 2 };

struct GPost {
    uint4 size;    // width, height, frame index, flags
    float4 expo;   // exposure, white balance r, g, b
    float4 bloom;  // share of glow, halation, its threshold, sharpening
    float4 look;   // contrast, saturation, black lift, highlight rolloff
    float4 shadowTint;
    float4 highTint;
    float4 film;  // grain, vignette, chromatic aberration, softness
    float4 fade;  // fade to black 0..1
};

enum {
    TEX_NONE = 0,
    TEX_OAK = 1,
    TEX_ASH = 2,
    TEX_STEEL = 3,
    TEX_EGG = 4,
    TEX_PORCELAIN = 5,
    TEX_PAINT = 6,
    TEX_TILE = 7,
    TEX_METAL = 8,
    TEX_STRIPES = 9,
    TEX_PLASTER = 10,
    TEX_BOARD = 11,
    TEX_LEAF = 12,
    TEX_ENAMEL = 13,
    TEX_FLOOR = 14,
    TEX_GLAZE = 15,
    TEX_CLAY = 16,
    TEX_VANE = 17,
    TEX_SPLIT = 18,
    TEX_SKIN = 19,
    TEX_HAIR = 20,
    TEX_SKY = 21,
    TEX_SEA = 22,
    TEX_HULL = 23,
    TEX_TINT = 24,   // like TEX_HULL, but the colour comes with every corner of the mesh
    TEX_FACADE = 25,  // a house front far away: colour from the mesh, windows from here
    TEX_REEF = 26     // like TEX_HULL, after years under water: a.y is where weed grows
};

#endif
