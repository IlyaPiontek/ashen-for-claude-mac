// The Impossible Kitchen · materials, egg, oak table and the kitchen behind it.
#include "kitchen.h"

void makeMaterials(Scene &s, Mats &m) {
    m.oak = s.material(
        tx(mk(V(.325f, .203f, .116f), .52f, 0, 1.40f, .05f, .34f), TEX_OAK, 11, simd_make_float4(PLANK / MM, 58, 5.4f, .45f), 4));
    m.ash = s.material(tx(mk(V(.60f, .435f, .275f), .50f, 0, 1.5f, .42f, .22f), TEX_ASH, 4, simd_make_float4(15.5f, 34, 3.6f, 0)));
    m.steel = s.material(tx(mk(V(.3f), .4f, 1, 1.5f, .08f, .20f), TEX_STEEL, 1));
    m.white = s.material(tx(mk(V(.79f, .78f, .75f), .34f, 0, 1.52f, .85f, .09f), TEX_PORCELAIN, 2, simd_make_float4(0, 0, 0, 0)));
    m.raw = s.material(tx(mk(V(.80f, .785f, .75f), .72f, 0, 1.5f), TEX_PORCELAIN, 3, simd_make_float4(1, 0, 0, 0)));
    GMat e = tx(mk(V(.71f, .540f, .455f), .43f, 0, 1.46f), TEX_EGG, 1);
    e.spec.w = .80f;
    e.sss = simd_make_float4(.00095f, .00050f, .00034f, 0);
    m.egg = s.material(e);
    m.cab = s.material(tx(mk(V(.070f, .150f, .132f), .36f, 0, 1.5f, .25f, .22f), TEX_PAINT, 5, simd_make_float4(0, 0, 0, 0)));
    m.brass = s.material(tx(mk(V(.80f, .56f, .235f), .24f, 1), TEX_METAL, 6, simd_make_float4(.35f, 0, 1, 0)));
    m.counter = s.material(tx(mk(V(.115f, .066f, .040f), .34f, 0, 1.5f, .35f, .2f), TEX_BOARD, 21, simd_make_float4(95, 50, 3.0f, .2f)));
    m.tile = s.material(tx(mk(V(.52f, .545f, .53f), .30f, 0, 1.5f, 1, .06f), TEX_TILE, 7, simd_make_float4(152, 76, 4, 1)));
    m.copper = s.material(tx(mk(V(.93f, .50f, .33f), .20f, 1), TEX_METAL, 8, simd_make_float4(.30f, 0, 1, 0)));
    m.chrome = s.material(tx(mk(V(.66f, .66f, .67f), .10f, 1), TEX_METAL, 9, simd_make_float4(.10f, 0, .6f, 0)));
    m.navy = s.material(tx(mk(V(.020f, .042f, .085f), .3f, 0, 1.5f, 1, .07f), TEX_ENAMEL, 10));
    GMat st = tx(mk(V(.74f, .73f, .69f), .4f, 0, 1.5f, .9f, .08f), TEX_STRIPES, 11, simd_make_float4(24, .46f, 20, 92));
    st.sss = simd_make_float4(.075f, .155f, .33f, 0);
    m.stripe = s.material(st);
    m.glass = s.material(tx(mk(V(.90f, .965f, .945f), .02f), TEX_NONE, 0, simd_make_float4(0, 0, 0, 0), 1));
    m.board = s.material(tx(mk(V(.36f, .205f, .105f), .48f, 0, 1.5f, .15f, .3f), TEX_BOARD, 31, simd_make_float4(400, 80, 4.2f, .3f)));
    m.board2 = s.material(tx(mk(V(.17f, .088f, .045f), .44f, 0, 1.5f, .2f, .3f), TEX_BOARD, 37, simd_make_float4(300, 70, 3.6f, 0)));
    m.floor = s.material(tx(mk(V(.16f, .125f, .10f), .5f), TEX_FLOOR, 3));
    m.wall = s.material(tx(mk(V(.42f, .40f, .37f), .85f), TEX_PLASTER, 3));
    m.leaf = s.material(tx(mk(V(.085f, .17f, .045f), .5f), TEX_LEAF, 3));
    m.clay = s.material(tx(mk(V(.42f, .20f, .115f), .75f), TEX_PLASTER, 8));
    m.dark = s.material(mk(V(.018f, .017f, .016f), .5f));
    m.linen = s.material(mk(V(.62f, .55f, .45f), .9f));
    GMat b = mk(V(0.f), .5f);
    b.emit = simd_make_float4(62, 33, 11.5f, 0);
    b.tex.z = 2;
    m.bulb = s.material(b);
    m.fresh = s.material(tx(mk(V(.56f, .385f, .22f), .8f), TEX_BOARD, 51, simd_make_float4(60, 40, 2.2f, 0)));
    m.water = s.material(tx(mk(V(.55f, .33f, .10f), .02f), TEX_NONE, 0, simd_make_float4(0, 0, 0, 0), 1));
    m.cream = s.material(tx(mk(V(.70f, .66f, .57f), .4f, 0, 1.5f, .9f, .1f), TEX_ENAMEL, 12));
    m.iron = s.material(tx(mk(V(.10f, .10f, .105f), .42f, 1), TEX_METAL, 13, simd_make_float4(.4f, 0, 1, 0)));
}

void bakePlane(Scene &s, uint8_t mat, float x0, float z0, float x1, float z1, float texel) {
    Bake b;
    b.mat = mat;
    b.x0 = x0;
    b.y0 = z0;
    b.sx = x1 - x0;
    b.sy = z1 - z0;
    b.w = int(b.sx / texel);
    b.h = int(b.sy / texel);
    b.p = {V(x0, 0, z0), V(x1, 0, z0), V(x0, 0, z1), V(x1, 0, z1)};
    b.n = {V(0, 1, 0), V(0, 1, 0), V(0, 1, 0), V(0, 1, 0)};
    s.bake.push_back(b);
    s.mat[mat].tex.w = BAKE_PLANE;
}
void bakeTurned(Scene &s, uint8_t mat, float x0, float x1, int w, int h, const std::function<f3(float, float, f3 &)> &at) {
    Bake b;
    b.mat = mat;
    b.x0 = x0;
    b.sx = x1 - x0;
    b.w = w;
    b.h = h;
    b.gw = 512;
    b.gh = 193;
    for (int j = 0; j < b.gh; j++)
        for (int i = 0; i < b.gw; i++) {
            f3 n, p = at(x0 + b.sx * i / (b.gw - 1), (float(j) / (b.gh - 1) - .5f) * TAU, n);
            b.p.push_back(p);
            b.n.push_back(n);
        }
    s.mat[mat].tex.w = BAKE_TURNED + 16 * uint32_t(s.bake.size());
    s.bake.push_back(b);
}

float Egg::sd(f3 p) const {  // first-order distance, exact enough for contacts and for resting
    float h = L * .5f, x = std::clamp(p.x, -h * .9995f, h * .9995f), q = std::hypot(p.y, p.z), rr = r(x), e = 1e-5f,
          d = (r(std::min(h, x + e)) - r(std::max(-h, x - e))) / (2 * e);
    float a = (q - rr) / std::sqrt(1 + d * d);
    float ox = std::fabs(p.x) - h;
    return ox > 0 ? std::max(a, std::hypot(ox, std::max(0.f, q - rr))) : a;
}
f3 Egg::grad(f3 p) const {
    float h = L * .5f, x = std::clamp(p.x, -h * .9995f, h * .9995f), q = std::max(1e-9f, std::hypot(p.y, p.z)), e = 1e-5f,
          d = (r(std::min(h, x + e)) - r(std::max(-h, x - e))) / (2 * e);
    return unit(V(-d, p.y / q, p.z / q));
}
Mesh eggMesh(const Egg &e, uint8_t mat) {
    Mesh m;
    m.name = "egg";
    m.mat = mat;
    std::vector<f2> pr;
    const int N = 220;
    for (int k = 0; k <= N; k++) {
        float x = -std::cos(PI * k / N) * e.L * .5f;
        pr.push_back(simd_make_float2(std::max(1e-7f, e.r(x)), x));
    }
    lathe(m, rot(V(0, 0, 1), -PI / 2), pr, 384);
    return m;
}

// The top as a tensor grid: fine where the hammer lands, coarse everywhere else. `d` presses the dent in.
static Mesh plankTop(
    uint8_t mat, float x0, float x1, float z0, float z1, bool fine, const Dent *d, const std::function<float(float, float)> &height = {}) {
    auto lines = [&](float a, float b, float c, float step) {
        std::vector<float> v;
        if (!fine) {
            int n = std::max(2, int((b - a) / (30 * MM)));
            for (int k = 0; k <= n; k++) v.push_back(a + (b - a) * k / n);
            return v;
        }
        std::vector<float> l, r;
        float s = step;
        for (float x = c; x > a; x -= s) {
            l.push_back(x);
            if (c - x > 15 * MM) s *= 1.09f;
        }
        l.push_back(a);
        s = step;
        for (float x = c + step; x < b; x += s) {
            r.push_back(x);
            if (x - c > 15 * MM) s *= 1.09f;
        }
        r.push_back(b);
        v.assign(l.rbegin(), l.rend());
        v.insert(v.end(), r.begin(), r.end());
        return v;
    };
    Mesh m;
    m.mat = mat;
    float R = 1.6f * MM;
    auto xs = lines(x0, x1, 0, .28f * MM), zs = lines(z0 + R, z1 - R, TABLE_Z, .28f * MM);
    float w = z1 - z0;
    int pl = int(std::floor((z0 + 1e-4f) / PLANK));
    auto H = [&](float x, float z) {
        if (height) return height(x, z);
        float cup = (.35f * std::cos(TAU * ((z - z0) / w - .5f) * .5f) + .18f * noise(V(x * 3.1f, pl * 7.3f, z * 9))) * MM;
        if (fine) {
            float k = step01(20 * MM, 60 * MM, std::hypot(x, z - TABLE_Z));
            cup *= k;
        }
        if (d) {
            float r = std::hypot(x * .93f, z - TABLE_Z), a = d->radius, u = r / a;
            if (u < 2.6f) {
                float bowl = u < 1 ? -d->depth * (1 - u * u) : 0,
                      lip = d->depth * .20f * std::exp(-sq_((u - 1.16f) / .17f)) * (.55f + .45f * std::cos(2 * std::atan2(z - TABLE_Z, x))),
                      fib = .035f * MM * noise(V(x * 260, 3, z * 2600)) * std::exp(-sq_((u - .95f) / .45f));
                cup += bowl + std::max(0.f, lip) + fib;
            }
        }
        return cup;
    };
    std::vector<uint32_t> id(xs.size() * zs.size());
    for (size_t a = 0; a < xs.size(); a++)
        for (size_t b = 0; b < zs.size(); b++) {
            float x = xs[a], z = zs[b], e = .12f * MM, h = H(x, z);
            f3 n = unit(V(-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)));
            id[a * zs.size() + b] = m.v(V(x, h, z), n);
        }
    for (size_t a = 1; a < xs.size(); a++)
        for (size_t b = 1; b < zs.size(); b++)
            m.q(id[(a - 1) * zs.size() + b - 1], id[(a - 1) * zs.size() + b], id[a * zs.size() + b], id[a * zs.size() + b - 1]);
    // rounded long edges falling into the joint
    for (int side = 0; side < 2; side++) {
        std::vector<uint32_t> prev;
        for (size_t a = 0; a < xs.size(); a += (fine ? 4 : 1)) {
            std::vector<uint32_t> row;
            float x = xs[a], ze = side ? z1 : z0, zi = side ? z1 - R : z0 + R, h = H(x, zi),
                  wob = .5f * MM * noise(V(x * 40, pl + side * 9.f, 5));
            for (int k = 0; k <= 5; k++) {
                float t = k / 5.f * PI * .5f, z = zi + (side ? 1 : -1) * std::sin(t) * (R + wob * (k / 5.f));
                row.push_back(m.v(V(x, h - R * (1 - std::cos(t)), z), unit(V(0, std::cos(t), (side ? 1 : -1) * std::sin(t)))));
            }
            row.push_back(m.v(V(x, h - 22 * MM, ze - (side ? 1 : -1) * .7f * MM), V(0, 0, side ? 1 : -1)));
            if (!prev.empty())
                for (size_t k = 1; k < row.size(); k++)
                    side ? m.q(prev[k - 1], prev[k], row[k], row[k - 1]) : m.q(prev[k - 1], row[k - 1], row[k], prev[k]);
            prev = row;
        }
    }
    return m;
}
void buildTable(Scene &s, const Mats &m, const Dent &d, int &before, int &after, int &rest) {
    int here = int(std::floor(TABLE_Z / PLANK));
    float x0 = -1.15f, x1 = 1.25f, g = .9f * MM;
    auto z = [&](int k) { return k * PLANK; };
    before = s.add(plankTop(m.oak, x0, x1, z(here) + g, z(here + 1) - g, true, nullptr));
    after = s.add(plankTop(m.oak, x0, x1, z(here) + g, z(here + 1) - g, true, &d));
    Mesh r;
    r.name = "table";
    for (int k = here - 6; k <= here + 3; k++)
        if (k != here) r.add(plankTop(m.oak, x0, x1, z(k) + g, z(k + 1) - g, false, nullptr));
    r.mat = m.oak;
    float zb = z(here - 6), zf = z(here + 4);
    rbox(r, move(V((x0 + x1) / 2, -34 * MM, zb - 1 * MM + 9 * MM)), V(x1 - x0, 62 * MM, 18 * MM), 2 * MM);
    rbox(r, move(V((x0 + x1) / 2, -70 * MM, (zb + zf) / 2)), V(x1 - x0 - .1f, 60 * MM, zf - zb - .1f), 3 * MM);
    r.mat = m.dark;
    rbox(r, move(V((x0 + x1) / 2, -24 * MM, (zb + zf) / 2)), V(x1 - x0 - .02f, 4 * MM, zf - zb - .04f), 1 * MM);
    r.mat = m.oak;
    for (int a = 0; a < 2; a++)
        for (int b = 0; b < 2; b++)
            rbox(r, move(V(a ? x1 - .08f : x0 + .08f, -.42f, b ? zf - .08f : zb + .08f)), V(.08f, .68f, .08f), 5 * MM);
    rest = s.add(std::move(r));
}

// The same table with a hole where one plank is going to break, from -gap to +gap. Heights are given by the film, in table space.
int buildSplitTable(Scene &s, const Mats &m, float gap, const std::function<float(float, float)> &height) {
    const int here = int(std::floor(TABLE_Z / PLANK));
    const float x0 = -1.15f, x1 = 1.25f, g = .9f * MM, zb = (here - 6) * PLANK, zf = (here + 4) * PLANK;
    Mesh r;
    r.name = "table";
    for (int k = here - 6; k <= here + 3; k++) {
        const float a = k * PLANK + g, b = (k + 1) * PLANK - g;
        if (k == here) {
            r.add(plankTop(m.oak, x0, -gap, a, b, false, nullptr, height));
            r.add(plankTop(m.oak, gap, x1, a, b, false, nullptr, height));
        } else r.add(plankTop(m.oak, x0, x1, a, b, false, nullptr, height));
    }
    r.mat = m.oak;
    rbox(r, move(V((x0 + x1) / 2, -34 * MM, zb + 8 * MM)), V(x1 - x0, 62 * MM, 18 * MM), 2 * MM);
    rbox(r, move(V((x0 + x1) / 2, -76 * MM, (zb + zf) / 2)), V(x1 - x0 - .1f, 60 * MM, zf - zb - .1f), 3 * MM);
    for (int e = -1; e <= 1; e += 2) rbox(r, move(V(e * (gap + .02f), -31 * MM, (zb + zf) / 2)), V(.06f, 18 * MM, zf - zb - .06f), 2 * MM);
    r.mat = m.dark;
    rbox(r, move(V((x0 + x1) / 2, -40 * MM, (zb + zf) / 2)), V(x1 - x0 - .02f, 4 * MM, zf - zb - .04f), 1 * MM);
    r.mat = m.oak;
    for (int a = 0; a < 2; a++)
        for (int b = 0; b < 2; b++)
            rbox(r, move(V(a ? x1 - .08f : x0 + .08f, -.42f, b ? zf - .08f : zb + .08f)), V(.08f, .68f, .08f), 5 * MM);
    return s.add(std::move(r));
}

// ---- kitchen ------------------------------------------------------------------------------------
static std::vector<f2> P2(std::initializer_list<std::pair<float, float>> l, int n = 6) {
    std::vector<f2> v;
    for (auto &p : l) v.push_back(simd_make_float2(p.first, p.second) * MM);
    return n > 1 ? curve2(v, n) : v;
}
void buildKitchen(Scene &s, const Mats &m, int &solid, int &glass) {
    Mesh k, g;
    k.name = "kitchen";
    g.name = "glass";
    const float C = .150f, F = -2.42f, W = -3.02f, FL = -.75f;
    Rng R(77);  // counter top, cabinet front, wall, floor
    auto at = [&](float x, float z, float y = .150f) { return move(V(x, y, z)); };
    k.mat = m.floor;
    rbox(k, move(V(0, FL - .02f, -1.2f)), V(6, .04f, 5), .004f);
    k.mat = m.tile;
    rbox(k, move(V(0, 1.0f, W - .03f)), V(5.4f, 3.0f, .06f), .002f);
    k.mat = m.wall;
    rbox(k, move(V(-2.6f, .8f, -2.9f)), V(.1f, 3.2f, .5f), .004f);
    rbox(k, move(V(2.75f, .8f, -1.5f)), V(.1f, 3.2f, 3.4f), .004f);
    k.mat = m.counter;
    rbox(k, move(V(0, C - .021f, (F + W) / 2 + .012f)), V(5.0f, .042f, W < F ? F - W + .05f : .6f), .005f, 4);
    k.mat = m.dark;
    rbox(k, move(V(0, FL + .05f, (F + W) / 2 - .03f)), V(5.0f, .1f, .5f), .002f);
    // shaker drawers over doors, frame and panel, brass cup pulls
    k.mat = m.cab;
    rbox(k, move(V(0, (C + FL) / 2, (F + W) / 2 - .012f)), V(5.0f, C - FL - .12f, F - W - .03f), .002f);
    const float DW = .62f;
    auto front = [&](float x, float y, float w, float h) {
        k.mat = m.cab;
        float f = .055f, d = .020f;
        f3 o = V(x, y, F + .006f);
        rbox(k, move(o + V(0, h / 2 - f / 2, 0)), V(w, f, d), .0022f);
        rbox(k, move(o - V(0, h / 2 - f / 2, 0)), V(w, f, d), .0022f);
        rbox(k, move(o + V(w / 2 - f / 2, 0, -.0004f)), V(f, h, d), .0022f);
        rbox(k, move(o - V(w / 2 - f / 2, 0, .0004f)), V(f, h, d), .0022f);
        rbox(k, move(o - V(0, 0, .008f)), V(w - f, h - f, .008f), .001f);
    };
    auto pull = [&](float x, float y) {
        k.mat = m.brass;
        Mesh c;
        c.mat = m.brass;
        auto cup = sdfMesh(
            [](f3 p) {
                f3 q = p / MM;
                float o = len(V(q.x * .42f, q.y, q.z * .95f)) - 21, in = len(V(q.x * .42f, q.y, q.z * .95f)) - 18.6f;
                float sh = std::max(o * .8f, -in * .8f);
                sh = std::max(sh, -q.z);
                sh = std::max(sh, -(q.y + 6));
                float pl = std::max(std::fabs(q.z) - 1.2f, sdBox2(q.x, q.y - 4, 52, 17) - 3);
                return smin(sh, pl, 1.5f) * MM;
            },
            V(-.06f, -.012f, -.004f), V(.06f, .027f, .026f), 1.5f * MM, m.brass);
        k.add(cup, move(V(x, y, F + .017f)));
    };
    for (int i = -4; i <= 3; i++) {
        float x = (i + .5f) * DW + .13f;
        front(x, C - .042f - .012f - .095f, DW - .008f, .19f);
        pull(x, C - .042f - .012f - .092f);
        float dy = C - .042f - .012f - .19f - .006f;
        for (int h = 0; h < 2; h++) front(x + (h ? .25f : -.25f) * DW, (dy + FL + .11f) / 2, DW / 2 - .006f, dy - FL - .11f);
        k.mat = m.brass;
        for (int h = 0; h < 2; h++)
            lathe(k, move(V(x + (h ? .045f : -.045f), dy - .07f, F + .016f)) * rot(V(1, 0, 0), PI / 2),
                P2({{.01f, 0}, {5, 0}, {5, 8}, {13, 14}, {15, 20}, {10, 26}, {.01f, 27}}), 24);
    }
    // left to right along the counter, the same cast as the reference kitchen
    auto bowl = [&](float x, float z, float sc, uint8_t mt) {
        k.mat = mt;
        lathe(k, at(x, z) * scale(sc),
            P2({{.01f, 3}, {38, 3}, {40, 0}, {45, 0}, {47, 6}, {70, 22}, {95, 55}, {108, 96}, {110, 100}, {107.5f, 101}, {104, 97},
                {91, 57}, {66, 26}, {40, 12}, {.01f, 10}}),
            72);
    };
    bowl(-.80f, -2.66f, 1.02f, m.stripe);
    bowl(-.80f, -2.66f + .0f, .001f, m.cream);
    k.mat = m.cream;
    lathe(k, at(-.79f, -2.66f, C + .055f) * scale(.86f),
        P2({{.01f, 3}, {38, 3}, {45, 0}, {47, 6}, {70, 22}, {95, 55}, {108, 96}, {107.5f, 101}, {104, 97}, {91, 57}, {40, 12}, {.01f, 10}}),
        60);
    {  // kettle
        m4 X = at(-.475f, -2.63f);
        k.mat = m.chrome;
        lathe(k, X, P2({{.01f, 1}, {70, 1}, {82, 4}, {90, 16}, {92, 34}, {84, 62}, {64, 88}, {44, 101}, {38, 104}}, 8), 96);
        lathe(k, X * move(V(0, .104f, 0)),
            P2({{38, 0}, {39, 3}, {30, 9}, {14, 14}, {5, 16}, {5, 20}, {11, 26}, {12, 33}, {7, 38}, {.01f, 39}}), 48);
        auto sp = curve({V(.075f, .035f, 0), V(.105f, .055f, 0), V(.122f, .085f, 0), V(.142f, .105f, 0)}, 10);
        tube(k, X * rot(V(0, 1, 0), .5f), sp, [](float t) { return mix(.017f, .0075f, t); }, 20);
        k.mat = m.dark;
        auto hd = curve(
            {V(-.062f, .09f, 0), V(-.075f, .145f, 0), V(-.03f, .186f, 0), V(.03f, .186f, 0), V(.075f, .145f, 0), V(.062f, .09f, 0)}, 10);
        tube(k, X * rot(V(0, 1, 0), .5f), hd, [](float) { return .0062f; }, 14);
    }
    auto bottle = [&](float x, float z, float h, float r, float neck, uint8_t fill, float lvl) {
        g.mat = m.glass;
        std::vector<f2> pr =
            P2({{r * .2f, 2}, {r * .9f, 0}, {r, 6}, {r, h * .30f}, {r, h * .62f}, {r * .92f, h * .70f}, {neck * 1.25f, h * .82f},
                   {neck, h * .87f}, {neck, h * .985f}, {neck + 2.5f, h * .99f}, {neck + 2.5f, h}},
                6);
        lathe(g, at(x, z), pr, 56);
        if (fill) {
            k.mat = fill;
            float q = r - 2.5f;
            lathe(k, at(x, z), P2({{.01f, 3}, {q * .9f, 3}, {q, 8}, {q, h * lvl}, {q - .5f, h * lvl + 1}, {.01f, h * lvl + 1}}, 1), 40);
        }
        k.mat = m.board;
        lathe(k, at(x, z, C + (h - 14) * MM), P2({{.01f, 0}, {neck - 1.2f, 0}, {neck + 1, 22}, {.01f, 23}}, 1), 24);
    };
    bottle(-.265f, -2.72f, 262, 36, 13, 0, 0);
    bottle(-.155f, -2.60f, 205, 42, 24, m.cream, .42f);
    bottle(-.045f, -2.75f, 285, 34, 12, m.board2, .55f);
    bottle(-.36f, -2.82f, 236, 30, 12, 0, 0);
    {  // crock with wooden spoons and a whisk
        m4 X = at(.080f, -2.80f);
        k.mat = m.cream;
        lathe(k, X, P2({{.01f, 2}, {48, 0}, {54, 5}, {56, 60}, {57, 122}, {60, 132}, {58, 136}, {54, 132}, {51, 60}, {.01f, 12}}), 56);
        for (int i = 0; i < 5; i++) {
            float a = 1.3f * i, t = .16f + .05f * i;
            k.mat = i % 2 ? m.board : m.fresh;
            auto p = curve({V(.01f * std::cos(a), .05f, .01f * std::sin(a)), V(.03f * std::cos(a), .16f, .03f * std::sin(a)),
                               V(t * .33f * std::cos(a), .26f + .01f * i, t * .33f * std::sin(a))},
                8);
            tube(k, X, p, [](float u) { return mix(.0045f, .0058f, u); }, 10);
            k.add(
                [&] {
                    Mesh e;
                    e.mat = k.mat;
                    lathe(e, ident(), P2({{.01f, -26}, {12, -20}, {17, 0}, {13, 20}, {.01f, 27}}), 24);
                    return e;
                }(),
                X * move(p.back()) * rot(V(-std::sin(a), 0, std::cos(a)), -.25f) * scale(V(1, 1, .45f)));
        }
    }
    {  // navy casserole with a domed lid
        m4 X = at(.300f, -2.68f);
        k.mat = m.navy;
        lathe(k, X, P2({{.01f, 1}, {98, 1}, {108, 6}, {112, 20}, {113, 78}, {116, 84}, {112, 86}}, 8), 96);
        lathe(k, X * move(V(0, .086f, 0)), P2({{114, 0}, {117, 3}, {113, 9}, {98, 40}, {66, 66}, {30, 78}, {.01f, 80}}, 8), 96);
        k.mat = m.brass;
        lathe(k, X * move(V(0, .165f, 0)), P2({{6, 0}, {6, 8}, {17, 14}, {19, 21}, {13, 27}, {.01f, 28}}), 40);
        k.mat = m.navy;
        for (int e = -1; e <= 1; e += 2)
            tube(
                k, X,
                curve({V(e * .108f, .066f, -.036f), V(e * .140f, .070f, -.026f), V(e * .146f, .071f, 0), V(e * .140f, .070f, .026f),
                          V(e * .108f, .066f, .036f)},
                    8),
                [](float) { return .0085f; }, 14);
    }
    {  // copper saucepans, one inside the other's shadow
        auto pan = [&](float x, float z, float r, float h, float ang) {
            m4 X = at(x, z);
            k.mat = m.copper;
            lathe(k, X,
                P2({{.01f, 1}, {r - 8, 1}, {r - 2, 4}, {r, 12}, {r, h - 3}, {r + 2.5f, h}, {r - 1, h + 1}, {r - 3, h - 4}, {r - 3, 12},
                       {.01f, 5}},
                    6),
                96);
            k.mat = m.iron;
            tube(
                k, X * rot(V(0, 1, 0), ang),
                curve({V((r - 2) * MM, (h - 18) * MM, 0), V((r + 40) * MM, (h - 8) * MM, 0), V((r + 150) * MM, (h + 6) * MM, 0)}, 8),
                [](float t) { return .0055f + .003f * t; }, 12, .6f);
        };
        pan(.545f, -2.62f, 74, 92, .55f);
        pan(.70f, -2.80f, 92, 120, -.35f);
    }
    {  // cutting boards leaning on the tiles
        auto board = [&](float x, float w, float h, float lean, float z, uint8_t mt, float r0) {
            std::vector<f2> o;
            auto arc = [&](float cx, float cy, float r, float a0, float a1) {
                for (int i = 0; i <= 6; i++) {
                    float a = mix(a0, a1, i / 6.f);
                    o.push_back(simd_make_float2(cx + r * std::cos(a), cy + r * std::sin(a)));
                }
            };
            arc(w / 2 - r0, -h / 2 + r0, r0, -PI / 2, 0);
            arc(w / 2 - r0, h / 2 - r0, r0, 0, PI / 2);
            arc(-w / 2 + r0, h / 2 - r0, r0, PI / 2, PI);
            arc(-w / 2 + r0, -h / 2 + r0, r0, PI, 1.5f * PI);
            k.mat = mt;
            slab(k, at(x, z) * rot(V(1, 0, 0), -lean) * move(V(0, h / 2, 0)), o, .021f, .003f);
        };
        board(.93f, .42f, .285f, .16f, -2.93f, m.board, .022f);
        board(1.13f, .26f, .34f, .13f, -2.955f, m.board2, .05f);
        board(1.02f, .20f, .20f, .22f, -2.88f, m.board2, .018f);
    }
    {  // salt pig, jar, and a blue enamel jug on the far right
        k.mat = m.cream;
        lathe(k, at(.86f, -2.60f), P2({{.01f, 1}, {30, 0}, {36, 6}, {37, 52}, {32, 66}, {.01f, 68}}), 44);
        k.mat = m.chrome;
        lathe(k, at(.86f, -2.60f, C + .068f), P2({{.01f, 0}, {31, 0}, {31, 9}, {8, 12}, {.01f, 12.5f}}), 40);
        GMat b = mk(V(.045f, .12f, .29f), .3f, 0, 1.5f, 1, .08f);
        b.tex.x = TEX_ENAMEL;
        uint8_t blue = s.material(b);
        k.mat = blue;
        lathe(k, at(1.33f, -2.62f),
            P2({{.01f, 1}, {62, 0}, {70, 8}, {72, 60}, {60, 130}, {48, 168}, {52, 200}, {58, 208}, {54, 208}, {45, 170}, {.01f, 150}}), 64);
        lathe(k, at(1.60f, -2.70f), P2({{.01f, 1}, {52, 0}, {55, 8}, {55, 150}, {58, 156}, {.01f, 158}}), 48);
        k.mat = m.brass;
        lathe(k, at(1.60f, -2.70f, C + .158f), P2({{.01f, 0}, {55, 0}, {53, 12}, {10, 18}, {.01f, 19}}), 40);
    }
    {  // basil in a clay pot, far left, catching the window
        m4 X = at(-1.10f, -2.70f);
        k.mat = m.clay;
        lathe(k, X, P2({{.01f, 0}, {42, 0}, {58, 84}, {63, 84}, {64, 104}, {58, 104}, {54, 88}, {.01f, 86}}, 1), 48);
        k.mat = m.leaf;
        for (int i = 0; i < 260; i++) {
            f3 d = R.dir();
            d.y = std::fabs(d.y);
            float r = std::cbrt(R.f());
            f3 c = V(0, .15f, 0) + d * r * V(.105f, .115f, .105f);
            Mesh l;
            l.mat = m.leaf;
            float a = R.f(.011f, .021f);
            uint32_t c0 = l.v(V(0, 0, 0), V(0, 0, 1));
            std::vector<uint32_t> q;
            for (int j = 0; j <= 10; j++) {
                float t = TAU * j / 10;
                f3 p = V(std::cos(t) * a * .62f, std::sin(t) * a, -.25f * a * std::cos(2 * t));
                q.push_back(l.v(p, unit(V(p.x * 8, p.y * 6, .3f))));
            }
            for (int j = 0; j < 10; j++) l.t(c0, q[j], q[j + 1]);
            k.add(l, X * move(c) * rot(R.dir(), R.f(0, 6)));
        }
    }
    {  // an enamel table lamp on the right, a candle in a jar on the left: the warm notes in the blur
        f3 L = LAMP;
        k.mat = m.bulb;
        lathe(k, move(L), P2({{.01f, -19}, {12, -15}, {18.5f, 0}, {15, 13}, {8, 24}, {.01f, 26}}), 40);
        k.mat = m.brass;
        lathe(k, at(L.x, L.z), P2({{.01f, 1}, {58, 0}, {62, 5}, {56, 11}, {14, 17}, {6, 24}, {6, 178}, {10, 182}}, 5), 48);
        k.mat = m.navy;
        lathe(k, move(L), P2({{104, -8}, {105, -5}, {96, 26}, {62, 58}, {22, 74}, {.01f, 77}}, 7), 72);
        k.mat = m.cream;
        lathe(k, move(L), P2({{102, -7}, {93, 24}, {60, 55}, {20, 71}, {.01f, 74}}, 7), 72);
        f3 C2 = CANDLE;
        m4 X = at(C2.x, C2.z);
        g.mat = m.glass;
        lathe(g, X, P2({{.01f, 2}, {40, 0}, {44, 6}, {44, 120}, {42, 150}, {43, 156}}, 5), 48);
        k.mat = m.cream;
        lathe(k, X, P2({{.01f, 4}, {33, 4}, {34, 8}, {34, 84}, {31, 88}, {6, 85}, {.01f, 85}}, 2), 40);
        k.mat = m.bulb;
        lathe(k, move(C2), P2({{.01f, -15}, {5, -11}, {8.6f, -1}, {6, 11}, {2, 21}, {.01f, 26}}, 5), 24);
    }
    solid = s.add(std::move(k));
    glass = s.add(std::move(g));
}
