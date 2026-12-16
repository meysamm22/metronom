package com.meysamzarei.metronom;

import android.app.Activity;
import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.review.ReviewInfo;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;
import io.sentry.Sentry;

/**
 * Google Play's own rating prompt, and the share sheet (src/appFeedback.ts).
 *
 * Play decides whether the prompt really shows (rarely, and only for an app
 * installed from Play). It never says, so both calls resolve either way.
 */
@CapacitorPlugin(name = "AppFeedback")
public class AppFeedbackPlugin extends Plugin {

    @PluginMethod
    public void requestReview(PluginCall call) {
        Activity activity = getActivity();
        ReviewManager manager = ReviewManagerFactory.create(getContext());
        manager.requestReviewFlow().addOnCompleteListener(request -> {
            if (!request.isSuccessful()) {
                // E.g. no Play Store on this phone. Nothing to show then.
                Exception e = request.getException();
                if (e != null) Sentry.captureException(e, scope -> scope.setTag("where", "android.feedback.review"));
                call.resolve();
                return;
            }
            ReviewInfo info = request.getResult();
            manager.launchReviewFlow(activity, info).addOnCompleteListener(done -> call.resolve());
        });
    }

    @PluginMethod
    public void share(PluginCall call) {
        String title = call.getString("title", "");
        String text = call.getString("text", "");
        String url = call.getString("url");
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("text/plain");
        send.putExtra(Intent.EXTRA_SUBJECT, title);
        send.putExtra(Intent.EXTRA_TEXT, url == null ? text : text + "\n" + url);
        try {
            getActivity().startActivity(Intent.createChooser(send, "Share " + title));
            JSObject result = new JSObject();
            // Android doesn't say whether it was sent, only that the sheet opened.
            result.put("shared", true);
            call.resolve(result);
        } catch (Exception e) {
            Sentry.captureException(e, scope -> scope.setTag("where", "android.feedback.share"));
            call.reject("Couldn't open the share sheet", e);
        }
    }
}
