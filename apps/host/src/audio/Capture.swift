// Build separately from Probe.swift. Only an explicit --capture may start a stream.
import AVFoundation
import CryptoKit
import ScreenCaptureKit

private enum Failure: Error { case unavailable, invalidSample }

private func send(_ message: [String: Any]) throws {
    var line = try JSONSerialization.data(withJSONObject: message)
    line.append(10)
    try FileHandle.standardOutput.write(contentsOf: line)
}

// Convert the microphone's native format and the system output independently.
private final class Track {
    let name: String
    let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000,
                               channels: 1, interleaved: true)!
    var converter: AVAudioConverter?
    var pending = Data()
    var startMs: Int?

    init(_ name: String) { self.name = name }

    func append(_ sample: CMSampleBuffer, at position: Int) throws {
        guard let description = sample.formatDescription else { throw Failure.invalidSample }
        let source = AVAudioFormat(cmAudioFormatDescription: description)
        if converter?.inputFormat != source {
            try drain()
            converter = AVAudioConverter(from: source, to: format)
        }
        let capacity = AVAudioFrameCount(ceil(Double(sample.numSamples) * 16000 / source.sampleRate)) + 1024
        guard let converter, let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity)
        else { throw Failure.invalidSample }
        try sample.withAudioBufferList { list, _ in
            guard let input = AVAudioPCMBuffer(pcmFormat: source,
                bufferListNoCopy: list.unsafePointer, deallocator: nil) else { throw Failure.invalidSample }
            var supplied = false
            var error: NSError?
            let result = converter.convert(to: output, error: &error) { _, status in
                if supplied { status.pointee = .noDataNow; return nil }
                supplied = true
                status.pointee = .haveData
                return input
            }
            if result == .error || error != nil { throw Failure.invalidSample }
        }
        if startMs == nil { startMs = position }
        try collect(output)
    }

    private func collect(_ output: AVAudioPCMBuffer) throws {
        guard let samples = output.int16ChannelData else { throw Failure.invalidSample }
        pending.append(UnsafeRawPointer(samples[0]).assumingMemoryBound(to: UInt8.self),
                       count: Int(output.frameLength) * 2)
        while pending.count >= 480000 { try emit(480000) }
    }

    // A sample-rate converter can hold the last frames until it sees endOfStream.
    private func drain() throws {
        guard let converter else { return }
        guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4096) else { throw Failure.invalidSample }
        while true {
            var error: NSError?
            let status = converter.convert(to: output, error: &error) { _, state in
                state.pointee = .endOfStream
                return nil
            }
            if status == .error || error != nil { throw Failure.invalidSample }
            try collect(output)
            if status == .endOfStream || output.frameLength == 0 { break }
        }
    }

    func flush() throws {
        try drain()
        if !pending.isEmpty { try emit(pending.count) }
    }

    private func emit(_ count: Int) throws {
        guard let start = startMs else { throw Failure.invalidSample }
        let end = start + (count + 31) / 32
        var wav = Data("RIFF".utf8)
        func number<T: FixedWidthInteger>(_ value: T) {
            withUnsafeBytes(of: value.littleEndian) { wav.append(contentsOf: $0) }
        }
        number(UInt32(count + 36))
        wav.append(Data("WAVEfmt ".utf8))
        number(UInt32(16)); number(UInt16(1)); number(UInt16(1))
        number(UInt32(16000)); number(UInt32(32000)); number(UInt16(2)); number(UInt16(16))
        wav.append(Data("data".utf8))
        number(UInt32(count))
        wav.append(pending.prefix(count))
        let hash = SHA256.hash(data: wav).map { String(format: "%02x", $0) }.joined()
        try send(["track": name, "startMs": start, "endMs": end, "audioBase64": wav.base64EncodedString(),
                  "sha256": hash])
        pending.removeFirst(count)
        startMs = end
    }
}

private final class Recorder: NSObject, SCStreamDelegate, SCStreamOutput {
    let queue = DispatchQueue(label: "daily.capture")
    let mic = Track("mic"), system = Track("system")
    var origin: Double?
    var finished = false

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard !finished, sample.isValid, sample.numSamples > 0 else { return }
        let stamp = sample.presentationTimeStamp.seconds
        guard stamp.isFinite else { finish(1) }
        if origin == nil { origin = stamp }
        do {
            try (type == .microphone ? mic : system).append(sample, at: max(0, Int((stamp - origin!) * 1000)))
        } catch {
            finish(1)
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        queue.async { self.finish(1) }
    }

    func finish(_ code: Int32) -> Never {
        finished = true
        do {
            try mic.flush()
            try system.flush()
            exit(code)
        } catch {
            exit(1)
        }
    }
}

@main
struct Capture {
    static func main() async {
        guard CommandLine.arguments.dropFirst() == ["--capture"] else { exit(2) }
        do {
            guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized,
                  AVCaptureDevice.default(for: .audio)?.isConnected == true,
                  CGPreflightScreenCaptureAccess() else { throw Failure.unavailable }
            let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
            guard let display = content.displays.first else { throw Failure.unavailable }
            let filter = SCContentFilter(display: display, excludingWindows: [])
            let configuration = SCStreamConfiguration()
            configuration.capturesAudio = true
            configuration.captureMicrophone = true
            configuration.excludesCurrentProcessAudio = true
            configuration.channelCount = 1
            configuration.sampleRate = 48000
            let recorder = Recorder()
            let stream = SCStream(filter: filter, configuration: configuration, delegate: recorder)
            for type in [SCStreamOutputType.audio, .microphone] {
                try stream.addStreamOutput(recorder, type: type, sampleHandlerQueue: recorder.queue)
            }
            try await stream.startCapture()
            signal(SIGTERM, SIG_IGN)
            let stop = DispatchSource.makeSignalSource(signal: SIGTERM, queue: recorder.queue)
            try recorder.queue.sync { try send(["ready": true]) }
            await withCheckedContinuation { (resume: CheckedContinuation<Void, Never>) in
                stop.setEventHandler {
                    stop.cancel()
                    resume.resume()
                }
                stop.resume()
            }
            do {
                try await stream.stopCapture()
                recorder.queue.sync { recorder.finish(0) }
            } catch {
                recorder.queue.sync { recorder.finish(1) }
            }
        } catch {
            exit(1)
        }
    }
}
