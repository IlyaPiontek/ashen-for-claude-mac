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
    /// An idea for which the window with the questions is opened.
    static var detail = "" { didSet { NotificationCenter.default.post(name: .init("detail"), object: detail) } }
    private static func until(_ most: Double = 240, _ ok: () -> Bool) async { let t = Date(); while !ok(), Date().timeIntervalSince(t) < most { try? await Task.sleep(for: .milliseconds(30)) } }
    static func run(_ what: String, _ rest: String) async {
        let r = Room.shared, e = r.engine
        switch what {
        case "ready": await until { e.state == .ready && !e.scenes.isEmpty }
        case "projects": r.projects.read(); print("open \(r.projects.now?.name ?? "-"); "+r.projects.all.map { p in "\(p.name) [\(p.about.width)x\(p.about.height) \(p.about.fps)\(p.about.secret ? " secret" : "")]: "+p.cuts.map(\.name).joined(separator: ", ") }.joined(separator: " | ")+"; loose "+r.projects.loose.map(\.name).joined(separator: ", "))
        case "found": let p = rest.split(separator: "/").map(String.init); var f = Founding(); f.about.name = p[0]; if p.count > 3 { f.about.width = Int(p[1])!; f.about.height = Int(p[2])!; f.about.fps = Int(p[3])! }; f.about.secret = p.contains("secret"); f.take = p.contains("take"); r.found(f); try? await Task.sleep(for: .milliseconds(400))
        case "enter": r.enter(r.projects.all.first { $0.name == rest }); try? await Task.sleep(for: .milliseconds(600))
        case "film": r.new(); try? await Task.sleep(for: .milliseconds(300))
        case "cut": if let c = (r.projects.now?.cuts ?? r.projects.loose).first(where: { $0.name == rest }) { r.go(c.path); try? await Task.sleep(for: .milliseconds(400)) } else { print("no film \(rest)") }
        case "rename": if let c = r.projects.now?.cuts.first { r.rename(c, rest) }
        case "copy": if let p = r.projects.now { do { try r.projects.duplicate(p) } catch { print("copy \(error)") } }
        case "bin": if let p = r.projects.all.first(where: { $0.name == rest }) { r.throwAway(p); try? await Task.sleep(for: .seconds(1)) }
        case "shelf": UserDefaults.standard.set(Int(rest) ?? 2, forKey: "shelf")
        case "shade": Shade.set(Shade(rawValue: rest) ?? .auto); try? await Task.sleep(for: .milliseconds(400))
        case "find": r.searching = rest != "off"
        case "sheet": r.founding = Founding()
        case "turn!": r.turn(Turn.Kind(rawValue: rest))
        case "guide": UserDefaults.standard.set(rest, forKey: "guide")
        case "start": let p = rest.split(separator: " ").map(String.init); if let s = e.scenes.first(where: { $0.id == p[0] }) { r.draw(s, Array(p.dropFirst())) }
        case "updates": await Updater.shared.look(quiet: false); print("updater \(Updater.shared.state)")
        case "usage": print("tokens \(Usage.shared.total) \(Usage.shared.today)")
        case "stats": let s = Stats.shared; print("cpu \(s.cpu) gpu \(s.gpu) used \(Stats.bytes(s.used)) of \(Stats.bytes(s.memory)) free \(Stats.bytes(s.free)) of \(Stats.bytes(s.whole))")
        case "settings": NSApp.activate(ignoringOtherApps: false); Hand.settings(); try? await Task.sleep(for: .seconds(1)); print(NSApp.windows.map { $0.title+" \($0.isVisible)" })
        case "level": r.level = Level(rawValue: rest) ?? .expert; try? await Task.sleep(for: .milliseconds(400))
        case "wish": r.wish(rest, (1920, 1080)); try? await Task.sleep(for: .seconds(1)); await until(900) { Inventor.shared.busy == nil && e.jobs.isEmpty }; print("wish \(Inventor.shared.said ?? "-") trouble \(Inventor.shared.trouble ?? "-") at \(r.url?.path ?? "-")")
        case "wishes":                                // IDEA|DETAILS, with ; between them
            let p = rest.split(separator: "|").map(String.init); r.wish(p[0], (1920, 1080), details: p[1].split(separator: ";").map { "- "+$0 }.joined(separator: "\n")); try? await Task.sleep(for: .seconds(1)); await until(900) { Inventor.shared.busy == nil }; print("wish \(Inventor.shared.said ?? "-") trouble \(Inventor.shared.trouble ?? "-")"); await until { e.jobs.isEmpty }
        case "wish!": r.wish(rest, (1920, 1080)); try? await Task.sleep(for: .milliseconds(300))
        case "touch": let p = rest.split(separator: " ").compactMap { Double($0) }; r.touch(p[0], p[1]); try? await Task.sleep(for: .milliseconds(100)); await until(40) { r.change.busy == nil && r.change.spot?.title != "Looking" && (r.change.before != nil || r.change.trouble != nil) }; print("at \(r.change.spot?.name ?? "-") / \(r.change.spot?.title ?? "-") \(r.change.trouble ?? "")")
        case "tell": r.tell(rest); try? await Task.sleep(for: .milliseconds(200)); await until(600) { r.change.busy == nil }; print("talk "+r.talk.lines.map { "\($0.mine ? "I" : "it"): \($0.text)\($0.who.map { " by \($0.rawValue)" } ?? "")\($0.bad ? " BAD" : "")" }.joined(separator: " | "))
        case "tell!": r.tell(rest); try? await Task.sleep(for: .seconds(2))
        case "takeback": r.takeBack(); try? await Task.sleep(for: .seconds(1)); print("back, spot \(r.change.spot?.title ?? "-")")
        case "pieces": print("pieces \(r.pieces.map { "\($0.name) \($0.start)-\($0.end)" })")
        case "drop": if let p = r.pieces.first(where: { $0.name.hasPrefix(rest) }) { r.drop(p) }
        case "boxes":                                 // the elements of the scene that one sees
            let t = Date(); r.boxes.show(r.shown.map { r.latest($0) }); await until(180) { !r.boxes.busy && r.boxes.pictures.count >= r.boxes.all.count }
            print("boxes \(String(format: "%.1f", Date().timeIntervalSince(t))) s, \(r.boxes.pictures.count) of \(r.boxes.all.count) \(r.boxes.trouble ?? "") "+r.boxes.all.map { "\($0.kind):\($0.name)x\($0.count)" }.joined(separator: ", "))
        case "solo":
            if rest == "off" { r.together(); await until(20) { r.alone == nil }; print("together, job \(r.talk.job?.title ?? "-") \(e.jobs.count)") }
            else if let b = r.boxes.all.first(where: { $0.name == rest }) { let t = Date(); r.isolate(b); await until(30) { r.alone?.main.name == rest }; await until(60) { r.alone?.fine == true }; print("solo \(rest) fine after \(String(format: "%.2f", Date().timeIntervalSince(t))) s, \(r.alone?.count ?? 0) frames, crop \(r.alone?.crop.width ?? 0), fields \(r.change.fields.filter { $0.thing == r.change.spot?.name }.count), trouble \(r.alone?.trouble ?? "-") \(r.change.trouble ?? "-")") } else { print("no element \(rest)") }
        case "solofine": let t = Date(); try? await Task.sleep(for: .milliseconds(30)); await until(60) { r.alone?.fine == true }; print("fine after \(String(format: "%.2f", Date().timeIntervalSince(t))) s, trouble \(r.alone?.trouble ?? "-"), part \(r.alone?.part ?? "-"), spot \(r.change.spot?.name ?? "-") states \(r.change.states.count) changed \(r.change.changed) kept \(r.alone?.changed ?? false)")
        case "filled": let t = Date(); await until(Double(rest) ?? 120) { (r.alone?.have.count ?? 0) >= (r.alone?.count ?? 1) }; print("filled \(r.alone?.have.count ?? 0) of \(r.alone?.count ?? 0) after \(String(format: "%.1f", Date().timeIntervalSince(t))) s, strips \(r.alone?.strips.mapValues(\.count) ?? [:])")
        case "eye": if let b = r.boxes.all.first(where: { $0.name == rest }) { r.alone?.eye(b) }
        case "lit": r.alone?.lit = rest == "on"
        case "everything": r.alone?.everything = rest == "on"
        case "walk": let p = rest.split(separator: " ").compactMap { Double($0) }; r.alone?.grab(); r.alone?.orbit(p[0], p[1])
        case "near": let p = rest.split(separator: " ").compactMap { Double($0) }; r.alone?.nearer(p[0], p.count > 1 ? p[1] : 0.5, p.count > 2 ? p[2] : 0.5)
        case "asfilm": r.alone?.asInFilm()
        case "soloseek": r.alone?.seek(Int(rest) ?? 0)
        case "soloplay": r.alone?.play(); try? await Task.sleep(for: .seconds(Double(rest) ?? 1)); print("solo frame \(r.alone?.frame ?? -1)"); r.alone?.pause()
        case "solotouch": let p = rest.split(separator: " ").compactMap { Double($0) }; r.alone?.touch(p[0], p[1]); try? await Task.sleep(for: .milliseconds(200)); await until(20) { r.change.spot?.title != "Looking" }; try? await Task.sleep(for: .milliseconds(400)); print("touched \(r.change.spot?.name ?? "-") \(r.change.spot?.title ?? "-") part \(r.alone?.part ?? "-") main \(r.alone?.main.name ?? "-") fields \(r.change.fields.count)")
        case "wait": try? await Task.sleep(for: .seconds(Double(rest) ?? 1))
        case "only": if let s = e.scenes.first(where: { $0.id == rest }) { r.quick(s); await until(900) { !r.film.isEmpty }; try? await Task.sleep(for: .milliseconds(300)); for j in e.jobs { e.stop(j) }; print("film \(r.film.length)") } else { print("no scene \(rest)") }
        case "calm": for _ in 0..<12 { for j in e.jobs { e.stop(j) }; try? await Task.sleep(for: .milliseconds(150)) }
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
        case "nth": let all = r.film.channels.flatMap(\.clips); let k = Int(rest) ?? 0; r.chosen = all.indices.contains(k) ? Set(r.film.together(all[k].id)) : []
        case "none": r.chosen = []
        case "finish": r.finish(); await until { e.jobs.isEmpty }
        case "point": let p = rest.split(separator: " ").compactMap { Double($0) }; r.pointing = true; r.point(p[0], p[1]); try? await Task.sleep(for: .milliseconds(100)); await until(30) { r.change.busy == nil && r.change.spot?.title != "Looking" && (r.change.before != nil || r.change.trouble != nil) }; print("at \(r.change.spot?.name ?? "-") \(r.change.fields.count) fields \(r.change.trouble ?? "")")
        case "set": r.staging = rest != "off"; if r.staging { await until(120) { r.onSet.settled && r.onSet.picture != nil || r.onSet.trouble != nil } }; print("set \(r.onSet.seconds) s, room \(r.onSet.room), \(r.onSet.put.lamps.count) lamps, view \(r.onSet.view.eye) \(r.onSet.view.fov), trouble \(r.onSet.trouble ?? "-")")
        case "shelf!": r.choosing = rest != "off"; if r.choosing { try? await Task.sleep(for: .seconds(1)); await until(400) { Shelf.shared.busy == nil }; for x in Shelf.shared.reels { print("reel \(x.title) | \(x.place) | \(x.elements.map { "\($0.name) \($0.kind)" }.joined(separator: ", ")) | \(x.pictures.count) \(x.trouble ?? "")") } }
        case "invite":                                // film | element | x y
            let p = rest.split(separator: "|").map { $0.trimmingCharacters(in: .whitespaces) }, at = p[2].split(separator: " ").compactMap { Double($0) }
            guard let reel = Shelf.shared.reels.first(where: { $0.title == p[0] }), let el = reel.elements.first(where: { $0.name == p[1] }) else { print("no \(p)"); return }
            let t = Date(), many = r.onSet.put.guests?.count ?? 0; r.invite(Invite(title: el.name, film: reel.title, path: reel.id, only: el.only, kind: el.kind, best: el.at))
            await until(120) { r.onSet.placing != nil && r.onSet.settled && r.onSet.picture != nil }
            await until(60) { !r.boxes.busy }
            r.onSet.tap(at[0], at[1]); try? await Task.sleep(for: .milliseconds(200)); await until(120) { r.onSet.busy == nil && r.onSet.settled && ((r.onSet.put.guests?.count ?? 0) > many || r.onSet.trouble != nil) }
            print("invited \(r.onSet.put.guests ?? []) in \(Date().timeIntervalSince(t)) s, trouble \(r.onSet.trouble ?? r.trouble ?? "-")")
        case "guest": let p = rest.split(separator: " ").map(String.init), v = p.count > 1 ? Double(p[1]) ?? 0 : 0; if let id = r.onSet.chosen { switch p[0] { case "scale": r.onSet.guest(id, "scale") { $0.scale = v }; case "turn": r.onSet.guest(id, "turn") { $0.heading = v }; case "twin": r.onSet.twin(id); case "remove": r.onSet.remove(id); case "free": r.onSet.free(id); default: break } }; await until(60) { r.onSet.settled }; print("guests \((r.onSet.put.guests ?? []).map { "\($0.id) \($0.position) \($0.scale) \($0.heading) on \($0.on ?? "-")" }) trouble \(r.onSet.trouble ?? "-")")
        case "arrange": r.arrange(rest); await until(60) { r.onSet.settled && r.onSet.picture != nil }; print("arrange \(r.onSet.chosen ?? "-")")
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
        case "keepset": r.keepSet(); await until(60) { !r.staging || r.onSet.trouble != nil }; try? await Task.sleep(for: .seconds(1)); await until { e.jobs.isEmpty }; print("kept, trouble \(r.onSet.trouble ?? "-")")
        case "who": r.change.who = Who(rawValue: rest) ?? .local
        case "say": r.change.words = rest; r.change.make(); await until(600) { r.change.busy == nil }; print("said \(r.change.said ?? "-") hand \(r.change.hand) trouble \(r.change.trouble ?? "-")")
        case "keep": r.keepChange(); try? await Task.sleep(for: .seconds(1)); await until { e.jobs.isEmpty }
        case "new": let i = Inventor.shared; i.idea = rest; i.name = "Paper boat"; i.go(r); await until(900) { i.busy == nil }; print("new \(i.said ?? "-") trouble \(i.trouble ?? "-")"); await until { e.jobs.isEmpty }
        case "questions": let o = Question.open(in: rest); print("helps \(Question.helps(rest)), open: \(o.map(\.id))"); let t = Date(); let s = await Question.special(rest); print(String(format: "%.1f s ", Date().timeIntervalSince(t))+s.map { "\($0.title): \($0.answers.map(\.name).joined(separator: "/"))" }.joined(separator: " | "))
        case "details": Drive.detail = rest
        case "count": r.counting = rest != "off"
        case "page": let f = Finished(r.film, StatisticsPage.name(r)), w = Tally.read(r.film); print("statistics \(f.name) \(f.seconds) s: "+w.map { "\($0.title) writing \($0.writing ?? -1) render \($0.render ?? -1) \($0.finished) \($0.height)" }.joined(separator: " | ")); try? StatisticsPage.picture(w, f, Shade.now == .light ? .light : .dark)?.write(to: URL(fileURLWithPath: rest)); try? StatisticsPage.table(w).write(toFile: rest+".csv", atomically: true, encoding: .utf8)
        case "act":                                   // as a click on one of the buttons: hour night, fall rain, mist, wind, move around, off for none
            let p = rest.split(separator: " ").map(String.init), x = p.count > 1 ? p[1] : "", t = Date()
            let a: Act = p[0] == "hour" ? .hour(Hour(rawValue: x)) : p[0] == "fall" ? .fall(x == "off" ? nil : x, x == "off" ? 0 : 2.2) : p[0] == "mist" ? .mist(x == "off" ? nil : 0.35) : p[0] == "wind" ? .wind(x == "off" ? nil : 9) : .move(Move(rawValue: x))
            r.quickly([a]); try? await Task.sleep(for: .milliseconds(20)); await until(60) { r.change.busy == nil }
            print("act \(rest) \(String(format: "%.2f", Date().timeIntervalSince(t))) s, dress \(r.change.dress.map { "\($0.hourOf?.rawValue ?? "-") \($0.weather.kind) fog \($0.fog ?? -1) wind \($0.wind.map { "\($0)" } ?? "-") move \($0.move ?? "-") keys \($0.camera.count)" } ?? "none"), last \(r.talk.lines.last?.text ?? "-")")
        case "reads":                                 // a file with a wish on each line, and before it whole, thing NAME or person NAME
            for l in ((try? String(contentsOfFile: rest, encoding: .utf8)) ?? "").split(separator: "\n") { let p = l.split(separator: "|", maxSplits: 1).map(String.init), a = p[0].split(separator: " ", maxSplits: 1).map(String.init); let s: Subject = a[0] == "thing" ? .thing(a[1]) : a[0] == "person" ? .person(a[1]) : .whole; print("READ \(p[1]) => \(Instant.read(p[1], about: s, names: ["paper boat", "lantern", "lantern lid", "water", "far hills", "robot", "red ball", "snow"]).map { "\($0.acts)" } ?? "nobody")") }
        case "wear": if let f = r.change.clothes { r.nudge(f, Wardrobe.with(rest, Wardrobe.now(r.change.now(f)))); try? await Task.sleep(for: .milliseconds(400)); await until(60) { r.settled }; print("wears \(Wardrobe.now(r.change.now(f)))") } else { print("nobody was clicked") }
        case "paint": let p = rest.split(separator: " ").map(String.init); if let f = r.change.fields.first(where: { $0.thing == r.change.spot?.name && $0.path == p[0] }) { r.nudge(f, f.type == "color" ? f.written(NSColor(hex: p[1])) : p[1] as Any); await until(60) { r.settled } }
        case "showing": await until(30) { !r.change.isShowing }; print("shown")
        case "books": print("books \(Books.read(Home.work).scenes.map { k, e in "\(k): result \(Int(e.result ?? -1)) writing \(Int(e.writing ?? -1)) changes \(e.changes) \(Int(e.changing)) s tokens \(e.tokens.mapValues(\.all)) triangles \(e.triangles ?? -1) lines \(e.lines ?? -1)" })")
        case "new!": let i = Inventor.shared; i.idea = rest; i.name = ""; i.go(r)
        case "quota": Quotas.shared.look(after: 0); await until(30) { Brain.agents.allSatisfy { Quotas.shared.all[$0] != nil } }; print("quota \(Quotas.shared.all.map { "\($0.key.name): \($0.value.map { "\($0.name) \($0.left) % left, \($0.again) \($0.model)" })" })")
        case "pretend": let p = rest.split(separator: " ").map(String.init); Quotas.shared.pretend(Who(rawValue: p[0]) ?? .claude, Int(p[1]) ?? 5)
        case "panel":                                 // the panel and the hint as an image, also when the screen is off
            let v = VStack(alignment: .leading, spacing: 18) { BrainButton(local: true); QuotaHint().frame(width: 620); BrainPanel(brain: Brain.shared, local: true).frame(width: 410); if let p = Books.prompt(Home.scenes+"/subway.py") { PromptView(prompt: p) {} } }.padding(20).background(Color.panel).environment(\.colorScheme, Shade.now == .light ? .light : .dark)
            let i = ImageRenderer(content: v); i.scale = 2
            if let c = i.cgImage { try? NSBitmapImageRep(cgImage: c).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: rest)) }
        case "exact": Brain.shared.look(); await until(60) { !Brain.shared.exact.models.isEmpty }; print("exact \(Brain.shared.exact.version) \(Brain.shared.exact.models.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value) \(Brain.plain($0.value))" }) title \(Brain.shared.title)"); for i in ["claude-opus-5-6", "claude-sonnet-5", "claude-opus-5-20261101", "claude-opus-5-6-20261101", "claude-fable-5-2[1m]", "claude-3-5-haiku-20241022", "claude-haiku-5-latest"] { print("  \(i) -> \(Brain.plain(i))") }
        case "renew": Brain.shared.renew(); await until(300) { !Brain.shared.renewing }; print("renewed \(Brain.shared.renewed ?? "-") now \(Brain.shared.exact.version)")
        case "tour": Tour.shared.start(r)
        case "until": await until(180) { "\(Tour.shared.step.map { "\($0)" } ?? "none")" == rest }; try? await Task.sleep(for: .milliseconds(700)); print("tour at \(Tour.shared.step.map { "\($0)" } ?? "none"): \(Tour.shared.told)")
        case "help": Tour.shared.help(r)
        case "goon": Tour.shared.next(r)
        case "tint": if let m = Mood.all.first(where: { $0.name == rest }) { r.tint(m.name) { m.put(on: &$0) } }
        case "words": r.write(); r.caption("text") { $0.words?.text = rest }
        case "nudge": let p = rest.split(separator: " ").map(String.init); if let f = r.change.fields.first(where: { $0.thing == r.change.spot?.name && $0.path == p[0] }) { r.nudge(f, Double(p[1]) ?? p[1] as Any); await until(60) { r.settled }; print("nudged \(r.change.hand)") } else { print("no field \(p[0]) in \(r.change.fields.map(\.id))") }
        case "nudge!": let p = rest.split(separator: " ").map(String.init); if let f = r.change.fields.first(where: { $0.thing == r.change.spot?.name && $0.path == p[0] }) { r.nudge(f, Double(p[1]) ?? p[1] as Any) } else { print("no field \(p[0])") }
        case "back": r.back(); try? await Task.sleep(for: .milliseconds(Int(rest) ?? 1500)); print("back, spot \(r.change.spot?.title ?? "-"), take \(r.shown?.id ?? "-"), coming \(r.coming), sharp \(r.sharp.map { "\($0.scene.suffix(30)) \($0.of.count)" } ?? "-")")
        case "let": r.letGo(); print("let go, sharp \(r.sharp.map { "\($0.frame)" } ?? "-")")
        case "tune": r.tune(rest)
        case "wishtall": r.wish(rest, Held.portrait.size); try? await Task.sleep(for: .seconds(1))
        case "settle": await until(600) { Inventor.shared.busy == nil && e.jobs.isEmpty }; print("settled, trouble \(Inventor.shared.trouble ?? "-")"); r.projects.read()
        case "another": r.another(); try? await Task.sleep(for: .milliseconds(700)); print("another: film \(r.film.name) \(r.film.isEmpty) url \(r.url?.lastPathComponent ?? "-") project \(r.projects.now?.name ?? "-") asked \(r.asked)")
        case "held": UserDefaults.standard.set(rest, forKey: "held"); try? await Task.sleep(for: .milliseconds(300))
        case "shape": print("film \(r.film.width)x\(r.film.height), called \(r.called), size \(r.size.name), url \(r.url?.path ?? "-")")
        case "films":                                 // the films as an image, also when the screen is off
            r.projects.read(); let v = Films(room: r, projects: r.projects, engine: e).background(Color.panel).environment(\.colorScheme, Shade.now == .light ? .light : .dark)
            let w = NSWindow(contentRect: .init(x: 0, y: 0, width: 560, height: 420), styleMask: [.titled], backing: .buffered, defer: false); let h = NSHostingView(rootView: v); w.contentView = h; w.appearance = NSApp.appearance; w.setContentSize(h.fittingSize); w.orderBack(nil)
            try? await Task.sleep(for: .seconds(2)); w.setContentSize(h.fittingSize); try? await Task.sleep(for: .milliseconds(500))
            if let b = h.bitmapImageRepForCachingDisplay(in: h.bounds) { h.cacheDisplay(in: h.bounds, to: b); try? b.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: rest)) }; w.orderOut(nil)
        case "takes": print("takes \(r.film.pictures.flatMap { r.film.channels[$0].clips }.compactMap { $0.take.flatMap { Take.now($0) } }.map { "\($0.id) \($0.music) \($0.size)" })")
        case "next": r.adding = rest != "off"; try? await Task.sleep(for: .seconds(1))
        case "win": let p = rest.split(separator: " ").compactMap { Double($0) }; if let w = NSApp.windows.first(where: { $0.identifier?.rawValue == "main" }) { w.setContentSize(NSSize(width: p[0], height: p[1])); try? await Task.sleep(for: .milliseconds(500)); print("window \(w.frame.size) smallest \(w.contentMinSize)") }
        case "ideas": if let k = r.shown { for n in 0..<4 { print("ideas \(Idea.some(for: k, turn: n).map(\.words))") }; print("things \(Idea.things(k))"); if rest == "special" { let d = Date(); print("special \((try? await Idea.special(for: k).map(\.words)) ?? []) \(Date().timeIntervalSince(d)) s") } }
        case "photo": r.photo = rest == "on"; print("photo \(r.photo), drafts \(r.drafts)")
        case "rate": r.edit { $0.change(fps: Int(rest) ?? 30) }; print("rate \(r.film.fps), \(r.film.length) frames, drafts \(r.drafts)")
        case "prompt": let p = r.film.channels.flatMap(\.clips).compactMap { Books.prompt($0.take.flatMap { Take.now($0) }?.source) }.first; print("prompt \(p.map { "\($0.title): \($0.text) | \($0.with ?? "-")" } ?? "none")"); if rest == "again", let p { r.again(p); try? await Task.sleep(for: .seconds(1)); print("again \(Inventor.shared.idea.prefix(60)) open \(r.inventing)") } else if rest == "show" { r.prompting = p; try? await Task.sleep(for: .seconds(1)) }
        case "by": let p = rest.split(separator: " ").map(String.init); Brain.shared.who = Who(rawValue: p.first ?? "") ?? .claude; Brain.shared.choose(p.count > 1 ? p[1] : "", for: Brain.shared.who); Brain.shared.think(p.count > 2 ? p[2] : "", for: Brain.shared.who); print("brain \(Brain.shared.title) \(Brain.shared.words(Brain.shared.who)) of \((Brain.shared.models[Brain.shared.who] ?? []).map(\.id))")
        case "typekeys":                              // "\n" is Return and "\r" is Command and Return
            guard let w = NSApp.keyWindow ?? NSApp.windows.first(where: \.isVisible) else { break }
            for c in rest.replacingOccurrences(of: "\\n", with: "\n").replacingOccurrences(of: "\\r", with: "\r") {
                let ret = c == "\n" || c == "\r", s = ret ? "\r" : String(c)
                for t in [NSEvent.EventType.keyDown, .keyUp] { if let e = NSEvent.keyEvent(with: t, location: .zero, modifierFlags: c == "\r" ? .command : [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, characters: s, charactersIgnoringModifiers: s, isARepeat: false, keyCode: ret ? 36 : 0) { if c == "\r", NSApp.keyWindow == nil { if t == .keyDown { print("equivalent \(w.performKeyEquivalent(with: e))") } } else { NSApp.sendEvent(e) } } }
                try? await Task.sleep(for: .milliseconds(20))
            }
            try? await Task.sleep(for: .milliseconds(200)); print("typed \(String(reflecting: (w.firstResponder as? NSTextView)?.string ?? "nobody listens")) idea \(String(reflecting: Inventor.shared.idea)) busy \(Inventor.shared.busy ?? "no")")
        case "gpu": e.limit(Double(rest) ?? 70)
        case "load":                                  // NAME|MOVIE: a finished movie as a film of its own in the open project
            let p = rest.split(separator: "|").map(String.init)
            if !r.film.isEmpty { r.new(); try? await Task.sleep(for: .milliseconds(150)) }
            if let s = await Source.open(p[1]) as Source?? ?? nil { let (w, h) = (Int(s.size.width.rounded()), Int(s.size.height.rounded())), fps = max(1, Int(s.fps.rounded())); if w > 0 { r.edit { $0.width = w; $0.height = h; $0.fps = fps } } }
            await r.bring([URL(fileURLWithPath: p[1])]); r.store(); try? await Task.sleep(for: .milliseconds(1800))
            if let u = r.url?.path, let c = r.projects.now?.cuts.first(where: { $0.path == u }) { r.rename(c, p[0]) }
            try? await Task.sleep(for: .milliseconds(500)); print("loaded \(r.film.name) \(r.film.width)x\(r.film.height) \(r.film.fps) \(r.film.length) \(r.trouble ?? "")")
        case "lay":                                   // NAME|SCENE: a scene of the engine as a draft in a film of its own
            let p = rest.split(separator: "|").map(String.init)
            if !r.film.isEmpty { r.new(); try? await Task.sleep(for: .milliseconds(150)) }
            if let s = e.scenes.first(where: { $0.id == p[1] }) { r.draw(s, ["--size", "draft"]); await until(1800) { e.jobs.isEmpty }; r.store(); try? await Task.sleep(for: .milliseconds(1800)); if let u = r.url?.path, let c = r.projects.now?.cuts.first(where: { $0.path == u }) { r.rename(c, p[0]) } }
            try? await Task.sleep(for: .milliseconds(500)); print("laid \(r.film.name) \(r.film.width)x\(r.film.height) \(r.film.length) \(r.trouble ?? "")")
        case "import": await r.bring([URL(fileURLWithPath: rest)])
        case "save": try? FileManager.default.createDirectory(atPath: Home.films, withIntermediateDirectories: true); r.saveTo(URL(fileURLWithPath: rest))
        case "open": r.open(URL(fileURLWithPath: rest))
        case "film?", "state": print("film \(r.film.length) frames at \(r.film.fps), \(r.film.width)x\(r.film.height); "+r.film.channels.map { c in "\(c.name): "+c.clips.map { "\($0.start)-\($0.end) \($0.name) \(r.film.origin($0).map { "\($0.height)\($0.draft ? " draft" : "")" } ?? "")" }.joined(separator: ", ") }.joined(separator: " | ")+"; drafts \(r.drafts); sharp \(r.sharp?.frame ?? -1); jobs \(e.jobs.map { "\($0.title) \($0.state)" }); trouble \(r.trouble ?? "-")")
        case "take": if let t = Take.read(rest+"/take.json") { r.edit { _ = $0.add(t, at: 0) }; try? await Task.sleep(for: .milliseconds(800)) } else { print("no take \(rest)") }
        case "dim": let p = rest.split(separator: " ").map(String.init); r.edit { f in if let c = f.channels.firstIndex(where: { $0.name == p[0] }), !f.channels[c].clips.isEmpty { f.channels[c].clips[0].look.opacity = Double(p[1]) ?? 1 } }; try? await Task.sleep(for: .milliseconds(1200))
        case "hide": r.edit { f in if let c = f.channels.firstIndex(where: { $0.name == rest }) { f.channels[c].hidden.toggle() } }; try? await Task.sleep(for: .milliseconds(1200))
        case "origins": print("origins, drafts \(r.drafts), to draw \(r.film.unfinished(r.size).map { "\($0.frames) \($0.whole ? "whole" : "layers")" }): "+r.film.pictures.flatMap { r.film.channels[$0].clips }.compactMap { c in r.film.origin(c).map { "\(c.role?.name ?? "-") \($0.height) \($0.draft ? "draft" : "final")\($0.whole ? " whole" : "")\($0.empty ? " empty" : "")" } }.joined(separator: "; "))
        case "frame":                                 // the film as the player puts it together, at the frame where it stands
            if let g = r.player.generator(960), let i = try? await g.image(at: r.player.moment(r.player.frame)).image { try? NSBitmapImageRep(cgImage: i).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: rest)); print("frame \(r.player.frame)") } else { print("no frame") }
        case "shot": shot(rest)
        case "bye": NSApp.terminate(nil)
        case "front": NSApp.activate(ignoringOtherApps: true); NSApp.windows.first { $0.identifier?.rawValue == "main" }?.orderFrontRegardless(); try? await Task.sleep(for: .milliseconds(600)); print("active \(NSApp.isActive)")
        case "record": if rest == "off" { await Recorder.shared.stop() } else { await Recorder.shared.start() }; print("record \(Recorder.shared.running) \(Recorder.shared.file?.path ?? "-") trouble \(Recorder.shared.trouble ?? "-") \(Recorder.shared.told)")
        case "click":                                 // in points from the top left of the window
            let p = rest.split(separator: " ").compactMap { Double($0) }
            guard p.count == 2, let w = NSApp.windows.first(where: { $0.identifier?.rawValue == "main" }) else { break }
            for k in [NSEvent.EventType.leftMouseDown, .leftMouseUp] { if let e = NSEvent.mouseEvent(with: k, location: NSPoint(x: p[0], y: w.frame.height-p[1]), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: w.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1) { NSApp.sendEvent(e) }; try? await Task.sleep(for: .milliseconds(60)) }
            try? await Task.sleep(for: .milliseconds(500))
        case "quit": Inventor.shared.stop(); r.change.stop(); try? await Task.sleep(for: .milliseconds(300)); r.engine.quit(); Bench.shared.end(); exit(0)
        default: print("what is \(what)?")
        }
    }
    private static func shot(_ to: String) {
        typealias Make = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
        guard let f = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage") else { print("no way to take a picture"); return }
        let make = unsafeBitCast(f, to: Make.self)
        guard let w = to.contains("settings") ? NSApp.windows.first(where: { $0.isVisible && $0.identifier?.rawValue != "main" && $0.styleMask.contains(.titled) }) : NSApp.windows.first(where: { $0.identifier?.rawValue == "main" }) else { print("no window"); return }
        let one = w.attachedSheet ?? w
        if CGDisplayIsAsleep(CGMainDisplayID()) != 0 {        // nothing is put on the glass now, so the window draws itself
            for (n, v) in [("", w.contentView!.superview ?? w.contentView!)]+(one === w ? [] : [("-sheet", one.contentView!)]) {
                guard let r = v.bitmapImageRepForCachingDisplay(in: v.bounds) else { continue }
                v.cacheDisplay(in: v.bounds, to: r)
                try? r.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: to.replacingOccurrences(of: ".png", with: n+".png")))
            }
            return
        }
        guard let i = make(.null, 8, UInt32(w.windowNumber), 1)?.takeRetainedValue() else { print("no picture"); return }
        try? NSBitmapImageRep(cgImage: i).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: to))
        for (k, p) in NSApp.windows.filter({ $0.isVisible && $0 !== w && $0 !== one && $0.className.contains("Popover") }).enumerated() { if let j = make(.null, 8, UInt32(p.windowNumber), 1)?.takeRetainedValue() { try? NSBitmapImageRep(cgImage: j).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: to.replacingOccurrences(of: ".png", with: "-popover\(k).png"))) } }
        if one !== w, let j = make(.null, 8, UInt32(one.windowNumber), 1)?.takeRetainedValue() { try? NSBitmapImageRep(cgImage: j).representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: to.replacingOccurrences(of: ".png", with: "-sheet.png"))) }
    }
}
extension Room { func saveTo(_ u: URL) { film_name(u.deletingPathExtension().lastPathComponent); write(u) } }
#endif
