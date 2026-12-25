// The Stubborn Egg · its words for the stats sheet.
#include "card.h"
#include "sheet.h"

bool drawCard(const Report &r, const Facts &f, const std::string &path) {
    Words w;
    w.head = "Built\nto break.";
    w.story = "The Stubborn Egg. " + fix(r.seconds, 0) +
              " seconds of path-traced light, in which a hammer loses. Every crack, scratch and clatter is worked out, not drawn.";
    w.hy = .532f;
    w.rays = "rays, traced in hardware. Up to nine bounces of real light: through glass, under eggshell, off broken porcelain.";
    w.mark = "Every mark has a cause.";
    w.marks = "One blow, " + count(f.contacts) + " logged contacts: " + count(f.scratches) + " scratches, " + count(f.nicks) +
              " nicks and a dent " + fix(f.dent * 1e3, 2) + " mm deep.";
    w.my = .56f;
    w.pieces = f.pieces;
    w.rate = f.rate;
    return drawSheet(r, w, path);
}
