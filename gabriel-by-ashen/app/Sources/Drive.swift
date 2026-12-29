#if DRIVE
import AppKit
import SwiftUI

/// For trying the app out without a hand on the mouse: it does what the lines of a file say. Only in builds for trying, never in a release.
@MainActor enum Drive {
    static func begin() {
        guard let path = ProcessInfo.processInfo.environment["GABRIEL_DRIVE"], let text = try? String(contentsOfFile: path, encoding: .utf8) else { return }
        Task {
            for line in text.split(separator: "\n") {
                let w = line.split(separator: " ", maxSplits: 1).map(String.init), rest = w.count > 1 ? w[1] : ""
                let began = Date()
                await run(w[0], rest)
                print(String(format: "DRIVE %@ %.2f s", String(line), Date().timeIntervalSince(began))); fflush(stdout)
            }
        }
    }
    private static func until(_ most: Double = 240, _ ok: () -> Bool) async { let t = Date(); while !ok(), Date().timeIntervalSince(t) < most { try? await Task.sleep(for: .milliseconds(30)) } }
    static func run(_ what: String, _ rest: String) async {
        let r = Room.shared, e = r.engine
        switch what {
        case "ready": await until { e.state == .ready && !e.scenes.isEmpty }
        case "wait": try? await Task.sleep(for: .seconds(Double(rest) ?? 1))
        case "quick": if let s = e.scenes.first(where: { $0.id == rest }) { r.quick(s); await until { e.jobs.isEmpty } } else { print("no scene \(rest)") }
        case "draw": let p = rest.split(separator: " ").map(String.init); if let s = e.scenes.first(where: { $0.id == p[0] }) { r.draw(s, Array(p.dropFirst())); await until { e.jobs.isEmpty || e.jobs.allSatisfy { if case .failed = $0.state { true } else { false } } } }
        case "idle": await until { e.jobs.isEmpty }
        case "seek": r.player.seek(Int(rest) ?? 0); try? await Task.sleep(for: .milliseconds(200))
        case "play": r.player.play(); try? await Task.sleep(for: .seconds(Double(rest) ?? 1)); print("frame \(r.player.frame)"); r.player.pause()
        case "mode": r.mode = Room.Mode(rawValue: rest) ?? .film
        case "zoom": r.zoom = Double(rest) ?? 6
        case "ask": r.asking = e.scenes.first { $0.id == rest }
        case "invent": r.inventing = true
        case "export": r.exporting = true
        case "write": let p = rest.split(separator: " ").map(String.init); r.exporter.start(r.film, Format(rawValue: p[0]) ?? .h264, to: URL(fileURLWithPath: p[1])); await until { !r.exporter.running }; print("export \(r.exporter.trouble ?? "ok")")
        case "close": r.asking = nil; r.inventing = false; r.exporting = false
        case "title": r.title()
        case "split": r.split()
        case "undo": r.undo()
        case "redo": r.redo()
        case "pick": let c = r.film.channels.first { $0.name == rest }?.clips.first; r.chosen = c.map { [$0.id] } ?? []
        case "none": r.chosen = []
        case "finish": r.finish(); await until { e.jobs.isEmpty }
        case "point": let p = rest.split(separator: " ").compactMap { Double($0) }; r.pointing = true; r.point(p[0], p[1]); try? await Task.sleep(for: .milliseconds(100)); await until(30) { r.change.busy == nil && r.change.spot?.title != "Looking" && (r.change.before != nil || r.change.trouble != nil) }; print("at \(r.change.spot?.name ?? "-") \(r.change.fields.count) fields \(r.change.trouble ?? "")")
        case "set": r.staging = rest != "off"; if r.staging { await until(120) { r.onSet.settled && r.onSet.picture != nil || r.onSet.trouble != nil } }; print("set \(r.onSet.seconds) s, room \(r.onSet.room), \(r.onSet.put.lamps.count) lamps, view \(r.onSet.view.eye) \(r.onSet.view.fov), trouble \(r.onSet.trouble ?? "-")")
        case "part": r.onSet.part = OnSet.Part(rawValue: rest) ?? .camera
        case "stand": r.onSet.stand(OnSet.From(rawValue: rest) ?? .front); await until(30) { r.onSet.settled }
        case "orbit": let p = rest.split(separator: " ").compactMap { Double($0) }; r.onSet.view.orbit(p[0], p[1]); await until(30) { r.onSet.settled }; print("view \(r.onSet.view)")
        case "turn": let p = rest.split(separator: " ").compactMap { Double($0) }; r.onSet.view.turn(p[0], p[1]); await until(30) { r.onSet.settled }
        case "closer": r.onSet.view.closer(Double(rest) ?? 1); await until(30) { r.onSet.settled }
        case "lens": r.onSet.view.lens(Double(rest) ?? 35, r.onSet.shape, sameSize: r.onSet.sameSize); await until(30) { r.onSet.settled }
        case "lean": r.onSet.view.roll = Double(rest) ?? 0; await until(30) { r.onSet.settled }
        case "drag":                                  // from and to as shares of the picture, and a key: as a hand would do it
            let p = rest.split(separator: " ").map(String.init), n = p.prefix(4).compactMap { Double($0) }
            func find(_ v: NSView) -> ScreenView? { v as? ScreenView ?? v.subviews.lazy.compactMap(find).first }
            guard let w = NSApp.windows.first(where: { $0.identifier?.rawValue == "main" }), let c = w.contentView, let v = find(c) else { print("no picture"); return }
            let flags: NSEvent.ModifierFlags = p.last == "option" ? .option : p.last == "shift" ? .shift : [], b = v.box
            func e(_ t: NSEvent.EventType, _ x: Double, _ y: Double, _ clicks: Int = 1) -> NSEvent { NSEvent.mouseEvent(with: t, location: v.convert(CGPoint(x: b.minX+x*b.width, y: b.minY+y*b.height), to: nil), modifierFlags: flags, timestamp: 0, windowNumber: w.windowNumber, context: nil, eventNumber: 0, clickCount: clicks, pressure: 1)! }
            w.sendEvent(e(.leftMouseDown, n[0], n[1], p.last == "double" ? 2 : 1))
            for k in 1...12 { let f = Double(k)/12; w.sendEvent(e(.leftMouseDragged, n[0]+(n[2]-n[0])*f, n[1]+(n[3]-n[1])*f)); try? await Task.sleep(for: .milliseconds(16)) }
            w.sendEvent(e(.leftMouseUp, n[2], n[3])); await until(30) { r.onSet.settled }
            print("eye \(r.onSet.view.eye) target \(r.onSet.view.target) lamp \(r.onSet.put.lamps.last?.position as Any)")
        case "pass": print("blocked \(r.onSet.blocked)"); r.onSet.pass(); try? await Task.sleep(for: .seconds(1)); await until(30) { r.onSet.settled }; print("view \(r.onSet.view.eye)")
        case "key": r.onSet.key(); print("keys \(r.onSet.put.camera.map(\.t))")
        case "whole": r.onSet.whole()
        case "movement": let t = Date(); r.onSet.play(); await until(60) { !r.onSet.playing }; print("movement \(Date().timeIntervalSince(t))")
        case "light": r.onSet.light(OnSet.Role3(rawValue: rest) ?? .key); await until(30) { r.onSet.settled }; print("lamps \(r.onSet.put.lamps)")
        case "place": let p = rest.split(separator: " ").map(String.init); r.onSet.placing = p[0] == "lamp" ? .lamp : p[0] == "target" ? .target : .smoke(p[0]); r.onSet.tap(Double(p[1])!, Double(p[2])!); try? await Task.sleep(for: .milliseconds(400)); await until(30) { r.onSet.settled }; print("put \(r.onSet.put.lamps.last as Any) \(r.onSet.put.smoke.last as Any) trouble \(r.onSet.trouble ?? "-")")
        case "weather": let p = rest.split(separator: " ").map(String.init); r.onSet.change { $0.weather = .init(kind: p[0], amount: Double(p[1]) ?? 1) }; await until(30) { r.onSet.settled }
        case "blow": let p = rest.split(separator: " ").compactMap { Double($0) }; r.onSet.blow(p[0], p[1]); await until(30) { r.onSet.settled }; print("wind \(r.onSet.wind)")
        case "fog": r.onSet.hidden = Double(rest) ?? 0; await until(30) { r.onSet.settled }
        case "keepset": r.keepSet(); try? await Task.sleep(for: .seconds(2)); await until { e.jobs.isEmpty }; print("kept, trouble \(r.onSet.trouble ?? "-")")
        case "who": r.change.who = Who(rawValue: rest) ?? .local
        case "say": r.change.words = rest; r.change.make(); await until(600) { r.change.busy == nil }; print("said \(r.change.said ?? "-") hand \(r.change.hand) trouble \(r.change.trouble ?? "-")")
        case "keep": r.keepChange(); try? await Task.sleep(for: .seconds(1)); await until { e.jobs.isEmpty }
        case "new": let i = Inventor.shared; i.idea = rest; i.name = "Paper boat"; i.go(r); await until(900) { i.busy == nil }; print("new \(i.said ?? "-") trouble \(i.trouble ?? "-")"); await until { e.jobs.isEmpty }
        case "trace": Inventor.shared.trace = rest == "on"
        case "by": Inventor.shared.who = Who(rawValue: rest) ?? .claude
        case "gpu": e.limit(Double(rest) ?? 70)
        case "import": await r.bring([URL(fileURLWithPath: rest)])
        case "save": try? FileManager.default.createDirectory(atPath: Home.films, withIntermediateDirectories: true); r.saveTo(URL(fileURLWithPath: rest))
        case "open": r.open(URL(fileURLWithPath: rest))
        case "tell": print("film \(r.film.length) frames at \(r.film.fps), \(r.film.width)x\(r.film.height); "+r.film.channels.map { c in "\(c.name): "+c.clips.map { "\($0.start)-\($0.end) \($0.name) \(r.film.origin($0).map { "\($0.height)\($0.draft ? " draft" : "")" } ?? "")" }.joined(separator: ", ") }.joined(separator: " | ")+"; drafts \(r.drafts); sharp \(r.sharp?.frame ?? -1); jobs \(e.jobs.map { "\($0.title) \($0.state)" }); trouble \(r.trouble ?? "-")")
        case "shot": shot(rest)
        case "quit": r.engine.quit(); Bench.shared.end(); exit(0)
        default: print("what is \(what)?")
        }
    }
    private static func shot(_ to: String) {
        typealias Make = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
        guard let f = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage") else { print("no way to take a picture"); return }
        let make = unsafeBitCast(f, to: Make.self)
        guard let w = NSApp.windows.first(where: { $0.identifier?.rawValue == "main" }) else { print("no window"); return }
        let one = w.attachedSheet ?? w
        guard let i = make(.null, 8, UInt32(w.windowNumber), 1)?.takeRetainedValue() else { print("no picture"); return }
        try? NSBitmapImageRep(cgImage: i).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: to))
        if one !== w, let j = make(.null, 8, UInt32(one.windowNumber), 1)?.takeRetainedValue() { try? NSBitmapImageRep(cgImage: j).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: to.replacingOccurrences(of: ".png", with: "-sheet.png"))) }
    }
}
extension Room { func saveTo(_ u: URL) { film_name(u.deletingPathExtension().lastPathComponent); write(u) } }
#endif
