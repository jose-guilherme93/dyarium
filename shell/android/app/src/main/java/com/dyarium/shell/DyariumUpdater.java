package com.dyarium.shell;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.util.Log;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;

/**
 * Auto-update nativo: busca o update.json do canal (GitHub release), compara o
 * versionCode e MOSTRA UM DIALOGO "nova versao" dentro do app (nao depende de
 * permissao de notificacao). "Atualizar" baixa o APK (barra de progresso),
 * confere sha256/tamanho e abre o instalador. O usuario instala uma vez por
 * link; tudo depois vem daqui.
 */
public final class DyariumUpdater {

    private static final String TAG = "DyariumUpdater";
    private static final String CHANNEL_ID = "dyarium-update";
    private static final int PROGRESS_ID = 4713;
    private static final String PREFS = "updater";
    private static final String PREF_LAST_CHECK = "lastCheck";
    private static final String PREF_DISMISSED = "dismissedVersion";
    private static final long CHECK_INTERVAL_MS = 15 * 60 * 1000;
    private static final int MAX_BYTES = 256 * 1024 * 1024;

    private static volatile boolean busy = false;

    private DyariumUpdater() {}

    public static void onResumeCheck(Activity activity) {
        if (activity == null || activity.isFinishing() || busy) return;
        SharedPreferences prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long last = prefs.getLong(PREF_LAST_CHECK, 0L);
        if (now - last < CHECK_INTERVAL_MS) return;
        prefs.edit().putLong(PREF_LAST_CHECK, now).apply();
        final Activity a = activity;
        new Thread(() -> check(a)).start();
    }

    private static void check(Activity a) {
        try {
            String json = httpGet(updateUrl());
            JSONObject obj = new JSONObject(json);
            final long remote = obj.optLong("versionCode", 0);
            final String apkUrl = obj.optString("apkUrl", "");
            final String sha256 = obj.optString("sha256", "");
            final long size = obj.optLong("size", 0);
            final long local = localVersionCode(a);
            Log.i(TAG, "check: remote=" + remote + " local=" + local + " url=" + apkUrl);
            if (remote <= 0 || apkUrl.isEmpty() || remote <= local) return;

            SharedPreferences prefs = a.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (prefs.getLong(PREF_DISMISSED, 0L) == remote) return;

            a.runOnUiThread(() -> showUpdateDialog(a, remote, apkUrl, sha256, size));
        } catch (Exception e) {
            Log.e(TAG, "check falhou: " + e, e);
        }
    }

    private static void showUpdateDialog(Activity a, long remote, String apkUrl, String sha256, long size) {
        if (a.isFinishing()) return;
        new AlertDialog.Builder(a, R.style.DyDialog)
            .setTitle("Nova vers\u00e3o dispon\u00edvel")
            .setMessage("Toque em Atualizar para instalar agora.")
            .setCancelable(true)
            .setNegativeButton("Depois", (d, w) -> a.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putLong(PREF_DISMISSED, remote).apply())
            .setPositiveButton("Atualizar", (d, w) -> startDownload(a, apkUrl, sha256, size))
            .show();
    }

    private static void startDownload(Activity a, String apkUrl, String sha256, long size) {
        busy = true;
        ensureChannel(a);
        final Context ctx = a.getApplicationContext();
        new Thread(() -> {
            try {
                File apk = download(ctx, apkUrl, size);
                if (apk == null) { fail(ctx, "download falhou"); return; }
                if (!sha256.isEmpty() && !sha256.equalsIgnoreCase(sha256(apk))) {
                    apk.delete();
                    fail(ctx, "sha256 nao confere");
                    return;
                }
                Log.i(TAG, "APK pronto: " + apk.getAbsolutePath() + " (" + apk.length() + " bytes)");
                a.runOnUiThread(() -> {
                    cancelNotification(ctx);
                    launchInstall(ctx, apk);
                    busy = false;
                });
            } catch (Exception e) {
                fail(ctx, "erro: " + e);
            }
        }).start();
    }

    private static void fail(Context ctx, String msg) {
        Log.e(TAG, msg);
        busy = false;
        cancelNotification(ctx);
    }

    private static void launchInstall(Context ctx, File apk) {
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apk);
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(uri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(install);
        } catch (Exception e) {
            Log.e(TAG, "nao consegui abrir o instalador: " + e, e);
        }
    }

    private static File download(Context context, String apkUrl, long expectedSize) {
        File out = new File(context.getCacheDir(), "update.apk");
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(apkUrl).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(60000);
            int code = conn.getResponseCode();
            Log.i(TAG, "download http " + code);
            if (code < 200 || code >= 300) return null;
            long written = 0;
            try (InputStream in = conn.getInputStream();
                 FileOutputStream os = new FileOutputStream(out)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    os.write(buf, 0, n);
                    written += n;
                    if (written > MAX_BYTES) return null;
                    if (expectedSize > 0) showProgress(context, (int) (written * 100 / expectedSize));
                }
            }
            if (expectedSize > 0 && written != expectedSize) return null;
            return out;
        } catch (Exception e) {
            Log.e(TAG, "download erro: " + e, e);
            if (out.exists()) out.delete();
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void showProgress(Context context, int percent) {
        ensureChannel(context);
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        Notification n = new Notification.Builder(context, CHANNEL_ID)
            .setContentTitle("Baixando atualizacao")
            .setContentText(percent + "%")
            .setSmallIcon(R.drawable.ic_stat_dyarium)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, percent, false)
            .build();
        nm.notify(PROGRESS_ID, n);
    }

    private static void cancelNotification(Context context) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.cancel(PROGRESS_ID);
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                nm.createNotificationChannel(
                    new NotificationChannel(CHANNEL_ID, "Atualizacao", NotificationManager.IMPORTANCE_DEFAULT));
            }
        }
    }

    private static long localVersionCode(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    private static String updateUrl() {
        // Release publico do proprio repositorio (como os scripts do app); nao e segredo.
        return "https://github.com/jose-guilherme93/dyarium/releases/download/shell-latest/update.json";
    }

    private static String httpGet(String url) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setInstanceFollowRedirects(true);
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(15000);
        try (InputStream in = conn.getInputStream()) {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = in.read(buf)) > 0) {
                bos.write(buf, 0, n);
                if (bos.size() > 65536) break;
            }
            return bos.toString("UTF-8");
        } finally {
            conn.disconnect();
        }
    }

    private static String sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new java.io.FileInputStream(f)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
        }
        StringBuilder sb = new StringBuilder();
        for (byte b : md.digest()) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
