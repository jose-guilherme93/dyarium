package com.dyarium.shell;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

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
 * versionCode, baixa o APK novo, confere sha256/tamanho e abre o instalador.
 * Roda dentro do app (MainActivity chama onResumeCheck) — o usuario instala uma
 * vez por link e nunca mais precisa de loja nem de reinstalar na mao.
 *
 * A URL nao e segredo (e um release publico do repositorio); fica em
 * BuildConfig.SHELL_UPDATE_URL com um default, sobreponivel no build.
 */
public final class DyariumUpdater {

    private static final String CHANNEL_ID = "dyarium-update";
    private static final int NOTIFICATION_ID = 4713;
    private static final String PREFS = "updater";
    private static final String PREF_LAST_CHECK = "lastCheck";
    private static final long CHECK_INTERVAL_MS = 15 * 60 * 1000;
    private static final int MAX_BYTES = 256 * 1024 * 1024;

    private static volatile boolean downloading = false;
    private static final Handler main = new Handler(Looper.getMainLooper());

    private DyariumUpdater() {}

    public static void onResumeCheck(Context context) {
        long now = System.currentTimeMillis();
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long last = prefs.getLong(PREF_LAST_CHECK, 0L);
        if (now - last < CHECK_INTERVAL_MS) return;
        prefs.edit().putLong(PREF_LAST_CHECK, now).apply();
        new Thread(() -> check(context.getApplicationContext())).start();
    }

    private static void check(Context context) {
        String json;
        try {
            json = httpGet(updateUrl());
            JSONObject obj = new JSONObject(json);
            long remote = obj.optLong("versionCode", 0);
            String apkUrl = obj.optString("apkUrl", "");
            String sha256 = obj.optString("sha256", "");
            long size = obj.optLong("size", 0);
            if (remote <= 0 || apkUrl.isEmpty()) return;
            long local = localVersionCode(context);
            if (remote <= local) return;
            File apk = download(context, apkUrl, size);
            if (apk == null) return;
            if (!sha256.isEmpty() && !sha256.equalsIgnoreCase(sha256(apk))) {
                // download corrompido ou trocado: nao instala
                if (!apk.delete()) return;
                return;
            }
            notifyReady(context, apk);
        } catch (Exception ignored) {
            // sem rede / release invalido: tenta de novo no proximo resume
        }
    }

    private static File download(Context context, String apkUrl, long expectedSize) {
        if (downloading) return null;
        downloading = true;
        ensureChannel(context);
        File out = new File(context.getCacheDir(), "update.apk");
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(apkUrl).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(60000);
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return null;
            long written = 0;
            try (InputStream in = conn.getInputStream();
                 FileOutputStream os = new FileOutputStream(out)) {
                byte[] buf = new byte[8192];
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
            if (out.exists() && !out.delete()) return null;
            return null;
        } finally {
            if (conn != null) conn.disconnect();
            downloading = false;
        }
    }

    private static void notifyReady(Context context, File apk) {
        Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", apk);
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(uri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        Intent settings = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !context.getPackageManager().canRequestPackageInstalls()) {
            settings = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
            settings.setData(Uri.parse("package:" + context.getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        }
        PendingIntent pi;
        Intent target = settings != null ? settings : install;
        pi = PendingIntent.getActivity(context, 0, target,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        ensureChannel(context);
        Notification n = new Notification.Builder(context, CHANNEL_ID)
                .setContentTitle("Atualizacao pronta")
                .setContentText("Toque para instalar a nova versao")
                .setSmallIcon(context.getApplicationInfo().icon)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build();
        nm.notify(NOTIFICATION_ID, n);
    }

    private static void showProgress(Context context, int percent) {
        ensureChannel(context);
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        Notification.Builder b = new Notification.Builder(context, CHANNEL_ID)
                .setContentTitle("Baixando atualizacao")
                .setSmallIcon(context.getApplicationInfo().icon)
                .setOngoing(true)
                .setOnlyAlertOnce(true);
        b.setProgress(100, percent, false);
        b.setContentText(percent + "%");
        nm.notify(NOTIFICATION_ID, b.build());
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
        // URL de release publico do proprio repositorio (como os scripts
        // android-build.sh/android-publish.sh ja referenciam); nao e segredo.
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
        byte[] digest = md.digest();
        StringBuilder sb = new StringBuilder();
        for (byte b : digest) sb.append(String.format("%02x", b));
        return sb.toString();
    }
}
