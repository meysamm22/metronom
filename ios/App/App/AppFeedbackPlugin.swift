import UIKit
import StoreKit
import Capacitor
import Sentry

/// The App Store's own rating prompt, and the share sheet (src/appFeedback.ts).
@objc(AppFeedbackPlugin)
public class AppFeedbackPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppFeedbackPlugin"
    public let jsName = "AppFeedback"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestReview", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
    ]

    /// iOS decides whether the prompt really shows (at most 3 times a year,
    /// never in TestFlight; always in a debug build).
    @objc func requestReview(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let scene = self.bridge?.viewController?.view.window?.windowScene else {
                call.resolve()
                return
            }
            if #available(iOS 16.0, *) {
                AppStore.requestReview(in: scene)
            } else {
                SKStoreReviewController.requestReview(in: scene)
            }
            call.resolve()
        }
    }

    @objc func share(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        var items: [Any] = [text]
        if let link = call.getString("url"), let url = URL(string: link) { items.append(url) }

        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController else {
                call.resolve(["shared": false])
                return
            }
            let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
            // Mail uses this as the subject.
            sheet.setValue(call.getString("title") ?? "", forKey: "subject")
            // iPad shows it as a popover, which needs somewhere to point.
            if let popover = sheet.popoverPresentationController {
                let view = presenter.view!
                popover.sourceView = view
                popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 80, width: 1, height: 1)
                popover.permittedArrowDirections = .down
            }
            sheet.completionWithItemsHandler = { _, completed, _, error in
                if let error = error {
                    SentrySDK.capture(error: error) { scope in
                        scope.setTag(value: "ios.feedback.share", key: "where")
                    }
                }
                call.resolve(["shared": completed])
            }
            presenter.present(sheet, animated: true)
        }
    }
}
