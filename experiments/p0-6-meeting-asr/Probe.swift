import AVFoundation
import CoreAudio
import ScreenCaptureKit

struct Track: Encodable {
    let permission: String
    let deviceAvailable: Bool
    let configured: Bool
    let recording = false
}

@main
struct Probe {
    static func hasOutputDevice() -> Bool {
        var property = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyDefaultOutputDevice,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        var device = AudioDeviceID(kAudioObjectUnknown)
        var size = UInt32(MemoryLayout<AudioDeviceID>.size)
        let status = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject),
                                                &property, 0, nil, &size, &device)
        return status == noErr && device != kAudioObjectUnknown
    }

    static func main() throws {
        guard CommandLine.arguments.dropFirst() == ["--probe"] else {
            FileHandle.standardError.write(Data("usage: probe --probe\n".utf8))
            exit(2)
        }
        // A preflight never requests permission and never starts a stream.
        let configuration = SCStreamConfiguration()
        configuration.capturesAudio = true
        configuration.captureMicrophone = true

        let micPermission: String
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized: micPermission = "authorized"
        case .notDetermined: micPermission = "notDetermined"
        case .restricted: micPermission = "restricted"
        case .denied: micPermission = "denied"
        @unknown default: micPermission = "unknown"
        }
        var displays: UInt32 = 0
        let hasDisplay = CGGetActiveDisplayList(0, nil, &displays) == .success && displays > 0
        let tracks = [
            "mic": Track(permission: micPermission,
                         deviceAvailable: AVCaptureDevice.default(for: .audio)?.isConnected == true,
                         configured: configuration.captureMicrophone),
            "system": Track(permission: CGPreflightScreenCaptureAccess() ? "authorized" : "notGranted",
                            deviceAvailable: hasDisplay && hasOutputDevice(), configured: configuration.capturesAudio)
        ]
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        print(String(decoding: try encoder.encode(tracks), as: UTF8.self))
    }
}
