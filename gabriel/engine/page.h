// GABRIEL · a sheet of paper: rounded tiles, pictures and type, drawn with CoreGraphics and CoreText.
// Coordinates are points from the top left; `scale` decides how many pixels a point gets.
#pragma once
#import <AppKit/AppKit.h>
#import <CoreText/CoreText.h>
#import <ImageIO/ImageIO.h>
#include <string>

namespace gab {
struct Ink {
    double r, g, b, a = 1;
};
inline Ink hex(uint32_t v, double a = 1) { return {(v >> 16 & 255) / 255., (v >> 8 & 255) / 255., (v & 255) / 255., a}; }

struct Type {  // how a piece of text looks
    double size = 17, weight = NSFontWeightRegular, track = 0, lead = 1.2;
    Ink ink = {1, 1, 1, 1};
    int align = 0;  // 0 left, 1 centre, 2 right
    bool digits = false;
};

class Page {
    CGContextRef c;
    CGColorSpaceRef cs;
    double H;

    CGRect at(double x, double y, double w, double h) { return CGRectMake(x, H - y - h, w, h); }
    NSAttributedString *set(const std::string &s, const Type &t) {
        NSMutableParagraphStyle *p = [NSMutableParagraphStyle new];
        p.minimumLineHeight = p.maximumLineHeight = t.size * t.lead;
        p.alignment = t.align == 1 ? NSTextAlignmentCenter : t.align == 2 ? NSTextAlignmentRight : NSTextAlignmentLeft;
        NSFont *f =
            t.digits ? [NSFont monospacedDigitSystemFontOfSize:t.size weight:t.weight] : [NSFont systemFontOfSize:t.size weight:t.weight];
        return [[NSAttributedString alloc] initWithString:@(s.c_str())
                                               attributes:@{
                                                   NSFontAttributeName : f,
                                                   NSKernAttributeName : @(t.track * t.size),
                                                   NSParagraphStyleAttributeName : p,
                                                   (id)kCTForegroundColorFromContextAttributeName : @YES
                                               }];
    }

  public:
    Page(double w, double h, double scale) : H(h) {
        cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        c = CGBitmapContextCreate(NULL, size_t(w * scale), size_t(h * scale), 8, 0, cs, uint32_t(kCGImageAlphaPremultipliedLast));
        CGContextScaleCTM(c, scale, scale);
        CGContextSetInterpolationQuality(c, kCGInterpolationHigh);
        CGContextSetAllowsFontSubpixelQuantization(c, false);
        CGContextSetShouldSmoothFonts(c, false);
    }
    ~Page() {
        CGContextRelease(c);
        CGColorSpaceRelease(cs);
    }
    void color(Ink k) { CGContextSetRGBFillColor(c, k.r, k.g, k.b, k.a); }
    void fill(double x, double y, double w, double h, Ink k, double radius = 0) {
        color(k);
        if (radius <= 0) {
            CGContextFillRect(c, at(x, y, w, h));
            return;
        }
        radius = std::min({radius, w / 2, h / 2});
        CGPathRef p = CGPathCreateWithRoundedRect(at(x, y, w, h), radius, radius, NULL);
        CGContextAddPath(c, p);
        CGContextFillPath(c);
        CGPathRelease(p);
    }
    // A blend from k0 to k1 across a box, along the direction (dx, dy), clipped to rounded corners.
    void blend(double x, double y, double w, double h, Ink k0, Ink k1, double dx, double dy, double radius = 0) {
        CGContextSaveGState(c);
        CGPathRef p = CGPathCreateWithRoundedRect(at(x, y, w, h), radius, radius, NULL);
        CGContextAddPath(c, p);
        CGContextClip(c);
        ramp(x, y, w, h, k0, k1, dx, dy);
        CGContextRestoreGState(c);
        CGPathRelease(p);
    }
    void ramp(double x, double y, double w, double h, Ink k0, Ink k1, double dx, double dy) {
        const CGFloat v[8] = {k0.r, k0.g, k0.b, k0.a, k1.r, k1.g, k1.b, k1.a};
        CGGradientRef g = CGGradientCreateWithColorComponents(cs, v, NULL, 2);
        CGPoint a = CGPointMake(x + w * (.5 - dx / 2), H - y - h * (.5 - dy / 2)),
                b = CGPointMake(x + w * (.5 + dx / 2), H - y - h * (.5 + dy / 2));
        CGContextDrawLinearGradient(c, g, a, b, kCGGradientDrawsBeforeStartLocation | kCGGradientDrawsAfterEndLocation);
        CGGradientRelease(g);
    }
    // A picture that fills the box. fx, fy: which point of the picture sits in the middle; zoom 1 just covers the box.
    bool picture(const std::string &path, double x, double y, double w, double h, double fx, double fy, double zoom, double radius) {
        CGImageSourceRef s = CGImageSourceCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:@(path.c_str())], NULL);
        if (!s) return false;
        CGImageRef im = CGImageSourceCreateImageAtIndex(s, 0, NULL);
        CFRelease(s);
        if (!im) return false;
        double iw = CGImageGetWidth(im), ih = CGImageGetHeight(im), k = std::max(w / iw, h / ih) * zoom;
        double px = std::clamp(x + w / 2 - fx * iw * k, x + w - iw * k, x), py = std::clamp(y + h / 2 - fy * ih * k, y + h - ih * k, y);
        CGContextSaveGState(c);
        CGPathRef p = CGPathCreateWithRoundedRect(at(x, y, w, h), radius, radius, NULL);
        CGContextAddPath(c, p);
        CGContextClip(c);
        CGContextDrawImage(c, at(px, py, iw * k, ih * k), im);
        CGContextRestoreGState(c);
        CGPathRelease(p);
        CGImageRelease(im);
        return true;
    }
    CGSize measure(const std::string &s, const Type &t, double width = 1e5) {
        CTFramesetterRef f = CTFramesetterCreateWithAttributedString((__bridge CFAttributedStringRef)set(s, t));
        CGSize z = CTFramesetterSuggestFrameSizeWithConstraints(f, CFRangeMake(0, 0), NULL, CGSizeMake(width, 1e5), NULL);
        CFRelease(f);
        return z;
    }
    // Text from its top left corner, wrapped at `width`. Returns the height it took. With `to`, the ink runs from t.ink to it.
    double text(const std::string &s, double x, double y, double width, const Type &t, const Ink *to = nullptr) {
        CGSize z = measure(s, t, width);
        double h = std::ceil(z.height) + 2;
        CTFramesetterRef f = CTFramesetterCreateWithAttributedString((__bridge CFAttributedStringRef)set(s, t));
        CGPathRef p = CGPathCreateWithRect(at(x, y, width, h), NULL);
        CTFrameRef fr = CTFramesetterCreateFrame(f, CFRangeMake(0, 0), p, NULL);
        CGContextSaveGState(c);
        CGContextSetTextMatrix(c, CGAffineTransformIdentity);
        color(t.ink);
        if (to) {
            CGContextSetTextDrawingMode(c, kCGTextClip);
            CTFrameDraw(fr, c);
            double tw = std::min(width, z.width + 4), tx = t.align == 1 ? x + (width - tw) / 2 : t.align == 2 ? x + width - tw : x;
            ramp(tx, y, tw, h, t.ink, *to, 1, .35);
        } else CTFrameDraw(fr, c);
        CGContextRestoreGState(c);
        CFRelease(fr);
        CGPathRelease(p);
        CFRelease(f);
        return z.height;
    }
    bool save(const std::string &path) {
        CGImageRef im = CGBitmapContextCreateImage(c);
        bool jpg = path.size() > 4 && path.substr(path.size() - 4) == ".jpg";
        CGImageDestinationRef d = CGImageDestinationCreateWithURL(
            (__bridge CFURLRef)[NSURL fileURLWithPath:@(path.c_str())], jpg ? CFSTR("public.jpeg") : CFSTR("public.png"), 1, NULL);
        bool ok = false;
        if (d) {
            CGImageDestinationAddImage(d, im, (__bridge CFDictionaryRef) @{(id)kCGImageDestinationLossyCompressionQuality : @.93});
            ok = CGImageDestinationFinalize(d);
            CFRelease(d);
        }
        CGImageRelease(im);
        return ok;
    }
};
}  // namespace gab
