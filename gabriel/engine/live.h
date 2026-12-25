// GABRIEL · for the person who watches. While the engine works, out/.live says what it is doing and shows its newest picture. What the
// person says about a picture waits there, and the next command an agent runs prints it. The Mac app in app/ is the window to it.
//
//   out/.live/PID.json   what runs now: film, doing, frame, done, total, left (seconds), time
//   out/.live/PID.jpg    its newest picture. Both go when it ends; the next one clears away what a killed one left
//   out/.live/past/      every still, with a .json beside it: film, frame, camera. The newest 300 stay
//   out/.live/said/      what the person said and nobody has heard yet, one .json each
//   out/.live/heard/     what was handed over
//
// Nothing that goes wrong in here reaches a render. GAB_LIVE=0 switches it off.
#pragma once
#include "gabriel.h"

namespace gab {
class Live {
public:
    Live(const std::string &film, const std::string &doing, bool on);
    ~Live();
    void now(const std::string &doing, int total = 0);
    bool due() const;                                                  // is it time for another picture? One a second at most
    void frame(Renderer &r, int frame, int done, double left);         // the picture that was developed last
    void keep(Renderer &r, float frame, const Settings &o, float fps, const std::string &file);  // a still, to go back to

private:
    void say();
    std::string film, doing, me;
    int at = -1, done = 0, total = 0;
    double left = -1, shown = -1e9;
    bool on = false, pictured = false;
};
int hear();                                                            // print what was said since the last time; how much it was
int pick(Film &film, Scene &s, float frame, float x, float y, const Settings &o);  // what is at this spot of the picture, as JSON
}  // namespace gab
