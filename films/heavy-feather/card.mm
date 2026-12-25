// The Heavy Feather · its words for the stats sheet.
#include "card.h"
#include "sheet.h"

bool drawCard(const Report &r, const Facts &f, const std::string &path) {
    Words w;
    w.head = "Light as\na feather.";
    w.story =
        "The Heavy Feather. " + fix(r.seconds, 1) +
        " seconds, one move of the camera, seven broken things and a table. Every crack, splinter and clatter is worked out, not drawn.";
    w.hx = .44f, w.hy = .56f;
    w.rays = "rays, traced in hardware. Up to nine bounces of real light: through drifting dust, between feather barbs, off torn oak.";
    w.mark = "Oak breaks like oak.";
    w.marks = count(f.torn) + " of " + count(f.bonds) + " bonds in the grain tear, " + count(f.splinters) + " splinters fly, and " +
              count(f.scratches) + " scratches stay.";
    w.own[1] = {count(f.slow) + "× slower",
        "than life, while the plates fly open. One frame there shows " + fix(f.step * 1e3, 2) + " milliseconds."};
    w.pieces = f.pieces;
    w.rate = f.rate;
    w.warm[0] = 0xffe0b0, w.warm[1] = 0xf08a3c;
    w.cool[0] = 0xa9d4ff, w.cool[1] = 0x3f7fd0;
    return drawSheet(r, w, path);
}
