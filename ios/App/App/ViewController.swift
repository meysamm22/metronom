import UIKit
import Capacitor

/// The app's own Capacitor screen, to register the plugins that live in the
/// app itself rather than in node_modules.
class ViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(StageSignalsPlugin())
        bridge?.registerPluginInstance(AppFeedbackPlugin())
    }
}
