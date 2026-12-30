import AVFoundation
import AppKit
import SwiftUI

/// A file on the disk, opened once.
final class Source: @unchecked Sendable {
    let asset: AVURLAsset, video: AVAssetTrack?, audio: AVAssetTrack?
    let seconds: Double, size: CGSize, turn: CGAffineTransform, fps: Double
    private init(_ a: AVURLAsset, _ v: AVAssetTrack?, _ s: AVAssetTrack?, _ seconds: Double, _ size: CGSize, _ turn: CGAffineTransform, _ fps: Double) {
        asset = a; video = v; audio = s; self.seconds = seconds; self.size = size; self.turn = turn; self.fps = fps
    }
    private static let lock = NSLock()
    nonisolated(unsafe) private static var known: [String: Source] = [:]
    static func open(_ path: String) async -> Source? {
        let made = ((try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
        let key = "\(path)|\(made)"
        if let k = lock.withLock({ known[key] }) { return k }
        let a = AVURLAsset(url: URL(fileURLWithPath: path), options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
        guard let (tracks, length) = try? await a.load(.tracks, .duration) else { return nil }
        let v = tracks.first { $0.mediaType == .video }, s = tracks.first { $0.mediaType == .audio }
        var size = CGSize.zero, turn = CGAffineTransform.identity, fps = 0.0
        if let v, let (n, t, f) = try? await v.load(.naturalSize, .preferredTransform, .nominalFrameRate) { size = n; turn = t; fps = Double(f) }
        let made_ = Source(a, v, s, length.seconds, size, turn, fps)
        lock.withLock { known[key] = made_ }
        return made_
    }
    static let pictures = ["png", "jpg", "jpeg", "heic", "tif", "tiff", "webp"], movies = ["mov", "mp4", "m4v"], sounds = ["wav", "mp3", "m4a", "aif", "aiff", "caf", "flac"]
    static func kind(_ path: String) -> String? {
        let e = (path as NSString).pathExtension.lowercased()
        return pictures.contains(e) ? "picture" : movies.contains(e) ? "movie" : sounds.contains(e) ? "sound" : nil
    }
}

/// The film as something that plays: tracks, the plan of the picture and the plan of the sound.
struct Built {
    var composition: AVMutableComposition, picture: AVMutableVideoComposition, sound: AVMutableAudioMix
    /// `only`: one channel alone, for an export in parts. `layered`: front and background each on its own, also where one picture would do.
    static func make(_ film: Film, only: UUID? = nil, clear: Bool = false, fixed: Bool = false, layered: Bool = false, most: Int = .max) async throws -> Built {
        let c = AVMutableComposition(), rate = CMTimeScale(film.fps*100), length = max(1, film.length)
        func time(_ frame: Int) -> CMTime { CMTime(value: CMTimeValue(frame*100), timescale: rate) }
        // Something has to be there from the first frame to the last, so there is a black strip below everything.
        guard let black = await Black.source(), let strip = black.video, let base = c.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) else { throw Trouble("The player could not start.") }
        try base.insertTimeRange(CMTimeRange(start: .zero, duration: CMTime(value: 1, timescale: 1)), of: strip, at: .zero)
        base.scaleTimeRange(CMTimeRange(start: .zero, duration: CMTime(value: 1, timescale: 1)), toDuration: time(length))
        let anySolo = film.pictures.contains { film.channels[$0].solo }, soloSound = film.sounds.contains { film.channels[$0].solo }
        var tracks: [UUID: (CMPersistentTrackID, CGAffineTransform)] = [:], levels: [AVMutableAudioMixInputParameters] = []

        /// A clip and what is seen of it beyond its ends. Where the file has nothing more, its first or last frame stays.
        func lay(_ clip: Clip, _ r: (front: Int, back: Int), _ begin: Double, _ track: AVAssetTrack, _ to: AVMutableCompositionTrack, _ seconds: Double, picture: Bool) throws {
            let fps = Double(film.fps), fine: CMTimeScale = 60000, want = begin-Double(r.front)*clip.speed
            let missing = min(r.front, Int((max(0, -want)/clip.speed).rounded(.up))), a = clip.start-r.front+missing, b = clip.end+r.back
            let from = max(0, want+Double(missing)*clip.speed)/fps, span = min(Double(b-a)*clip.speed/fps, max(0, seconds-from))
            guard span > 0 else { return }
            func stay(_ second: Double, _ at: CMTime, _ frames: Int) throws {
                let one = CMTimeRange(start: CMTime(seconds: max(0, second), preferredTimescale: fine), duration: CMTime(seconds: min(span, 1/fps), preferredTimescale: fine))
                try to.insertTimeRange(one, of: track, at: at)
                to.scaleTimeRange(CMTimeRange(start: at, duration: one.duration), toDuration: time(frames))
            }
            if picture, missing > 0 { try stay(from, time(a-missing), missing) }
            let range = CMTimeRange(start: CMTime(seconds: from, preferredTimescale: fine), duration: CMTime(seconds: span, preferredTimescale: fine))
            try to.insertTimeRange(range, of: track, at: time(a))
            let wanted = clip.speed == 1 ? CMTime(seconds: span, preferredTimescale: rate) : CMTime(seconds: span/clip.speed, preferredTimescale: rate)
            if clip.speed != 1 { to.scaleTimeRange(CMTimeRange(start: time(a), duration: range.duration), toDuration: wanted) }
            let rest = b-a-Int((span/clip.speed*fps+0.01).rounded(.down))
            if picture, r.back > 0, rest > 0 { try stay(from+span-1/fps, time(b-rest), rest) }
        }
        /// Clips that overlap while one takes over from the other lie on different tracks.
        func free(_ lanes: inout [(track: AVMutableCompositionTrack, end: Int)], _ type: AVMediaType, _ range: Range<Int>) -> Int? {
            if let k = lanes.firstIndex(where: { $0.end <= range.lowerBound }) { lanes[k].end = range.upperBound; return k }
            guard let t = c.addMutableTrack(withMediaType: type, preferredTrackID: kCMPersistentTrackID_Invalid) else { return nil }
            lanes.append((t, range.upperBound))
            return lanes.count-1
        }
        let duck = Duck(film)
        for k in film.channels.indices {
            let channel = film.channels[k]
            if let only, only != channel.id { continue }
            if channel.kind == .picture, !channel.hidden || only != nil, !anySolo || channel.solo || only != nil {
                var lanes: [(track: AVMutableCompositionTrack, end: Int)] = []
                for clip in channel.clips {
                    guard clip.words == nil, !clip.still, let origin = film.origin(clip, layered: layered || only != nil), !origin.empty, let source = await Source.open(origin.file), let video = source.video else { continue }
                    let r = film.reach(clip, k)
                    guard let n = free(&lanes, .video, clip.start-r.front..<clip.end+r.back) else { continue }
                    try lay(clip, r, origin.from, video, lanes[n].track, source.seconds, picture: true)
                    tracks[clip.id] = (lanes[n].track.trackID, source.turn)
                }
            }
            let heard = !channel.hidden && (channel.kind == .picture || !soloSound || channel.solo) && !(channel.kind == .picture && soloSound)
            guard heard || only != nil else { continue }
            var lanes: [(track: AVMutableCompositionTrack, end: Int)] = [], mixed: [AVMutableAudioMixInputParameters] = []
            for clip in channel.clips where !clip.quiet && (channel.kind == .sound || clip.sounds) {
                guard let file = clip.file, let source = await Source.open(file), let audio = source.audio else { continue }
                let r = film.reach(clip, k), a = clip.start-r.front, b = clip.end+r.back
                guard let n = free(&lanes, .audio, a..<b) else { continue }
                if n == mixed.count { let m = AVMutableAudioMixInputParameters(track: lanes[n].track); m.audioTimePitchAlgorithm = .spectral; mixed.append(m) }
                try lay(clip, r, clip.from, audio, lanes[n].track, source.seconds, picture: false)
                // the loudness from point to point: fades, taking over, and going down under a voice, all at once
                let base = clip.gain*(channel.kind == .sound ? channel.level : 1), low = channel.duck == true && channel.kind == .sound
                let mine = film.turning(clip, k)?.range, next = channel.clips.first { $0.start == clip.end }.flatMap { film.turning($0, k) }.flatMap { $0.from == nil ? nil : $0.range }
                func loud(_ f: Int) -> Float {
                    var v = base
                    if clip.fadeIn > 0, f < clip.start+clip.fadeIn { v *= max(0, Double(f-clip.start)/Double(clip.fadeIn)) }
                    if clip.fadeOut > 0, f > clip.end-clip.fadeOut { v *= max(0, Double(clip.end-f)/Double(clip.fadeOut)) }
                    if let mine { v *= sin(min(1, max(0, Double(f-mine.lowerBound)/Double(mine.count))) * .pi/2) }
                    if let next { v *= cos(min(1, max(0, Double(f-next.lowerBound)/Double(next.count))) * .pi/2) }
                    return Float(low ? v*duck.level(f) : v)
                }
                var points: Set<Int> = [a, b, clip.start+clip.fadeIn, clip.end-clip.fadeOut]
                for w in [mine, next].compactMap({ $0 }) { for i in 0...6 { points.insert(w.lowerBound+w.count*i/6) } }
                if low { points.formUnion(duck.points) }
                let all = points.filter { $0 >= a && $0 <= b }.sorted(), values = all.map(loud)
                if Set(values).count == 1 { mixed[n].setVolume(values[0], at: time(a)) } else { for i in 0..<all.count-1 { mixed[n].setVolumeRamp(fromStartVolume: values[i], toEndVolume: values[i+1], timeRange: CMTimeRange(start: time(all[i]), end: time(all[i+1]))) } }
            }
            levels += mixed
        }
        // the film in stretches, each with the clips that are there
        var cuts: Set<Int> = [0, length]
        let seen = film.pictures.reversed().filter { k in only == nil ? !film.channels[k].hidden && (!anySolo || film.channels[k].solo) : film.channels[k].id == only }
        for k in seen { for clip in film.channels[k].clips { let r = film.reach(clip, k); for f in [clip.start, clip.end, clip.start-r.front, clip.end+r.back] { cuts.insert(max(0, min(length, f))) } } }
        let edges = cuts.sorted()
        let parts = zip(edges, edges.dropFirst()).map { a, b in
            Stretch(CMTimeRange(start: time(a), end: time(b)), seen.flatMap { k in
                film.channels[k].clips.filter { let r = film.reach($0, k); return $0.start-r.front < b && $0.end+r.back > a }.compactMap { clip -> Stretch.Layer? in
                    let track = tracks[clip.id]
                    if track == nil && clip.words == nil && !clip.still { return nil }
                    return Stretch.Layer(clip: clip.id, channel: film.channels[k].id, track: track?.0, turn: track?.1 ?? .identity)
                }
            }, base: base.trackID, clear: clear, fixed: fixed ? film : nil)
        }
        let v = AVMutableVideoComposition()
        v.customVideoCompositorClass = Compositor.self
        let k = min(1, Double(most)/Double(film.height))                      // for looking at it, no more dots than the screen shows
        v.renderSize = CGSize(width: (Double(film.width)*k/2).rounded()*2, height: (Double(film.height)*k/2).rounded()*2)
        v.frameDuration = CMTime(value: 100, timescale: rate)
        v.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
        v.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
        v.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2
        v.instructions = parts
        let mix = AVMutableAudioMix()
        mix.inputParameters = levels
        return Built(composition: c, picture: v, sound: mix)
    }
}

/// Where somebody speaks, and how far music goes down there: to a quarter, a moment before the first word, and slowly up again after the last.
struct Duck {
    private var spoken: [(Double, Double)] = []
    private let down: Double, up: Double
    init(_ film: Film) {
        let fps = Double(film.fps)
        down = max(1, 0.15*fps); up = max(1, 0.5*fps)
        for c in film.channels.filter({ $0.role == .voice && !$0.hidden }).flatMap(\.clips).filter({ !$0.quiet }).sorted(by: { $0.start < $1.start }) {
            if let l = spoken.last, Double(c.start) <= l.1+up { spoken[spoken.count-1].1 = max(l.1, Double(c.end)) } else { spoken.append((Double(c.start), Double(c.end))) }
        }
    }
    var points: Set<Int> { Set(spoken.flatMap { [Int(($0.0-down).rounded(.down)), Int($0.0), Int($0.1), Int(($0.1+up).rounded(.up))] }) }
    func level(_ f: Int) -> Double {
        let f = Double(f), much = spoken.map { a, b in f < a-down || f > b+up ? 0 : f < a ? (f-a+down)/down : f <= b ? 1 : 1-(f-b)/up }.max() ?? 0
        return 1-0.75*min(1, max(0, much))
    }
}

struct Trouble: LocalizedError { var errorDescription: String?; init(_ s: String) { errorDescription = s } }

/// One second of black, made on this Mac the first time it is needed.
enum Black {
    static func source() async -> Source? {
        let folder = Home.caches
        try? FileManager.default.createDirectory(atPath: folder, withIntermediateDirectories: true)
        let path = folder+"/black.mov"
        if let s = await Source.open(path), s.video != nil { return s }
        try? FileManager.default.removeItem(atPath: path)
        guard let w = try? AVAssetWriter(url: URL(fileURLWithPath: path), fileType: .mov) else { return nil }
        let i = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.proRes422Proxy, AVVideoWidthKey: 64, AVVideoHeightKey: 36])
        let a = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: i, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: 64, kCVPixelBufferHeightKey as String: 36])
        w.add(i)
        w.startWriting()
        w.startSession(atSourceTime: .zero)
        for k in 0..<2 {
            var b: CVPixelBuffer?
            CVPixelBufferCreate(nil, 64, 36, kCVPixelFormatType_32BGRA, [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary, &b)
            guard let b else { return nil }
            CVPixelBufferLockBaseAddress(b, [])
            memset(CVPixelBufferGetBaseAddress(b)!, 0, CVPixelBufferGetDataSize(b))
            CVPixelBufferUnlockBaseAddress(b, [])
            while !i.isReadyForMoreMediaData { try? await Task.sleep(for: .milliseconds(2)) }
            a.append(b, withPresentationTime: CMTime(value: CMTimeValue(k), timescale: 2))
        }
        i.markAsFinished()
        w.endSession(atSourceTime: CMTime(value: 1, timescale: 1))
        await w.finishWriting()
        return await Source.open(path)
    }
}

/// Plays the film. The picture is taken from the player frame by frame, so nothing flickers when the film is built again, and what is
/// on the screen always has a frame number.
@MainActor final class Player: ObservableObject {
    @Published private(set) var frame = 0
    @Published private(set) var playing = false
    @Published var loop = false
    @Published private(set) var trouble: String?
    let player = AVPlayer()
    private(set) var picture: CVPixelBuffer?
    var drawn: (() -> Void)?                      // a new picture is there
    private var output: AVPlayerItemVideoOutput?, built: Built?
    private var film = Film(), round = 0, wish: Int?, seeking = false, rate: Float = 1
    private var wholes: Set<UUID> = []
    /// Somebody looks at the channels one by one, so front and background are needed each on its own.
    var layered = false { didSet { if layered != oldValue { show(film) } } }
    private var building: Task<Void, Never>?

    init() { player.actionAtItemEnd = .pause; player.automaticallyWaitsToMinimizeStalling = false }

    private func time(_ f: Int) -> CMTime { CMTime(value: CMTimeValue(f*100), timescale: CMTimeScale(film.fps*100)) }

    /// Another film, or the same one with something moved.
    func show(_ new: Film, again: Bool = false) {
        let one = new.wholes(layered), same = !again && new.cutLike(film) && built != nil && one == wholes
        film = new; wholes = one
        Stage.shared.set(new)
        if same { return refresh() }
        round += 1
        let mine = round, layered = layered
        building?.cancel()
        building = Task {
            do {
                let b = try await Built.make(new, layered: layered, most: 1080)
                guard mine == round, !Task.isCancelled else { return }
                let item = AVPlayerItem(asset: b.composition)
                item.videoComposition = b.picture
                item.audioMix = b.sound
                item.audioTimePitchAlgorithm = .spectral
                let out = AVPlayerItemVideoOutput(pixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferMetalCompatibilityKey as String: true, kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any]])
                item.add(out)
                let went = playing
                output = out; built = b; seeking = false; wish = nil; trouble = nil
                player.replaceCurrentItem(with: item)
                seek(min(frame, max(0, new.length-1)))
                if went { player.rate = rate }
            } catch { if mine == round { trouble = error.localizedDescription } }
        }
    }
    /// Only how things look has changed: the same tracks, drawn again.
    private func refresh() {
        guard let b = built, let item = player.currentItem, let new = b.picture.mutableCopy() as? AVMutableVideoComposition else { return }
        built?.picture = new
        item.videoComposition = new
    }
    func redraw() { refresh() }

    func seek(_ to: Int) {
        let f = max(0, min(to, max(0, film.length-1)))
        frame = f
        wish = f
        go()
    }
    private func go() {
        guard !seeking, let f = wish, player.currentItem != nil else { return }
        wish = nil; seeking = true
        player.seek(to: time(f), toleranceBefore: .zero, toleranceAfter: .zero) { _ in Task { @MainActor in self.seeking = false; self.go() } }
    }
    func toggle() { playing ? pause() : play() }
    func play(_ speed: Float = 1) {
        guard film.length > 1 else { return }
        if speed > 0 && frame >= film.length-1 { seek(0) }
        rate = speed; playing = true
        player.rate = speed
    }
    func pause() {
        guard playing else { return }
        player.rate = 0; playing = false
        seek(frame)
    }
    func step(_ by: Int) { if playing { pause() }; seek(frame+by) }

    /// Called once for every picture of the screen.
    func tick() {
        guard let item = player.currentItem, let out = output else { return }
        let t = item.currentTime()
        if out.hasNewPixelBuffer(forItemTime: t) {
            var at = CMTime.invalid
            if let p = out.copyPixelBuffer(forItemTime: t, itemTimeForDisplay: &at) { picture = p; drawn?() }
        }
        guard playing else { return }
        let f = min(max(0, film.length-1), Int((t.seconds*Double(film.fps)+1e-3).rounded(.down)))
        if f != frame { frame = max(0, f) }
        if player.rate == 0 || f >= film.length-1 {
            if loop && rate > 0 { player.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero); player.rate = rate; frame = 0 }
            else if f >= film.length-1 || (rate < 0 && f <= 0) { player.rate = 0; playing = false }
        }
    }
    /// The film at some frames, small, for looking at it frame by frame.
    func generator(_ width: Int) -> AVAssetImageGenerator? {
        guard let b = built else { return nil }
        let g = AVAssetImageGenerator(asset: b.composition)
        g.videoComposition = b.picture
        g.maximumSize = CGSize(width: width, height: 0)
        g.requestedTimeToleranceBefore = .zero; g.requestedTimeToleranceAfter = .zero
        return g
    }
    func moment(_ f: Int) -> CMTime { time(f) }
}

extension Film {
    /// Whether two films are cut the same way, so that only the look of things is different.
    func cutLike(_ other: Film) -> Bool {
        guard width == other.width, height == other.height, fps == other.fps, channels.count == other.channels.count else { return false }
        for (a, b) in zip(channels, other.channels) {
            guard a.id == b.id, a.hidden == b.hidden, a.solo == b.solo, a.clips.count == b.clips.count else { return false }
            if a.kind == .sound && (a.level != b.level || a.duck != b.duck) { return false }
            for (p, q) in zip(a.clips, b.clips) {
                guard p.id == q.id, p.file == q.file, p.start == q.start, p.length == q.length, p.from == q.from, p.speed == q.speed, p.quiet == q.quiet, (p.words == nil) == (q.words == nil), p.turn?.length == q.turn?.length else { return false }
                if (a.kind == .sound || p.sounds) && (p.gain != q.gain || p.fadeIn != q.fadeIn || p.fadeOut != q.fadeOut) { return false }
            }
        }
        return true
    }
}

// MARK: Export

enum Format: String, CaseIterable, Identifiable {
    case h264, hevc, prores, transparent, parts
    var id: String { rawValue }
    var name: String { switch self { case .h264: "MP4, H.264"; case .hevc: "MP4, HEVC"; case .prores: "ProRes 422"; case .transparent: "ProRes 4444 with transparency"; case .parts: "Every channel as its own file" } }
    var about: String {
        switch self {
        case .h264: "Plays everywhere. For X, YouTube and messages."
        case .hevc: "The same quality in a smaller file. For newer devices."
        case .prores: "Large and nearly without loss. For further editing."
        case .transparent: "Where nothing is behind the film, it stays see-through."
        case .parts: "A folder: pictures in ProRes 4444 with transparency, sounds in M4A. For Final Cut, Resolve or After Effects."
        }
    }
    var preset: String { switch self { case .h264: AVAssetExportPresetHighestQuality; case .hevc: AVAssetExportPresetHEVCHighestQuality; case .prores: AVAssetExportPresetAppleProRes422LPCM; default: AVAssetExportPresetAppleProRes4444LPCM } }
    var type: AVFileType { switch self { case .h264, .hevc: .mp4; default: .mov } }
    var ending: String { switch self { case .h264, .hevc: "mp4"; default: "mov" } }
}

@MainActor final class Exporter: ObservableObject {
    @Published private(set) var done = 0.0
    @Published private(set) var running = false
    @Published private(set) var what = ""
    @Published var trouble: String?
    @Published var made: URL?
    private var task: Task<Void, Never>?

    func start(_ film: Film, _ format: Format, to url: URL) {
        guard !running else { return }
        running = true; done = 0; trouble = nil; made = nil
        task = Task {
            do {
                if format == .parts { try await parts(film, url) } else { what = "Writing \(url.lastPathComponent)"; try await one(film, format, url, only: nil, share: 0...1) }
                made = url
            } catch is CancellationError {} catch { trouble = error.localizedDescription }
            running = false
        }
    }
    func stop() { task?.cancel() }

    private func one(_ film: Film, _ format: Format, _ url: URL, only: UUID?, share: ClosedRange<Double>, sound: Bool = false) async throws {
        let b = try await Built.make(film, only: only, clear: format == .transparent || format == .parts, fixed: true)
        if sound { for t in b.composition.tracks(withMediaType: .video) { b.composition.removeTrack(t) } }
        guard let s = AVAssetExportSession(asset: b.composition, presetName: sound ? AVAssetExportPresetAppleM4A : format.preset) else { throw Trouble("This Mac cannot write this format.") }
        if !sound { s.videoComposition = b.picture }
        s.audioMix = b.sound
        s.audioTimePitchAlgorithm = .spectral
        s.timeRange = CMTimeRange(start: .zero, duration: CMTime(value: CMTimeValue(film.length*100), timescale: CMTimeScale(film.fps*100)))
        s.shouldOptimizeForNetworkUse = format == .h264 || format == .hevc
        let fresh = url.deletingLastPathComponent().appending(path: ".\(UUID().uuidString.prefix(8))-\(url.lastPathComponent)")
        defer { try? FileManager.default.removeItem(at: fresh) }
        let watch = Task { for await state in s.states(updateInterval: 0.2) { if case .exporting(let p) = state { done = share.lowerBound+p.fractionCompleted*(share.upperBound-share.lowerBound) } } }
        defer { watch.cancel() }
        try await s.export(to: fresh, as: sound ? .m4a : format.type)
        try Task.checkCancellation()
        if FileManager.default.fileExists(atPath: url.path) { _ = try FileManager.default.replaceItemAt(url, withItemAt: fresh) } else { try FileManager.default.moveItem(at: fresh, to: url) }
    }
    private func parts(_ film: Film, _ folder: URL) async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let all = film.channels.filter { !$0.clips.isEmpty && !$0.hidden }
        for (k, c) in all.enumerated() {
            what = "Writing \(c.name)"
            let sound = c.kind == .sound
            let safe = c.name.replacing(#/[^\w .-]+/#, with: "-")
            try await one(film, .parts, folder.appending(path: "\(k+1) \(safe).\(sound ? "m4a" : "mov")"), only: c.id, share: Double(k)/Double(all.count)...Double(k+1)/Double(all.count), sound: sound)
        }
    }
}
