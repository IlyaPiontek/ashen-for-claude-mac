// The Heavy Feather · materials that the kitchen did not have yet.
#include "film.h"
void makeTones(Scene &s, Tone &t) {
    t.glaze = s.material(tx(mk(V(.02f, .045f, .07f), .43f, 0, 1.5f, .42f, .26f), TEX_GLAZE, 41));
    t.clay = s.material(tx(mk(V(.33f, .18f, .10f), .86f, 0, 1.5f, .5f, .16f), TEX_CLAY, 43));
    t.vane = s.material(tx(mk(V(.945f, .935f, .915f), .52f, 0, 1.54f), TEX_VANE, 0, simd_make_float4(.42f, 0, 0, 0), 8));
    t.quill = s.material(tx(mk(V(.90f, .865f, .79f), .28f, 0, 1.54f, .4f, .12f), TEX_NONE, 0, simd_make_float4(.34f, 0, 0, 0), 8));
    t.silver = s.material(tx(mk(V(.72f, .70f, .665f), .15f, 1), TEX_METAL, 17, simd_make_float4(.16f, 0, .5f, 0)));
    t.split = s.material(tx(mk(V(.55f, .38f, .22f), .82f), TEX_SPLIT, 51));
}
