"""The GPU limit of the path tracer may change while it draws: it is read again from the file named in GABRIEL_GPU_FILE.
   python3 tools/patch_pace.py engine/trace"""
import sys
from pathlib import Path

path = Path(sys.argv[1])/"engine/pace.h"
text = path.read_text()
for old, new in (
    ("""            if (b < 0) return;
            seen += b * .01;
            if (++looks < 60) return;
            share = std::clamp(share + .5 * (limit - seen / looks), .3 * limit, limit);
""", """            if (++ticks % 10 == 0)
                if (const double w = wanted(); w != limit) limit = w, share = w, seen = looks = 0;
            if (b < 0 || limit >= 1) return;
            seen += b * .01;
            if (++looks < 60) return;
            share = std::clamp(share + .5 * (limit - seen / looks), .3 * limit, double(limit));
"""),
    ("""    int looks = 0;
""", """    int looks = 0, ticks = 0;

    // What the person has set, which may be something else by now.
    static double wanted() {
        double w = gpuShare;
        if (const char *p = getenv("GABRIEL_GPU_FILE"))
            if (FILE *f = fopen(p, "r")) {
                if (double v; fscanf(f, "%lf", &v) == 1) w = v / 100;
                fclose(f);
            }
        return std::clamp(w, .05, 1.);
    }
"""),
    ("""    const double limit = std::clamp(double(gpuShare), .05, 1.);
""", """    std::atomic<double> limit{wanted()};
"""),
    ("""        if (limit >= 1) return;
        share = limit;
""", """        share = double(limit);
"""),
    ("""        if (limit >= 1) return [cb commit];
""", """        if (limit >= 1) {
            settle();
            return [cb commit];
        }
"""),
):
    if text.count(old) != 1: raise SystemExit(f"pace.h: expected this once, found it {text.count(old)} times:\n{old}")
    text = text.replace(old, new)
path.write_text(text)
print("the limit can change while it draws")
