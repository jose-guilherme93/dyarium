package expo.modules.voskasr

import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File
import java.util.zip.ZipInputStream

/**
 * Ponte minima para o Vosk: modelo Kaldi carregado no aparelho e reconhecimento
 * em streaming (PCM 16 kHz mono). O texto parcial sai a cada bloco aceito; o
 * final sai quando o Vosk fecha uma frase (silencio) ou no finish().
 *
 * O modelo PT pequeno (~31 MB) e um rascunho ao vivo; o whisper continua sendo
 * a passada de qualidade que grava o texto definitivo da nota.
 */
class VoskAsrModule : Module() {
  private var model: Model? = null
  private var recognizer: Recognizer? = null
  private var finalized = ""

  /**
   * O JS entrega `file:///...`; `File()` do Java precisa do caminho puro. Sem
   * isto o modelo baixado nunca era extraido (a URI virava nome de arquivo).
   */
  private fun toPath(uri: String): String {
    return if (uri.startsWith("file://")) {
      Uri.parse(uri).path ?: uri.removePrefix("file://")
    } else {
      uri
    }
  }

  private fun parse(json: String, key: String): String {
    return try {
      JSONObject(json).optString(key, "").trim()
    } catch (_: Exception) {
      ""
    }
  }

  override fun definition() = ModuleDefinition {
    Name("VoskAsr")

    AsyncFunction("loadModel") { path: String ->
      val dir = File(toPath(path))
      require(dir.isDirectory) { "modelo do vosk nao encontrado" }
      recognizer?.close()
      recognizer = null
      model?.close()
      model = Model(dir.absolutePath)
      finalized = ""
      true
    }

    AsyncFunction("start") {
      val loaded = model ?: throw IllegalStateException("modelo do vosk nao carregado")
      recognizer?.close()
      recognizer = Recognizer(loaded, 16000.0f)
      finalized = ""
      true
    }

    AsyncFunction("accept") { bytes: ByteArray ->
      val rec = recognizer ?: throw IllegalStateException("vosk parado")
      val endpoint = rec.acceptWaveForm(bytes, bytes.size)
      if (endpoint) {
        val text = parse(rec.result, "text")
        if (text.isNotEmpty()) {
          finalized = listOf(finalized, text).filter { it.isNotEmpty() }.joinToString(" ")
        }
        mapOf("final" to text, "partial" to "", "endpoint" to true)
      } else {
        mapOf("final" to "", "partial" to parse(rec.partialResult, "partial"), "endpoint" to false)
      }
    }

    AsyncFunction("finish") {
      val rec = recognizer ?: return@AsyncFunction finalized
      val text = parse(rec.finalResult, "text")
      rec.close()
      recognizer = null
      finalized = listOf(finalized, text).filter { it.isNotEmpty() }.joinToString(" ")
      finalized
    }

    AsyncFunction("text") {
      finalized
    }

    Function("release") {
      recognizer?.close()
      recognizer = null
      model?.close()
      model = null
      finalized = ""
    }

    AsyncFunction("extractModel") { zipPath: String, targetPath: String ->
      val zip = File(toPath(zipPath))
      require(zip.isFile) { "arquivo do modelo nao existe" }
      val target = File(toPath(targetPath))
      target.mkdirs()
      val root = target.canonicalPath + File.separator
      ZipInputStream(zip.inputStream()).use { input ->
        var entry = input.nextEntry
        while (entry != null) {
          val out = File(target, entry.name)
          // zip-slip: nada pode sair da pasta alvo.
          require(out.canonicalPath.startsWith(root)) { "zip do modelo invalido" }
          if (entry.isDirectory) {
            out.mkdirs()
          } else {
            out.parentFile?.mkdirs()
            out.outputStream().use { output -> input.copyTo(output) }
          }
          input.closeEntry()
          entry = input.nextEntry
        }
      }
      // O zip do Vosk traz a pasta do modelo na raiz.
      target.listFiles()?.firstOrNull { it.isDirectory }?.absolutePath ?: target.absolutePath
    }
  }
}
