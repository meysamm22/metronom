package com.meysamzarei.metronom;

import android.content.Context;
import android.content.pm.PackageManager;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioAttributes;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import io.sentry.Sentry;
import java.util.HashSet;
import java.util.Set;

/**
 * Vibration and the camera flash on the beat, for Visual mode
 * (src/stageSignals.ts). The flash needs no camera permission from Android 6
 * on: only the torch is used.
 *
 * Every catch reports to Sentry, once per kind until release(), not once per beat.
 */
@CapacitorPlugin(name = "StageSignals")
public class StageSignalsPlugin extends Plugin {

    private Vibrator vibrator;
    private CameraManager cameras;
    private String torchId;
    private boolean torchOn = false;
    /** Bumped by every flash, so an earlier flash's "off" can't cut a newer one short. */
    private int flashId = 0;
    private HandlerThread torchThread;
    private Handler torch;
    private final Set<String> reported = new HashSet<>();

    @Override
    public void load() {
        Context context = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            VibratorManager manager = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
            vibrator = manager != null ? manager.getDefaultVibrator() : null;
        } else {
            vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
        }
        if (vibrator != null && !vibrator.hasVibrator()) vibrator = null;

        if (context.getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)) {
            cameras = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
            torchId = findTorch();
        }
        // The torch is switched on a thread of its own, so the bridge is free
        // for the next beat.
        torchThread = new HandlerThread("segno-stage-signals");
        torchThread.start();
        torch = new Handler(torchThread.getLooper());
    }

    private String findTorch() {
        try {
            for (String id : cameras.getCameraIdList()) {
                CameraCharacteristics c = cameras.getCameraCharacteristics(id);
                Boolean flash = c.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                Integer facing = c.get(CameraCharacteristics.LENS_FACING);
                if (Boolean.TRUE.equals(flash) && facing != null && facing == CameraCharacteristics.LENS_FACING_BACK) {
                    return id;
                }
            }
        } catch (Exception e) {
            report(e, "android.signals.find-torch");
        }
        return null;
    }

    @PluginMethod
    public void capabilities(PluginCall call) {
        JSObject result = new JSObject();
        result.put("vibrate", vibrator != null);
        result.put("flash", torchId != null);
        call.resolve(result);
    }

    @PluginMethod
    public void signal(PluginCall call) {
        Integer vibrateMs = call.getInt("vibrateMs");
        if (vibrateMs != null) vibrate(vibrateMs, call.getDouble("intensity", 1.0));
        Integer flashMs = call.getInt("flashMs");
        if (flashMs != null) flash(flashMs);
        call.resolve();
    }

    @PluginMethod
    public void release(PluginCall call) {
        torch.post(() -> {
            flashId++;
            setTorch(false);
            synchronized (reported) {
                reported.clear();
            }
        });
        if (vibrator != null) vibrator.cancel();
        call.resolve();
    }

    /** Never leave the flash on when the app is left. */
    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        torch.post(() -> {
            flashId++;
            setTorch(false);
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (torchId != null) setTorch(false);
        torchThread.quitSafely();
        super.handleOnDestroy();
    }

    private void vibrate(int ms, double intensity) {
        if (vibrator == null) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                int amplitude = vibrator.hasAmplitudeControl()
                    ? (int) Math.max(1, Math.min(255, Math.round(intensity * 255)))
                    : VibrationEffect.DEFAULT_AMPLITUDE;
                VibrationEffect effect = VibrationEffect.createOneShot(ms, amplitude);
                // Media: it goes with the music playing, and follows the
                // phone's media vibration setting.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_MEDIA));
                } else {
                    vibrator.vibrate(effect, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).build());
                }
            } else {
                vibrator.vibrate(ms);
            }
        } catch (Exception e) {
            report(e, "android.signals.vibrate");
        }
    }

    private void flash(int ms) {
        if (torchId == null) return;
        torch.post(() -> {
            int id = ++flashId;
            setTorch(true);
            torch.postDelayed(() -> {
                if (id == flashId) setTorch(false);
            }, ms);
        });
    }

    /** Call on the torch thread only. */
    private void setTorch(boolean on) {
        if (torchId == null || torchOn == on) return;
        try {
            cameras.setTorchMode(torchId, on);
            torchOn = on;
        } catch (Exception e) {
            // E.g. another app is using the camera.
            report(e, "android.signals.flash");
        }
    }

    private void report(Exception e, String where) {
        synchronized (reported) {
            if (!reported.add(where)) return;
        }
        Sentry.captureException(e, scope -> scope.setTag("where", where));
    }
}
