import AppKit
import PDFKit
import SwiftUI

/// Files that the person gives to Claude: pictures, texts, PDFs, archives. They are copied into `given/<film>/`, which git ignores, and made
/// readable there, because Claude has no tools of its own for that: archives are unpacked, a PDF gets its text and its pages as pictures.
enum Given {
    static let home = Home.engine+"/given", waiting = home+"/.waiting"
    struct No: LocalizedError { var errorDescription: String?; init(_ s: String) { errorDescription = s } }
    private static let disk = FileManager.default
    private static let seen: Set = ["png", "jpg", "jpeg", "gif", "webp"], drawn: Set = ["heic", "heif", "tif", "tiff", "bmp", "psd", "avif", "jp2", "dng", "cr2", "nef", "arw"]
    private static let written: Set = ["doc", "docx", "rtf", "odt"], packed: Set = ["zip", "tar", "tgz", "tbz", "txz", "7z", "rar"]
    private static let instead = ["key": "Export it as a PDF", "pages": "Export it as a PDF", "ppt": "Export it as a PDF", "pptx": "Export it as a PDF", "numbers": "Export it as a PDF or CSV",
                                  "xls": "Save it as a PDF or CSV", "xlsx": "Save it as a PDF or CSV", "mov": "Give a few pictures from it", "mp4": "Give a few pictures from it", "m4v": "Give a few pictures from it"]
    static let pages = 30, most = 3000, large = 1_000_000_000

    /// Copies one file or folder into a folder of its own under `waiting`. Returns that folder, and what is in it in words for Claude.
    static func take(_ from: URL) throws -> (folder: String, about: String) {
        let name = tidy(from.lastPathComponent), end = from.pathExtension.lowercased()
        let folder = waiting+"/"+UUID().uuidString, to = folder+"/"+name
        try disk.createDirectory(atPath: folder, withIntermediateDirectories: true)
        do {
            var isFolder: ObjCBool = false
            guard disk.fileExists(atPath: from.path, isDirectory: &isFolder) else { throw No("The file is not there any more.") }
            if let how = instead[end] { throw No("Gabriel cannot read this kind. \(how).") }
            if isFolder.boolValue {
                try weigh(from)
                try disk.copyItem(atPath: from.path, toPath: to)
                return (folder, try whole(folder, "a folder"))
            }
            if (try from.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0) > 300_000_000 { throw No("The file is larger than 300 MB.") }
            if packed.contains(end) || name.lowercased().hasSuffix(".tar.gz") {
                try unpack(from.path, folder)
                return (folder, try whole(folder, "what was unpacked from \(name)"))
            }
            try disk.copyItem(atPath: from.path, toPath: to)
            guard let about = ready(to) else { throw No("Gabriel cannot read this kind of file.") }
            return (folder, "\(name), \(about)")
        } catch {
            try? disk.removeItem(atPath: folder)
            throw error
        }
    }

    /// A name that is safe as a file, and that Claude Code does not take for its own instructions.
    static func tidy(_ name: String) -> String {
        var s = String(name.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) || $0 == "/" || $0 == ":" ? "-" : Character($0) })
        while s.hasPrefix(".") { s.removeFirst() }
        if s.isEmpty { s = "file" }
        return ["claude.md", "claude.local.md", "agents.md"].contains(s.lowercased()) ? s+".txt" : s
    }

    private static func weigh(_ folder: URL) throws {
        var n = 0, size = 0
        for case let f as URL in disk.enumerator(at: folder, includingPropertiesForKeys: [.fileSizeKey]) ?? .init() {
            n += 1; size += (try? f.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            if n > most || size > large { throw No("There is too much in it: at most \(most) files and 1 GB.") }
        }
    }

    private static func unpack(_ file: String, _ folder: String) throws {
        let list = run("/usr/bin/tar", ["-tvf", file], in: folder, limit: 60)
        let lines = list.out.split(separator: "\n"), size = lines.reduce(0) { $0+(($1.split(separator: " ", maxSplits: 5).dropFirst(4).first).flatMap { Int($0) } ?? 0) }
        guard list.ok, !lines.isEmpty else { throw No("The archive cannot be opened.") }
        if lines.count > most || size > large { throw No("There is too much in it: at most \(most) files and 1 GB.") }
        // tar keeps to the folder: no way up, no absolute paths, nothing through a link. No file may be larger than the whole was said to be
        let r = run("/bin/sh", ["-c", "ulimit -f \(large/512); exec /usr/bin/tar -xf \"$1\" -C \"$2\"", "sh", file, folder], in: folder, limit: 180)
        if !r.ok { throw No(r.err.lowercased().contains("passphrase") || r.err.lowercased().contains("encrypt") ? "The archive has a password. Unpack it and give the files." : "The archive cannot be unpacked.") }
        try weigh(URL(fileURLWithPath: folder))
    }

    /// Everything in a folder: throw away what must not or need not be here, and make the rest readable.
    private static func whole(_ folder: String, _ what: String) throws -> String {
        let all = (disk.enumerator(atPath: folder)?.allObjects as? [String] ?? []).sorted { $0.count > $1.count }     // the inner ones first, because names change
        for path in all {
            let full = folder+"/"+path, name = (path as NSString).lastPathComponent, a = try? disk.attributesOfItem(atPath: full), kind = a?[.type] as? FileAttributeType
            let links = (a?[.referenceCount] as? NSNumber)?.intValue ?? 1
            if name.hasPrefix(".") || name == "__MACOSX" || (kind != .typeRegular && kind != .typeDirectory) || (kind == .typeRegular && links > 1) { try? disk.removeItem(atPath: full); continue }
            let good = tidy(name)
            if good != name { try disk.moveItem(atPath: full, toPath: (full as NSString).deletingLastPathComponent+"/"+good) }
        }
        let files = (disk.enumerator(atPath: folder)?.allObjects as? [String] ?? []).sorted().filter { (try? disk.attributesOfItem(atPath: folder+"/"+$0))?[.type] as? FileAttributeType == .typeRegular }
        guard !files.isEmpty else { throw No("There is nothing in it.") }
        var lines: [String] = []
        for (k, f) in files.enumerated() where k < 60 { lines.append("  - \(f), "+(ready(folder+"/"+f) ?? "of a kind that you cannot read")) }
        if files.count > 60 { lines.append("  - and \(files.count-60) more") }
        return "\(what), \(files.count) \(files.count == 1 ? "file" : "files"):\n"+lines.joined(separator: "\n")
    }

    /// Puts beside a file what Claude can read of it. Returns what it is, or nil when it cannot be read.
    private static func ready(_ file: String) -> String? {
        let url = URL(fileURLWithPath: file), name = url.lastPathComponent, end = url.pathExtension.lowercased()
        if seen.contains(end) || drawn.contains(end) {
            guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), let p = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
                  let w = p[kCGImagePropertyPixelWidth] as? Int, let h = p[kCGImagePropertyPixelHeight] as? Int else { return nil }
            if seen.contains(end), max(w, h) <= 3000 { return "a picture" }
            guard let small = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 2000] as CFDictionary),
                  jpg(small, file+".small.jpg") else { return nil }
            return "a picture, to read as \(name).small.jpg"
        }
        if end == "pdf" {
            guard let d = PDFDocument(url: url), !d.isLocked, d.pageCount > 0 else { return nil }
            var says = "a PDF with \(d.pageCount) \(d.pageCount == 1 ? "page" : "pages")"
            if let t = d.string?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty, (try? t.write(toFile: file+".txt", atomically: true, encoding: .utf8)) != nil { says += ", its text in \(name).txt" }
            let into = file+".pages"
            try? disk.createDirectory(atPath: into, withIntermediateDirectories: true)
            for k in 0..<min(d.pageCount, pages) {
                guard let page = d.page(at: k) else { continue }
                let b = page.bounds(for: .cropBox), s = 1500/max(b.width, b.height, 1)
                let picture = page.thumbnail(of: CGSize(width: max(1, b.width*s), height: max(1, b.height*s)), for: .cropBox)
                if let c = picture.cgImage(forProposedRect: nil, context: nil, hints: nil) { _ = jpg(c, String(format: "%@/%02d.jpg", into, k+1)) }
            }
            return says+", "+(d.pageCount > pages ? "the first \(pages) pages" : "the pages")+" as pictures in \(name).pages/"
        }
        if written.contains(end) {
            return run("/usr/bin/textutil", ["-convert", "txt", "-output", file+".txt", file], in: Home.engine, limit: 30).ok ? "a document, its text in \(name).txt" : nil
        }
        guard let h = FileHandle(forReadingAtPath: file), let head = try? h.read(upToCount: 65536) ?? Data(), !head.contains(0) else { return nil }
        // the end of the piece may cut a letter in two
        return (0..<4).contains { String(data: head.dropLast($0), encoding: .utf8) != nil } ? "a text" : nil
    }
    private static func jpg(_ c: CGImage, _ to: String) -> Bool {
        guard let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: to) as CFURL, "public.jpeg" as CFString, 1, nil) else { return false }
        CGImageDestinationAddImage(d, c, [kCGImageDestinationLossyCompressionQuality: 0.85] as CFDictionary)
        return CGImageDestinationFinalize(d)
    }

    /// Moves what was taken to its film. Returns where it is, seen from the engine's folder.
    static func settle(_ folder: String, _ name: String, _ film: String) throws -> String {
        let to = home+"/"+film, stem = tidy((name as NSString).deletingPathExtension)
        try disk.createDirectory(atPath: to, withIntermediateDirectories: true)
        var free = stem, k = 2
        while disk.fileExists(atPath: to+"/"+free) { free = "\(stem) \(k)"; k += 1 }
        try disk.moveItem(atPath: folder, toPath: to+"/"+free)
        return "given/\(film)/\(free)/"
    }
}

/// Files that wait to be sent with the next words.
@MainActor final class Tray: ObservableObject {
    struct Paper: Identifiable, Equatable {
        let id = UUID()
        var name: String
        var folder: String?, trouble: String?
        var about = ""
        init(_ name: String) { self.name = name }
    }
    @Published private(set) var papers: [Paper] = []
    var busy: Bool { papers.contains { $0.folder == nil && $0.trouble == nil } }
    var good: [Paper] { papers.filter { $0.folder != nil } }

    func add(_ files: [URL]) {
        for url in files where url.isFileURL {
            let new = Paper(url.lastPathComponent)
            papers.append(new)
            DispatchQueue.global(qos: .userInitiated).async {
                let r = Result { try Given.take(url) }
                DispatchQueue.main.async {
                    guard let k = self.papers.firstIndex(where: { $0.id == new.id }) else { if case .success(let t) = r { try? FileManager.default.removeItem(atPath: t.folder) }; return }
                    switch r {
                    case .success(let t): self.papers[k].folder = t.folder; self.papers[k].about = t.about
                    case .failure(let e): self.papers[k].trouble = e.localizedDescription
                    }
                }
            }
        }
    }
    func remove(_ p: Paper) {
        papers.removeAll { $0.id == p.id }
        if let f = p.folder { try? FileManager.default.removeItem(atPath: f) }
    }
    func clear() { for p in papers { remove(p) } }
    /// Everything in it, in a tray of its own. This one is empty then and can be cleared.
    func emptied() -> Tray { let t = Tray(); t.papers = papers; papers = []; return t }

    /// Moves them to the film and says in words for Claude what there is and where. Nil when there is nothing.
    func hand(to film: String) throws -> (names: [String], about: String)? {
        var names: [String] = [], lines: [String] = []
        for p in good {
            guard let f = p.folder else { continue }
            lines.append("- \(try Given.settle(f, p.name, film)) holds \(p.about)")
            names.append(p.name)
            papers.removeAll { $0.id == p.id }
        }
        papers = []
        return names.isEmpty ? nil : (names, "The person gave you these files:\n"+lines.joined(separator: "\n"))
    }

    func choose() {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = true; panel.canChooseDirectories = true; panel.canChooseFiles = true
        panel.message = "Pictures, texts, PDFs, documents, zip files or folders"
        panel.prompt = "Add"
        panel.begin { if $0 == .OK { self.add(panel.urls) } }
    }
}

/// The files that go with the next words, each with a way to take it back.
struct Papers: View {
    @ObservedObject var tray: Tray
    var body: some View {
        if !tray.papers.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(tray.papers) { p in
                        HStack(spacing: 5) {
                            if p.trouble != nil { Image(systemName: "exclamationmark.triangle").foregroundStyle(.orange) }
                            else if p.folder == nil { ProgressView().controlSize(.mini) } else { Image(systemName: "doc") }
                            Text(p.name).lineLimit(1).truncationMode(.middle).frame(maxWidth: 200)
                            if let t = p.trouble { Text(t).foregroundStyle(.orange).lineLimit(1) }
                            Button { tray.remove(p) } label: { Image(systemName: "xmark.circle.fill") }.buttonStyle(.plain).foregroundStyle(.secondary).accessibilityLabel("Remove \(p.name)")
                        }.fixedSize().padding(.horizontal, 8).padding(.vertical, 4).background(.quaternary, in: .rect(cornerRadius: 7)).help(p.trouble ?? p.name)
                    }
                }
            }.frame(height: 26)
        }
    }
}
