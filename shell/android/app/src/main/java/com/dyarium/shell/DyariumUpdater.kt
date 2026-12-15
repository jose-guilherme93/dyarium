package com.dyarium.shell

import android.app.Activity
import android.app.AlertDialog
import android.app.NotificationManager
import android.app.NotificationChannel
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.widget.Toast
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Auto-update nativo: busca o update.json do canal (GitHub release), compara o
 * versionCode e MOSTRA UM DIALOGO "nova versao" dentro do app (nao depende de
 * permissao de notificacao). "Atualizar" baixa o APK (barra de progresso),
 * confere sha256/tamanho e abre o instalador. O usuario instala uma vez por
 * link; tudo depois vem daqui.
 */
object DyariumUpdater {

    private const val TAG = "DyariumUpdater"
    private const val CHANNEL_ID = "dyarium-update"
    private const val PROGRESS_ID = 4713
    private const val PREFS = "updater"
    private const val PREF_LAST_CHECK = "lastCheck"
    private const val PREF_DISMISSED = "dismissedVersion"
    private const val CHECK_INTERVAL_MS = 15 * 60 * 1000L
    private const val MAX_BYTES = 256 * 1024 * 1024

    @Volatile
    private var busy = false

    fun onResumeCheck(activity: Activity?) {
        if (activity == null || activity.isFinishing || busy) return
        val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val last = prefs.getLong(PREF_LAST_CHECK, 0L)
        if (now - last < CHECK_INTERVAL_MS) return
        prefs.edit().putLong(PREF_LAST_CHECK, now).apply()
        Thread { check(activity) }.start()
    }

    private fun check(a: Activity) {
        try {
            val json = httpGet(updateUrl())
            val obj = JSONObject(json)
            val remote = obj.optLong("versionCode", 0)
            val apkUrl = obj.optString("apkUrl", "")
            val sha256 = obj.optString("sha256", "")
            val size = obj.optLong("size", 0)
            val local = localVersionCode(a)
            Log.i(TAG, "check: remote=$remote local=$local url=$apkUrl")
            if (remote <= 0 || apkUrl.isEmpty() || remote <= local) return

            val prefs = a.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            if (prefs.getLong(PREF_DISMISSED, 0L) == remote) return

            a.runOnUiThread { showUpdateDialog(a, remote, apkUrl, sha256, size) }
        } catch (e: Exception) {
            Log.e(TAG, "check falhou: $e", e)
        }
    }

    private fun showUpdateDialog(a: Activity, remote: Long, apkUrl: String, sha256: String, size: Long) {
        if (a.isFinishing) return
        AlertDialog.Builder(a, R.style.DyDialog)
            .setTitle("Nova versao disponivel")
            .setMessage("Toque em Atualizar para instalar agora.")
            .setCancelable(true)
            .setNegativeButton("Depois") { _, _ ->
                a.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().putLong(PREF_DISMISSED, remote).apply()
            }
            .setPositiveButton("Atualizar") { _, _ -> startDownload(a, apkUrl, sha256, size) }
            .show()
    }

    private fun startDownload(a: Activity, apkUrl: String, sha256: String, size: Long) {
        if (sha256.isEmpty()) {
            // Sem hash nao da para saber se o APK baixado e o publicado.
            Log.e(TAG, "update.json sem sha256; recusando instalar")
            return
        }
        busy = true
        ensureChannel(a)
        val ctx = a.applicationContext
        Thread {
            try {
                val apk = download(ctx, apkUrl, size)
                if (apk == null) {
                    fail(ctx, "download falhou")
                    return@Thread
                }
                if (!sha256.equals(sha256(apk), ignoreCase = true)) {
                    apk.delete()
                    fail(ctx, "sha256 nao confere")
                    return@Thread
                }
                Log.i(TAG, "APK pronto: ${apk.absolutePath} (${apk.length()} bytes)")
                a.runOnUiThread {
                    cancelNotification(ctx)
                    launchInstall(ctx, apk)
                    busy = false
                }
            } catch (e: Exception) {
                fail(ctx, "erro: $e")
            }
        }.start()
    }

    private fun fail(ctx: Context, msg: String) {
        Log.e(TAG, msg)
        busy = false
        cancelNotification(ctx)
        // O usuario tocou em "Atualizar": falhar calado deixa o app sem resposta.
        Handler(Looper.getMainLooper()).post {
            Toast.makeText(ctx, "Falha ao baixar a atualizacao", Toast.LENGTH_LONG).show()
        }
    }

    private fun launchInstall(ctx: Context, apk: File) {
        val uri: Uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".fileprovider", apk)
        val install = Intent(Intent.ACTION_VIEW)
        install.setDataAndType(uri, "application/vnd.android.package-archive")
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            ctx.startActivity(install)
        } catch (e: Exception) {
            Log.e(TAG, "nao consegui abrir o instalador: $e", e)
        }
    }

    private fun download(context: Context, apkUrl: String, expectedSize: Long): File? {
        val out = File(context.cacheDir, "update.apk")
        var conn: HttpURLConnection? = null
        try {
            conn = URL(apkUrl).openConnection() as HttpURLConnection
            conn.instanceFollowRedirects = true
            conn.connectTimeout = 20000
            conn.readTimeout = 60000
            val code = conn.responseCode
            Log.i(TAG, "download http $code")
            if (code < 200 || code >= 300) return null
            var written = 0L
            var lastPercent = -1
            conn.inputStream.use { input ->
                FileOutputStream(out).use { os ->
                    val buf = ByteArray(16384)
                    while (true) {
                        val n = input.read(buf)
                        if (n <= 0) break
                        os.write(buf, 0, n)
                        written += n
                        if (written > MAX_BYTES) return null
                        if (expectedSize > 0) {
                            // Reconstruir a notificacao a cada bloco (16KB) custa
                            // milhares de notify() por APK; so quando o numero muda.
                            val percent = (written * 100 / expectedSize).toInt()
                            if (percent != lastPercent) {
                                lastPercent = percent
                                showProgress(context, percent)
                            }
                        }
                    }
                }
            }
            if (expectedSize > 0 && written != expectedSize) return null
            return out
        } catch (e: Exception) {
            Log.e(TAG, "download erro: $e", e)
            if (out.exists()) out.delete()
            return null
        } finally {
            conn?.disconnect()
        }
    }

    private fun showProgress(context: Context, percent: Int) {
        ensureChannel(context)
        val nm = context.getSystemService(NotificationManager::class.java)
        val n = notificationBuilder(context, CHANNEL_ID)
            .setContentTitle("Baixando atualizacao")
            .setContentText("$percent%")
            .setSmallIcon(R.drawable.ic_stat_dyarium)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(100, percent, false)
            .build()
        nm.notify(PROGRESS_ID, n)
    }

    private fun cancelNotification(context: Context) {
        context.getSystemService(NotificationManager::class.java).cancel(PROGRESS_ID)
    }

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Atualizacao", NotificationManager.IMPORTANCE_DEFAULT),
            )
        }
    }

    private fun localVersionCode(context: Context): Long {
        return try {
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                info.versionCode.toLong()
            }
        } catch (e: Exception) {
            0L
        }
    }

    private fun updateUrl(): String {
        // Release publico do proprio repositorio (como os scripts do app); nao e segredo.
        return "https://github.com/jose-guilherme93/dyarium/releases/download/shell-latest/update.json"
    }

    private fun httpGet(url: String): String {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.instanceFollowRedirects = true
        conn.connectTimeout = 15000
        conn.readTimeout = 15000
        try {
            conn.inputStream.use { input ->
                val bos = ByteArrayOutputStream()
                val buf = ByteArray(4096)
                while (true) {
                    val n = input.read(buf)
                    if (n <= 0) break
                    bos.write(buf, 0, n)
                    if (bos.size() > 65536) break
                }
                return bos.toString("UTF-8")
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { input ->
            val buf = ByteArray(8192)
            while (true) {
                val n = input.read(buf)
                if (n <= 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { byte -> (byte.toInt() and 0xff).toString(16).padStart(2, '0') }
    }
}
