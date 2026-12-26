import AVFoundation
import Foundation
import ImageIO

enum Home {
    /// The engine this app was built in.
    static let engine = ProcessInfo.processInfo.environment["GABRIEL_HOME"] ?? Bundle.main.object(forInfoDictionaryKey: "GabrielHome") as? String ?? ""
    static let live = engine+"/out/.live"
}

/// Something to look at: a still, a film, or a sheet.
struct Shot: Identifiable, Hashable {
    enum Kind { case still, movie, sheet }
    var path: String, kind: Kind, film: String, date: Date
    var frame: Double?                 // of a film: the one it begins with
    var camera: [String] = []          // the options of an inspection camera
    var id: String { path }
    var url: URL { URL(fileURLWithPath: path) }
    var title: String {
        switch kind {
        case .still: return frame.map { "Frame \(Int($0))" } ?? url.deletingPathExtension().lastPathComponent.replacingOccurrences(of: "_", with: " ")
        case .movie: return path.contains("/preview/") ? "Preview" : "Film"
        case .sheet: return "Stats"
        }
    }
}

/// A command that is running now.
struct Running: Equatable {
    var pid: Int32, film: String, doing: String, frame: Int, done: Int, total: Int, left: Double, picture: Bool, time: Double
    var line: String {
        let name = plain(film)
        var s: String
        switch doing {
        case "getting ready": s = "Getting \(name) ready"
        case "still": s = "Drawing a picture of \(name)"
        case "preview": s = "Drawing the preview of \(name)"
        case "render": s = "Drawing \(name)"
        case "movie": s = "Putting \(name) together"
        case "check": s = "Checking \(name)"
        case "cast": s = "Trying takes of \(name)"
        case "sound": s = "Making the sound of \(name)"
        default: s = "\(name): \(doing)"
        }
        if total > 1, done > 0 { s += " · \(done) of \(total)" }
        if left > 0 { s += " · "+Running.wait(left-(Date().timeIntervalSince1970-time)) }
        return s
    }
    static func wait(_ s: Double) -> String {
        s < 8 ? "almost done" : s < 90 ? "about \(Int((s/5).rounded())*5) seconds left" : s < 5400 ? "about \(Int((s/60).rounded())) minutes left" : String(format: "about %.1f hours left", s/3600)
    }
}

/// The titles that the films give themselves, by folder.
enum Titles {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var known: [String: String] = [:]
    static func of(_ film: String) -> String? { lock.withLock { known[film] } }
    static func read(_ films: [String]) {
        var all: [String: String] = [:]
        for f in films {
            guard let text = try? String(contentsOfFile: "\(Home.engine)/films/\(f)/film.cpp", encoding: .utf8), let m = text.firstMatch(of: #/\btitle = "((?:\\.|[^"\\])+)"/#) else { continue }
            all[f] = String(m.1).replacing(#/\\(.)/#) { String($0.1) }
        }
        lock.withLock { known = all }
    }
}

func plain(_ film: String) -> String { Titles.of(film) ?? film.split(separator: "-").map { $0.prefix(1).uppercased()+$0.dropFirst() }.joined(separator: " ") }

enum Reader {
    static let disk = FileManager.default
    static func list(_ path: String) -> [String] { ((try? disk.contentsOfDirectory(atPath: path)) ?? []).sorted() }
    static func date(_ path: String) -> Date? { (try? disk.attributesOfItem(atPath: path))?[.modificationDate] as? Date }
    static func json(_ path: String) -> [String: Any]? {
        disk.contents(atPath: path).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
    }
    static func put(_ what: [String: Any], _ path: String) throws {
        try disk.createDirectory(atPath: (path as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
        try JSONSerialization.data(withJSONObject: what, options: [.sortedKeys, .withoutEscapingSlashes]).write(to: URL(fileURLWithPath: path), options: .atomic)
    }

    static func running() -> [Running] {
        list(Home.live).compactMap { name in
            guard name.hasSuffix(".json"), let pid = Int32(name.dropLast(5)), kill(pid, 0) == 0 || errno == EPERM, let d = json(Home.live+"/"+name) else { return nil }
            func n(_ k: String) -> Double { (d[k] as? NSNumber)?.doubleValue ?? 0 }
            return Running(pid: pid, film: d["film"] as? String ?? "", doing: d["doing"] as? String ?? "", frame: Int(n("frame")), done: Int(n("done")),
                           total: Int(n("total")), left: n("left"), picture: d["picture"] as? Bool ?? false, time: n("time"))
        }.sorted { $0.time > $1.time }
    }

    static func shots() -> [Shot] {
        var all: [Shot] = [], covered: [String: Date] = [:]
        let past = Home.live+"/past"
        for name in list(past) where name.hasSuffix(".jpg") {
            let path = past+"/"+name
            guard let when = date(path), let d = json(String(path.dropLast(4))+".json"), let film = d["film"] as? String else { continue }
            var camera: [String] = []
            func three(_ k: String) -> String? { (d[k] as? [NSNumber]).flatMap { $0.count == 3 ? $0.map { "\($0.doubleValue)" }.joined(separator: ",") : nil } }
            if let eye = three("eye"), let at = three("at") { camera = ["--eye", eye, "--at", at, "--focal", "\((d["focal"] as? NSNumber)?.doubleValue ?? 85)"] }
            all.append(Shot(path: path, kind: .still, film: film, date: when, frame: (d["frame"] as? NSNumber)?.doubleValue, camera: camera))
            if let file = d["file"] as? String { covered[file] = max(when, covered[file] ?? .distantPast) }
        }
        for film in list(Home.engine+"/out") where !film.hasPrefix(".") {
            for folder in ["", "/preview"] {
                let here = "\(Home.engine)/out/\(film)\(folder)"
                for name in list(here) {
                    let path = here+"/"+name, end = (name as NSString).pathExtension.lowercased()
                    guard ["mp4", "png", "jpg"].contains(end), let when = date(path) else { continue }
                    if end == "mp4" { 
                        let from = (try? String(contentsOfFile: path+".from", encoding: .utf8)).flatMap { Double($0.trimmingCharacters(in: .whitespacesAndNewlines)) }
                        all.append(Shot(path: path, kind: .movie, film: film, date: when, frame: from))
                        continue
                    }
                    if let c = covered[path], when.timeIntervalSince(c) < 5 { continue }          // the same picture is in past/
                    let still = name.hasPrefix("still_") ? Double(name.dropFirst(6).prefix { $0.isNumber }) : nil
                    all.append(Shot(path: path, kind: name.hasSuffix("_card.png") ? .sheet : .still, film: film, date: when, frame: still))
                }
            }
        }
        return all.sorted { $0.date > $1.date }
    }

    static func small(_ shot: Shot, _ side: Int) -> CGImage? {
        if shot.kind == .movie {
            let maker = AVAssetImageGenerator(asset: AVURLAsset(url: shot.url))
            maker.appliesPreferredTrackTransform = true
            maker.maximumSize = CGSize(width: side, height: side)
            return [2, 0].lazy.compactMap { try? maker.copyCGImage(at: CMTime(seconds: $0, preferredTimescale: 600), actualTime: nil) }.first
        }
        guard let source = CGImageSourceCreateWithURL(shot.url as CFURL, nil) else { return nil }
        return CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: side] as CFDictionary)
    }
}

/// A spot in a picture, and what is there.
struct Spot: Equatable {
    var x: Double, y: Double          // from 0 to 1, from the left and from the top
    var frame: Double?
    var thing: Thing?
    var asking = false
}

struct Thing: Equatable {
    var name: String, detail: String
    init?(_ d: [String: Any]) {
        // what somebody points at through a glass is behind it, unless it is only glass
        let d = d["behind"] as? [String: Any] ?? d
        let thing = d["thing"] as? String ?? "", surface = d["surface"] as? String ?? ""
        guard !(thing.isEmpty && surface.isEmpty) else { return nil }
        // a whole room is one mesh, so there the surface says more
        name = thing.isEmpty ? surface : surface.isEmpty || surface == thing || surface == "plain" ? thing : "\(thing) (\(surface))"
        let at = (d["at"] as? [NSNumber] ?? []).map { String(format: "%.3f", $0.doubleValue) }.joined(separator: ", ")
        detail = "at \(at) m, material \(d["material"] ?? "?"), number \(d["number"] ?? "?")"
    }
}

enum Notes {
    /// Ask the engine what is at a spot. Only when it is the engine that drew the picture: one built later may hold another scene.
    static func thing(_ shot: Shot, _ spot: Spot) -> Thing? {
        let tool = "\(Home.engine)/build/\(shot.film)"
        guard let frame = spot.frame ?? shot.frame, let made = Reader.date(tool), made < shot.date else { return nil }
        let r = run(tool, ["pick", "\(frame)", "\(spot.x)", "\(spot.y)"]+shot.camera, in: Home.engine, limit: 25)
        guard r.ok, let line = r.out.split(separator: "\n").last, let d = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? [String: Any] else { return nil }
        return Thing(d)
    }

    static func about(_ shot: Shot, _ spot: Spot) -> String {
        var s = "\(shot.film)"
        if let f = spot.frame ?? shot.frame { s += ", frame \(Int(f.rounded()))" }
        s += String(format: ", %.0f%% from the left and %.0f%% from the top", spot.x*100, spot.y*100)
        if let t = spot.thing { s += ", on the \(t.name) \(t.detail)" }
        if !shot.camera.isEmpty { s += ", seen with "+shot.camera.joined(separator: " ") }
        return s+", in \(shot.path)"
    }

    /// Leave it for the next command an agent runs. Returns the same words for the clipboard.
    static func say(_ words: String, _ shot: Shot, _ spot: Spot) throws -> String {
        let where_ = about(shot, spot)
        _ = try leave(words, where_, ["film": shot.film, "picture": shot.path, "x": spot.x, "y": spot.y])
        return "About \(where_): \(words)"
    }
    /// Returns the name of the note.
    static func leave(_ words: String, _ about: String, _ more: [String: Any] = [:]) throws -> String {
        let name = String(format: "%.0f-%04d.json", Date().timeIntervalSince1970*1000, Int.random(in: 0..<10000))
        try Reader.put(more.merging(["about": about, "says": words]) { $1 }, Home.live+"/said/"+name)
        return name
    }
    /// What is on screen, when nobody pointed at anything.
    static func looking(_ shot: Shot) -> String {
        "The person is looking at \(shot.film), "+(shot.kind == .still ? shot.frame.map { "frame \(Int($0.rounded())), " } ?? "" : "the whole film, ")+"in \(shot.path)"
    }

    static var waiting: Int { Reader.list(Home.live+"/said").filter { $0.hasSuffix(".json") }.count }

    /// Hold on to a live picture, because its file goes when the render ends.
    static func freeze(_ r: Running) -> Shot? {
        let past = Home.live+"/past", stem = String(format: "%@/%.0f-%@-%04d", past, Date().timeIntervalSince1970*1000, r.film, r.frame)
        do {
            try FileManager.default.createDirectory(atPath: past, withIntermediateDirectories: true)
            try FileManager.default.copyItem(atPath: "\(Home.live)/\(r.pid).jpg", toPath: stem+".jpg")
            try Reader.put(["film": r.film, "frame": r.frame], stem+".json")
        } catch { return nil }
        return Shot(path: stem+".jpg", kind: .still, film: r.film, date: Date(), frame: Double(r.frame))
    }
}
