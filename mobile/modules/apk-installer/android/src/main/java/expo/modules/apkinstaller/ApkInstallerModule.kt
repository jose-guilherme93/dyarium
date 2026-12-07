package expo.modules.apkinstaller

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest

/**
 * Abre o instalador do Android para um APK baixado pelo app.
 *
 * A decisao de instalar nao fica so no JavaScript: o modulo confere o pacote e
 * a assinatura do APK contra o app em execucao e so aceita arquivo dentro do
 * cache de download. Sem isso, um manifesto comprometido poderia apontar para
 * qualquer APK.
 */
class ApkInstallerModule : Module() {
  private fun context(): Context =
    appContext.reactContext ?: throw IllegalStateException("Contexto Android indisponivel")

  private fun packageFlags(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      PackageManager.GET_SIGNING_CERTIFICATES
    } else {
      @Suppress("DEPRECATION")
      PackageManager.GET_SIGNATURES
    }

  private fun versionCode(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.longVersionCode
    } else {
      @Suppress("DEPRECATION")
      info.versionCode.toLong()
    }

  private fun digest(bytes: ByteArray): String {
    val hash = MessageDigest.getInstance("SHA-256").digest(bytes)
    return hash.joinToString("") { byte -> (byte.toInt() and 0xff).toString(16).padStart(2, '0') }
  }

  private fun signerDigests(info: PackageInfo): Set<String> {
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val signing = info.signingInfo ?: return emptySet()
      if (signing.hasMultipleSigners()) signing.apkContentsSigners else signing.signingCertificateHistory
    } else {
      @Suppress("DEPRECATION")
      info.signatures ?: return emptySet()
    }
    return signatures.mapTo(mutableSetOf()) { signature -> digest(signature.toByteArray()) }
  }

  private fun apkFile(path: String): File {
    val ctx = context()
    val raw = if (path.startsWith("file://")) Uri.parse(path).path else path
    val file = File(raw ?: throw IllegalArgumentException("caminho vazio")).canonicalFile
    val cache = ctx.cacheDir.canonicalFile
    if (!file.path.startsWith(cache.path + File.separator)) {
      throw IllegalArgumentException("APK fora do diretorio de download")
    }
    if (!file.exists()) throw IllegalArgumentException("APK nao encontrado")
    return file
  }

  private fun inspect(path: String): Map<String, Any>? {
    val ctx = context()
    val file = apkFile(path)
    val pm = ctx.packageManager
    val archive = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageArchiveInfo(file.path, PackageManager.PackageInfoFlags.of(packageFlags().toLong()))
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageArchiveInfo(file.path, packageFlags())
    } ?: return null
    val current = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageInfo(ctx.packageName, PackageManager.PackageInfoFlags.of(packageFlags().toLong()))
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageInfo(ctx.packageName, packageFlags())
    }
    val archiveSigners = signerDigests(archive)
    val currentSigners = signerDigests(current)
    return mapOf(
      "packageName" to (archive.packageName ?: ""),
      "versionCode" to versionCode(archive),
      "versionName" to (archive.versionName ?: ""),
      "currentVersionCode" to versionCode(current),
      "samePackage" to (archive.packageName == ctx.packageName),
      "sameSigner" to (archiveSigners.isNotEmpty() && archiveSigners.any { it in currentSigners }),
    )
  }

  private fun canInstall(): Boolean =
    Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
      context().packageManager.canRequestPackageInstalls()

  private fun openSettings() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val ctx = context()
    val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
      data = Uri.parse("package:${ctx.packageName}")
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    Handler(Looper.getMainLooper()).post { ctx.startActivity(intent) }
  }

  private fun launchInstaller(file: File) {
    val ctx = context()
    val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.apk-installer", file)
    val intent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(uri, "application/vnd.android.package-archive")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    Handler(Looper.getMainLooper()).post { ctx.startActivity(intent) }
  }

  override fun definition() = ModuleDefinition {
    Name("ApkInstaller")

    AsyncFunction("inspect") { path: String -> inspect(path) }

    AsyncFunction("install") { path: String ->
      val info = inspect(path) ?: return@AsyncFunction false
      if (info["samePackage"] != true || info["sameSigner"] != true) {
        throw IllegalStateException("APK de outro pacote ou assinatura")
      }
      if (!canInstall()) {
        openSettings()
        return@AsyncFunction false
      }
      launchInstaller(apkFile(path))
      true
    }

    AsyncFunction("canInstall") { canInstall() }

    AsyncFunction("currentVersionCode") {
      val ctx = context()
      val pm = ctx.packageManager
      val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(ctx.packageName, PackageManager.PackageInfoFlags.of(packageFlags().toLong()))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(ctx.packageName, packageFlags())
      }
      versionCode(info)
    }

    AsyncFunction("openInstallSettings") { openSettings() }
  }
}
