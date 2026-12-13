package com.dyarium.shell;

import android.Manifest;
import android.content.Context;
import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;

/**
 * Plugin de gravacao nativa: grava com a tela apagada via RecordingService
 * (foreground service de microphone) e devolve o arquivo WAV para o web.
 */
@CapacitorPlugin(
        name = "DyariumRecorder",
        permissions = {
                @Permission(
                        alias = "record",
                        strings = {
                                Manifest.permission.RECORD_AUDIO,
                                Manifest.permission.POST_NOTIFICATIONS,
                        })
        })
public class DyariumRecorderPlugin extends Plugin {

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("record") != PermissionState.GRANTED) {
            requestPermissionForAlias("record", call, "onRecordPermission");
            return;
        }
        doStart(call);
    }

    @PermissionCallback
    private void onRecordPermission(PluginCall call) {
        if (getPermissionState("record") == PermissionState.GRANTED) {
            doStart(call);
        } else {
            call.reject("Permissao de microfone negada.");
        }
    }

    private void doStart(PluginCall call) {
        Context context = getContext();
        if (RecordingService.isRecording) {
            JSObject ret = new JSObject();
            ret.put("value", true);
            call.resolve(ret);
            return;
        }
        File file = new File(context.getFilesDir(), "recordings/" + System.currentTimeMillis() + ".wav");
        RecordingService.activeFile = file;
        RecordingService.activeStartedAt = System.currentTimeMillis();
        Intent intent = new Intent(context, RecordingService.class);
        intent.setAction(RecordingService.ACTION_START);
        intent.putExtra(RecordingService.EXTRA_FILE, file.getAbsolutePath());
        try {
            context.startForegroundService(intent);
        } catch (Exception e) {
            call.reject("Nao foi possivel iniciar a gravacao.");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("value", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context context = getContext();
        File file = RecordingService.activeFile;
        long startedAt = RecordingService.activeStartedAt;
        Intent intent = new Intent(context, RecordingService.class);
        intent.setAction(RecordingService.ACTION_STOP);
        try {
            context.startService(intent);
        } catch (Exception ignored) {
        }
        // Espera o servico fechar o WAV (corrigir o cabecalho) antes de devolver.
        long deadline = System.currentTimeMillis() + 3000;
        while (RecordingService.isRecording && System.currentTimeMillis() < deadline) {
            try {
                Thread.sleep(50);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
                break;
            }
        }
        JSObject ret = new JSObject();
        if (file != null && file.exists()) {
            // Caminho relativo a getFilesDir() (Directory.Data no @capacitor/filesystem).
            String root = context.getFilesDir().getAbsolutePath();
            String abs = file.getAbsolutePath();
            String rel = abs.startsWith(root + "/") ? abs.substring(root.length() + 1) : abs;
            ret.put("path", rel);
            ret.put("size", file.length());
            ret.put("durationMs", RecordingService.elapsedMs());
            ret.put("sampleRate", RecordingService.SAMPLE_RATE);
        } else {
            ret.put("path", "");
            ret.put("size", 0);
            ret.put("durationMs", 0);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void isRecording(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("value", RecordingService.isRecording);
        call.resolve(ret);
    }

    @PluginMethod
    public void pause(PluginCall call) {
        RecordingService.pauseRecording();
        JSObject ret = new JSObject();
        ret.put("paused", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void resume(PluginCall call) {
        RecordingService.resumeRecording();
        JSObject ret = new JSObject();
        ret.put("paused", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void getElapsed(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("elapsedMs", RecordingService.elapsedMs());
        call.resolve(ret);
    }

    /** Empurra nivel do mic + tempo p/ JS a ~22fps (waveform no app sem round-trip por frame). */
    private volatile boolean metering = false;
    private Thread meterThread;

    @PluginMethod
    public void startMeter(PluginCall call) {
        if (metering) {
            call.resolve();
            return;
        }
        metering = true;
        meterThread = new Thread(() -> {
            while (metering) {
                JSObject ret = new JSObject();
                ret.put("level", RecordingService.lastLevel);
                ret.put("elapsedMs", RecordingService.elapsedMs());
                notifyListeners("level", ret);
                try {
                    Thread.sleep(45);
                } catch (InterruptedException e) {
                    break;
                }
            }
        });
        meterThread.start();
        call.resolve();
    }

    @PluginMethod
    public void stopMeter(PluginCall call) {
        metering = false;
        call.resolve();
    }
}
