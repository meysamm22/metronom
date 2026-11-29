package com.meysamzarei.metronom;

import android.app.Application;
import com.getcapacitor.CapConfig;
import io.sentry.InitPriority;
import io.sentry.android.core.SentryAndroid;

/**
 * Starts Sentry before the web code loads, to catch early crashes. The web
 * code (src/sentry.ts) starts it again with the full settings, so this only
 * needs the basics. Same privacy rules: no user data. The DSN comes from .env
 * through capacitor.config.ts.
 *
 * Every Java catch must report with Sentry.captureException(e).
 */
public class SegnoCueApplication extends Application {

    @Override
    public void onCreate() {
        super.onCreate();

        String dsn = CapConfig.loadDefault(this).getPluginConfiguration("CrashReporting").getString("dsn");
        if (dsn == null || dsn.isEmpty()) return;

        SentryAndroid.init(this, options -> {
            options.setDsn(dsn);
            options.setSendDefaultPii(false);
            options.setAttachServerName(false);
            // Lets the web code's start replace this one.
            options.setInitPriority(InitPriority.LOW);
            // The web code turns these on; here they would run twice.
            options.setEnableAutoSessionTracking(false);
            options.setAnrEnabled(false);
            options.setBeforeSend((event, hint) -> {
                event.setUser(null);
                return event;
            });
        });
    }
}
