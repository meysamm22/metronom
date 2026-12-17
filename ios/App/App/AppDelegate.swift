import UIKit
import AVFoundation
import Capacitor
import Sentry

@main
class AppDelegate: UIResponder, UIApplicationDelegate {

    // The window, app life cycle and opened links live in SceneDelegate:
    // apps built with the iOS 27 SDK must use scenes.

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        startCrashReporting()
        configureAudioSession()
        return true
    }

    /// Playback category: clicks and cues ignore the ring/silent switch.
    /// mixWithOthers lets the metronome run alongside backing tracks from
    /// other apps. Songs stop when the app leaves the screen (Player.tsx), so
    /// there is no background audio mode.
    ///
    /// Activating can block for a while, and iOS warns about doing it on the
    /// main thread. Nothing plays until the user taps Play, long after this.
    private func configureAudioSession() {
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
                try session.setActive(true)
            } catch {
                SentrySDK.capture(error: error) { scope in
                    scope.setTag(value: "ios.audio-session", key: "where")
                }
                print("Failed to configure AVAudioSession: \(error)")
            }
        }
    }

    /// Starts Sentry before the web code loads, to catch early crashes and
    /// native errors. The web code (src/sentry.ts) starts it again with the
    /// full settings, so this only needs the basics. Same privacy rules: no
    /// user data. The DSN comes from .env through capacitor.config.ts.
    ///
    /// Every Swift `catch` must report with SentrySDK.capture(error:).
    private func startCrashReporting() {
        guard let url = Bundle.main.url(forResource: "capacitor.config", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let config = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let plugins = config["plugins"] as? [String: Any],
              let settings = plugins["CrashReporting"] as? [String: Any],
              let dsn = settings["dsn"] as? String else { return }

        SentrySDK.start { options in
            options.dsn = dsn
            options.sendDefaultPii = false
            // The web code turns these on; here they would run twice.
            options.enableAutoSessionTracking = false
            options.enableAppHangTracking = false
            options.enableWatchdogTerminationTracking = false
            options.beforeSend = { event in
                event.user = nil
                return event
            }
        }
    }
}
