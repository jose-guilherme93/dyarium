package com.dyarium.shell

import android.Manifest
import android.content.Intent
import android.util.Log
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.io.File

/**
 * Plugin de gravacao nativa: grava com a tela apagada via RecordingService
 * (foreground service de microphone) e devolve o arquivo WAV para o web.
 */
@CapacitorPlugin(
    name = "DyariumRecorder",
    permissions = [
        // So o microfone: a notificacao do servico em primeiro plano e do
        // sistema, e negar notificacao nao pode impedir de gravar.
        Permission(alias = "record", strings = [Manifest.permission.RECORD_AUDIO]),
    ],
)
class DyariumRecorderPlugin : Plugin() {

    @PluginMethod
    fun start(call: PluginCall) {
        if (getPermissionState("record") != PermissionState.GRANTED) {
            requestPermissionForAlias("record", call, "onRecordPermission")
            return
        }
        doStart(call)
    }

    @PermissionCallback
    private fun onRecordPermission(call: PluginCall) {
        if (getPermissionState("record") == PermissionState.GRANTED) {
            doStart(call)
        } else {
            call.reject("Permissao de microfone negada.")
        }
    }

    private fun doStart(call: PluginCall) {
        val ctx = context
        if (RecordingService.isRecording) {
            val ret = JSObject()
            ret.put("value", true)
            call.resolve(ret)
            return
        }
        val file = File(ctx.filesDir, "recordings/" + System.currentTimeMillis() + ".wav")
        RecordingService.activeFile = file
        RecordingService.activeStartedAt = System.currentTimeMillis()
        val intent = Intent(ctx, RecordingService::class.java)
        intent.action = RecordingService.ACTION_START
        intent.putExtra(RecordingService.EXTRA_FILE, file.absolutePath)
        // Qualidade escolhida no web: taxa, canais e captura crua quando pedida.
        intent.putExtra(RecordingService.EXTRA_RATE, call.getInt("sampleRate", RecordingService.DEFAULT_RATE))
        intent.putExtra(RecordingService.EXTRA_CHANNELS, call.getInt("channels", 1))
        intent.putExtra(
            RecordingService.EXTRA_UNPROCESSED,
            call.getString("source") == "unprocessed",
        )
        try {
            ctx.startForegroundService(intent)
        } catch (e: Exception) {
            Log.e("DyariumRecorder", "nao consegui iniciar o servico de gravacao", e)
            call.reject("Nao foi possivel iniciar a gravacao.")
            return
        }
        val ret = JSObject()
        ret.put("value", true)
        call.resolve(ret)
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        val ctx = context
        val file = RecordingService.activeFile
        val intent = Intent(context, RecordingService::class.java)
        intent.action = RecordingService.ACTION_STOP
        try {
            ctx.startService(intent)
        } catch (e: Exception) {
            Log.e("DyariumRecorder", "nao consegui parar o servico de gravacao", e)
            call.reject("Nao foi possivel parar a gravacao.")
            return
        }
        // O servico fecha o WAV (corrige o cabecalho) na thread de gravacao.
        // Esperar aqui fora da thread do bridge: bloquear o bridge por 3s
        // atrasa toda outra chamada de plugin.
        Thread({
            val deadline = System.currentTimeMillis() + 3000
            while (RecordingService.isRecording && System.currentTimeMillis() < deadline) {
                try {
                    Thread.sleep(50)
                } catch (e: InterruptedException) {
                    Thread.currentThread().interrupt()
                    break
                }
            }
            val ret = JSObject()
            if (file != null && file.exists()) {
                // Caminho relativo a filesDir (Directory.Data no @capacitor/filesystem).
                val root = ctx.filesDir.absolutePath
                val abs = file.absolutePath
                val rel = if (abs.startsWith("$root/")) abs.substring(root.length + 1) else abs
                ret.put("path", rel)
                ret.put("size", file.length())
                ret.put("durationMs", RecordingService.elapsedMs())
                ret.put("sampleRate", RecordingService.activeSampleRate)
                ret.put("channels", RecordingService.activeChannels)
            } else {
                ret.put("path", "")
                ret.put("size", 0)
                ret.put("durationMs", 0)
            }
            call.resolve(ret)
        }, "recorder-stop").start()
    }

    @PluginMethod
    fun isRecording(call: PluginCall) {
        val ret = JSObject()
        ret.put("value", RecordingService.isRecording)
        call.resolve(ret)
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        RecordingService.pauseRecording()
        val ret = JSObject()
        ret.put("paused", true)
        call.resolve(ret)
    }

    @PluginMethod
    fun resume(call: PluginCall) {
        RecordingService.resumeRecording()
        val ret = JSObject()
        ret.put("paused", false)
        call.resolve(ret)
    }

    @PluginMethod
    fun getElapsed(call: PluginCall) {
        val ret = JSObject()
        ret.put("elapsedMs", RecordingService.elapsedMs())
        call.resolve(ret)
    }

    /** Empurra nivel do mic + tempo p/ JS a ~22fps (waveform no app sem round-trip por frame). */
    @Volatile
    private var metering = false
    private var meterThread: Thread? = null

    @PluginMethod
    fun startMeter(call: PluginCall) {
        if (metering) {
            call.resolve()
            return
        }
        metering = true
        meterThread = Thread({
            while (metering) {
                val ret = JSObject()
                ret.put("level", RecordingService.lastLevel)
                ret.put("elapsedMs", RecordingService.elapsedMs())
                notifyListeners("level", ret)
                try {
                    Thread.sleep(45)
                } catch (e: InterruptedException) {
                    break
                }
            }
        })
        meterThread?.start()
        call.resolve()
    }

    @PluginMethod
    fun stopMeter(call: PluginCall) {
        stopMetering()
        call.resolve()
    }

    /** Para a thread do medidor e espera ela sair (curto: ela dorme 45ms). */
    private fun stopMetering() {
        metering = false
        val thread = meterThread
        meterThread = null
        thread?.let {
            try {
                it.join(200)
            } catch (e: InterruptedException) {
                Thread.currentThread().interrupt()
            }
        }
    }

    override fun handleOnDestroy() {
        // Sem isso a thread do medidor sobrevive a ponte (e ao app em segundo plano).
        stopMetering()
        super.handleOnDestroy()
    }
}
