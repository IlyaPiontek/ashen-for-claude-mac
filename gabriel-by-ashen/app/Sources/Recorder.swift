import AppKit
import AVFoundation
import ScreenCaptureKit
import SwiftUI

/// A movie of this window, for showing the app to others. Only this window is in it, whatever else is on the screen, so it needs no permission
/// for the whole screen. Beside the movie lies a small list of where and when somebody clicked, for whoever wants to draw a pointer later.
final class Recorder: NSObject, ObservableObject, SCStreamOutput, SCStreamDelegate {
    static let shared = Recorder()
    @Published private(set) var running = false
    @Published private(set) var file: URL?
    @Published var trouble: String?
    static var folder: String { Home.work+"/Recordings" }

    private var stream: SCStream?, writer: AVAssetWriter?, picture: AVAssetWriterInput?, sound: AVAssetWriterInput?
    private var began: CMTime?, monitor: Any?, clicks: [[String: Any]] = [], size = CGSize.zero
    #if DRIVE
    var told: [Int: Int] = [:]
    #endif
    private let line = DispatchQueue(label: "recorder", qos: .userInitiated)

    @MainActor func toggle() { Task { if running { await stop() } else { await start() } } }

    @MainActor func start() async {
        guard !running, let window = NSApp.windows.first(where: { $0.identifier?.rawValue == "main" }) ?? NSApp.mainWindow else { return }
        trouble = nil
        do {
            let all = try await SCShareableContent.currentProcess
            guard let own = all.windows.first(where: { $0.windowID == CGWindowID(window.windowNumber) }) else { throw Trouble("The window was not found.") }
            let filter = SCContentFilter(desktopIndependentWindow: own), c = SCStreamConfiguration()
            let k = Double(filter.pointPixelScale)
            size = window.frame.size
            c.width = Int((window.frame.width*k/2).rounded())*2; c.height = Int((window.frame.height*k/2).rounded())*2
            c.minimumFrameInterval = CMTime(value: 1, timescale: 60)
            c.showsCursor = true; c.ignoreShadowsSingleWindow = true; c.shouldBeOpaque = false; c.includeChildWindows = true
            c.capturesAudio = true; c.sampleRate = 48000; c.channelCount = 2
            c.pixelFormat = kCVPixelFormatType_32BGRA; c.queueDepth = 8
            try FileManager.default.createDirectory(atPath: Self.folder, withIntermediateDirectories: true)
            let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd HH.mm.ss"
            let to = URL(fileURLWithPath: Self.folder+"/Gabriel \(f.string(from: Date())).mov")
            let w = try AVAssetWriter(outputURL: to, fileType: .mov)
            w.movieFragmentInterval = CMTime(value: 10, timescale: 1)          // what is there stays there, even if something ends it
            let p = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.hevc, AVVideoWidthKey: c.width, AVVideoHeightKey: c.height, AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 24_000_000, AVVideoExpectedSourceFrameRateKey: 60]])
            let s = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 192_000])
            p.expectsMediaDataInRealTime = true; s.expectsMediaDataInRealTime = true
            w.add(p); w.add(s)
            guard w.startWriting() else { throw w.error ?? Trouble("The movie could not be begun.") }
            let one = SCStream(filter: filter, configuration: c, delegate: self)
            try one.addStreamOutput(self, type: .screen, sampleHandlerQueue: line)
            try one.addStreamOutput(self, type: .audio, sampleHandlerQueue: line)
            line.sync { (writer, picture, sound, began, clicks) = (w, p, s, nil, []) }
            try await one.startCapture()
            stream = one; file = to; running = true
            monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .leftMouseUp]) { [weak self] e in
                if let self, let w = e.window {
                    let q = w.convertPoint(toScreen: e.locationInWindow), at = CMClockGetTime(CMClockGetHostTimeClock()).seconds
                    let x = q.x-window.frame.minX, y = window.frame.maxY-q.y, down = e.type != .leftMouseUp
                    self.line.async { if let b = self.began { self.clicks.append(["second": at-b.seconds, "x": x, "y": y, "down": down]) } }
                }
                return e
            }
        } catch { trouble = error.localizedDescription; line.sync { writer?.cancelWriting(); writer = nil } }
    }

    @MainActor func stop() async {
        guard running, let one = stream else { return }
        running = false; stream = nil
        if let m = monitor { NSEvent.removeMonitor(m); monitor = nil }
        try? await one.stopCapture()
        let (w, p, s, b, told) = line.sync { (writer, picture, sound, began, clicks) }
        line.sync { (writer, picture, sound) = (nil, nil, nil) }
        guard let w else { return }
        p?.markAsFinished(); s?.markAsFinished()
        await w.finishWriting()
        if let file, b != nil, let d = try? JSONSerialization.data(withJSONObject: ["width": size.width, "height": size.height, "clicks": told], options: [.prettyPrinted, .sortedKeys]) { try? d.write(to: file.deletingPathExtension().appendingPathExtension("json")) }
        if w.status != .completed { trouble = w.error?.localizedDescription ?? "The movie could not be finished." }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer b: CMSampleBuffer, of type: SCStreamOutputType) {
        guard b.isValid, let w = writer else { return }
        #if DRIVE
        if type == .screen { told[(CMSampleBufferGetSampleAttachmentsArray(b, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]])?.first?[.status] as? Int ?? -1, default: 0] += 1; if picture?.isReadyForMoreMediaData != true { told[100, default: 0] += 1 }; told[200+w.status.rawValue, default: 0] += 1 }
        #endif
        guard w.status == .writing else { return }
        if type == .screen {
            guard let a = (CMSampleBufferGetSampleAttachmentsArray(b, createIfNecessary: false) as? [[SCStreamFrameInfo: Any]])?.first, let s = a[.status] as? Int, s == SCFrameStatus.complete.rawValue else { return }
            if began == nil { began = b.presentationTimeStamp; w.startSession(atSourceTime: b.presentationTimeStamp) }
            if let p = picture, p.isReadyForMoreMediaData { p.append(b) }
        } else if type == .audio, let from = began, b.presentationTimeStamp >= from, let s = sound, s.isReadyForMoreMediaData { s.append(b) }
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) { Task { @MainActor in self.trouble = error.localizedDescription; await self.stop() } }
}

struct RecordCommands: Commands {
    @ObservedObject private var recorder = Recorder.shared
    var body: some Commands {
        CommandGroup(before: .windowList) {
            Button(recorder.running ? "Stop Recording This Window" : "Record This Window") { recorder.toggle() }.keyboardShortcut("r", modifiers: [.command, .option])
            Button("Show Recordings") { try? FileManager.default.createDirectory(atPath: Recorder.folder, withIntermediateDirectories: true); NSWorkspace.shared.open(URL(fileURLWithPath: Recorder.folder)) }
            Divider()
        }
    }
}
