import UIKit
import AVFoundation
import CoreHaptics
import Capacitor
import Sentry

/// Vibration and the camera flash on the beat, for Visual mode
/// (src/stageSignals.ts). Core Haptics gives a stronger, sharper tap than
/// UIFeedbackGenerator, which matters with the phone in a pocket on stage.
///
/// The flash needs no camera permission: only the torch is used.
@objc(StageSignalsPlugin)
public class StageSignalsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StageSignalsPlugin"
    public let jsName = "StageSignals"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "capabilities", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "signal", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "release", returnType: CAPPluginReturnPromise),
    ]

    private var haptics: CHHapticEngine?
    /// The torch is switched on a queue of its own: lockForConfiguration can
    /// take a few ms, and the bridge thread should be free for the next beat.
    private let torchQueue = DispatchQueue(label: "segno.stage-signals.torch")
    /// Bumped by every flash, so an earlier flash's "off" can't cut a newer one short.
    private var flashId = 0
    /// One report per failure kind until release(), not one per beat.
    private var reported = Set<String>()

    private var torch: AVCaptureDevice? {
        guard let device = AVCaptureDevice.default(for: .video), device.hasTorch else { return nil }
        return device
    }

    public override func load() {
        // Never leave the flash on when the app is left.
        NotificationCenter.default.addObserver(
            self, selector: #selector(appWillResignActive),
            name: UIApplication.willResignActiveNotification, object: nil)
    }

    @objc private func appWillResignActive() {
        torchQueue.async { self.setTorch(false) }
    }

    @objc func capabilities(_ call: CAPPluginCall) {
        call.resolve([
            "vibrate": CHHapticEngine.capabilitiesForHardware().supportsHaptics,
            "flash": torch != nil,
        ])
    }

    @objc func signal(_ call: CAPPluginCall) {
        if let ms = call.getInt("vibrateMs") {
            vibrate(ms: ms, intensity: Float(call.getDouble("intensity") ?? 1))
        }
        if let ms = call.getInt("flashMs") {
            flash(ms: ms)
        }
        call.resolve()
    }

    @objc func release(_ call: CAPPluginCall) {
        torchQueue.async {
            self.flashId += 1
            self.setTorch(false)
            self.reported.removeAll()
        }
        haptics?.stop(completionHandler: nil)
        haptics = nil
        call.resolve()
    }

    // MARK: Vibration

    private func hapticEngine() throws -> CHHapticEngine? {
        if let engine = haptics { return engine }
        guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return nil }
        let engine = try CHHapticEngine()
        // Haptics only: the click's audio session stays as it is.
        engine.playsHapticsOnly = true
        engine.isAutoShutdownEnabled = false
        // The system stops the engine e.g. when the app goes to the background.
        engine.stoppedHandler = { [weak self] _ in self?.haptics = nil }
        engine.resetHandler = { [weak self] in self?.haptics = nil }
        try engine.start()
        haptics = engine
        return engine
    }

    private func vibrate(ms: Int, intensity: Float) {
        do {
            guard let engine = try hapticEngine() else { return }
            let params = [
                CHHapticEventParameter(parameterID: .hapticIntensity, value: intensity),
                CHHapticEventParameter(parameterID: .hapticSharpness, value: 0.9),
            ]
            // A transient is the sharpest tap; longer ones are a continuous buzz.
            let event = ms <= 40
                ? CHHapticEvent(eventType: .hapticTransient, parameters: params, relativeTime: 0)
                : CHHapticEvent(eventType: .hapticContinuous, parameters: params,
                                relativeTime: 0, duration: Double(ms) / 1000)
            let player = try engine.makePlayer(with: CHHapticPattern(events: [event], parameters: []))
            try player.start(atTime: CHHapticTimeImmediate)
        } catch {
            haptics = nil
            report(error, "ios.signals.vibrate")
        }
    }

    // MARK: Flash

    private func flash(ms: Int) {
        torchQueue.async {
            self.flashId += 1
            let id = self.flashId
            self.setTorch(true)
            self.torchQueue.asyncAfter(deadline: .now() + .milliseconds(ms)) {
                if id == self.flashId { self.setTorch(false) }
            }
        }
    }

    /// Call on torchQueue only.
    private func setTorch(_ on: Bool) {
        guard let device = torch else { return }
        if (device.torchMode == .on) == on { return }
        do {
            try device.lockForConfiguration()
            defer { device.unlockForConfiguration() }
            if on {
                try device.setTorchModeOn(level: AVCaptureDevice.maxAvailableTorchLevel)
            } else {
                device.torchMode = .off
            }
        } catch {
            // E.g. the camera is in use by another app.
            report(error, "ios.signals.flash")
        }
    }

    private func report(_ error: Error, _ where_: String) {
        torchQueue.async {
            guard !self.reported.contains(where_) else { return }
            self.reported.insert(where_)
            SentrySDK.capture(error: error) { scope in
                scope.setTag(value: where_, key: "where")
            }
        }
    }
}
