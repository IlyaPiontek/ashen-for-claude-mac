import AppKit
import SwiftUI

/// The G of Gabriel. It is built the way the A of Ashen is: lines of one width, only level edges and edges of sixty degrees, and a gap
/// between its pieces. The corners are set by hand, on a six-sided figure that reaches from -100 to 100. y goes down.
struct Mark: Shape {
    static let wide = 207.5, high = 173.2
    private static let pieces: [[(Double, Double)]] = {
        let s = 3.0.squareRoot(), top = -50*s, under = top+30, over = -under, foot = -top, gap = 18.0
        let right = { (y: Double) in 100-y/s }, inside = { (y: Double) in 65.36-y/s }        // the edges of the stroke on the lower right
        return [
            [(62, top), (62-30/s, under), (-65.36-under/s, under), (-65.36, 0), (-65.36+over/s, over), (inside(over)-gap, over), (inside(foot)-gap, foot), (-50, foot), (-100, 0), (-50, top)],
            [(6, -13), (right(-13), -13), (right(foot), foot), (inside(foot), foot), (inside(17), 17), (6-30/s, 17)],
        ]
    }()
    func path(in r: CGRect) -> Path {
        let k = min(r.width/Self.wide, r.height/Self.high), x = r.midX-(Self.wide/2-100)*k, y = r.midY
        return Path { p in for q in Self.pieces { p.move(to: CGPoint(x: x+q[0].0*k, y: y+q[0].1*k)); for c in q.dropFirst() { p.addLine(to: CGPoint(x: x+c.0*k, y: y+c.1*k)) }; p.closeSubpath() } }
    }
}

/// GABRIEL by ASHEN, with its sign.
struct Brand: View {
    var size = 15.0
    var body: some View {
        HStack(spacing: size*0.62) {
            Mark().fill(Color.accent).frame(width: size*1.56*Mark.wide/Mark.high, height: size*1.56)
            HStack(alignment: .firstTextBaseline, spacing: size*0.34) {
                Text("GABRIEL").font(.system(size: size, weight: .bold)).kerning(size*0.02).foregroundStyle(Color.egg)
                Text("by").font(.system(size: size*0.86)).foregroundStyle(Color.dim)
                Text("ASHEN").font(.system(size: size, weight: .regular)).kerning(size*0.02).foregroundStyle(Color.dim)
            }
        }.lineLimit(1).fixedSize().accessibilityElement(children: .ignore).accessibilityLabel("Gabriel by Ashen")
    }
}

/// The three buttons of the window stand in the middle of a bar that is higher than the one macOS has in mind.
struct Lights: NSViewRepresentable {
    let height: Double
    func makeNSView(context: Context) -> Holder { Holder(height) }
    func updateNSView(_ v: Holder, context: Context) { v.place() }
    final class Holder: NSView {
        private let high: Double
        private var ears: [NSObjectProtocol] = []
        init(_ h: Double) { high = h; super.init(frame: .zero) }
        required init?(coder: NSCoder) { nil }
        override func hitTest(_ p: NSPoint) -> NSView? { nil }
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            for e in ears { NotificationCenter.default.removeObserver(e) }
            ears = []
            guard let window else { return }
            for n in [NSWindow.didResizeNotification, NSWindow.didBecomeKeyNotification, NSWindow.didResignKeyNotification, NSWindow.didExitFullScreenNotification, NSWindow.didChangeOcclusionStateNotification] {
                ears.append(NotificationCenter.default.addObserver(forName: n, object: window, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.place() } })
            }
            place()
            DispatchQueue.main.async { [weak self] in self?.place() }
        }
        override func layout() { super.layout(); place() }
        func place() {
            guard let window, !window.styleMask.contains(.fullScreen), let close = window.standardWindowButton(.closeButton), let bar = close.superview, let box = bar.superview else { return }
            var f = box.frame
            f.size.height = high; f.origin.y = window.frame.height-high
            if box.frame != f { box.frame = f }
            for (k, b) in [close, window.standardWindowButton(.miniaturizeButton), window.standardWindowButton(.zoomButton)].compactMap({ $0 }).enumerated() {
                let at = NSPoint(x: 18+Double(k)*20, y: ((high-b.frame.height)/2).rounded())
                if b.frame.origin != at { b.setFrameOrigin(at) }
            }
        }
    }
}
