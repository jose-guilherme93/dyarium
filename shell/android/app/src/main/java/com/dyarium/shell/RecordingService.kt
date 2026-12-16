package com.dyarium.shell

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile

/**
 * Servico em primeiro plano (tipo microphone) que grava PCM 16 kHz mono e fecha
 * como WAV. A tela pode apagar que a captura continua: o servico segura o mic e
 * um wakelock parcial mantem a CPU acordada.
 *
 * Regra do Android 14+: o servico tem que SER INICIADO com o app em primeiro
 * plano, logo depois de RECORD_AUDIO ser concedido. Iniciar do fundo da
 * SecurityException (while-in-use). O plugin DyariumRecorderPlugin garante a
 * ordem.
 */
class RecordingService : Service() {

    private var recorder: AudioRecord? = null
    private var recordThread: Thread? = null
    private var wakeLock: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (ACTION_STOP == intent.action) {
            stopRecording()
            stopSelf()
            return START_NOT_STICKY
        }
        val filePath = intent.getStringExtra(EXTRA_FILE)
        if (filePath == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        // Sem o servico em primeiro plano o Android derruba a gravacao (e o mic
        // while-in-use). Se o startForeground falhar, nada comeca.
        if (!startForegroundWithNotification()) {
            releaseWakeLock()
            stopSelf()
            return START_NOT_STICKY
        }
        acquireWakeLock()
        startRecording(
            File(filePath),
            intent.getIntExtra(EXTRA_RATE, DEFAULT_RATE),
            intent.getIntExtra(EXTRA_CHANNELS, 1),
            intent.getBooleanExtra(EXTRA_UNPROCESSED, false),
        )
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        if (isRecording) stopRecording()
        releaseWakeLock()
        try {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } catch (e: Exception) {
            Log.e(TAG, "falha ao remover a notificacao de gravacao", e)
        }
        super.onDestroy()
    }

    private fun startRecording(file: File, sampleRate: Int, channels: Int, unprocessed: Boolean) {
        file.parentFile?.mkdirs()

        val channelMask =
            if (channels >= 2) AudioFormat.CHANNEL_IN_STEREO else AudioFormat.CHANNEL_IN_MONO
        val minBuffer = AudioRecord.getMinBufferSize(
            sampleRate,
            channelMask,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        val bufferSize = if (minBuffer > 0) minBuffer * 2 else 8192

        // A fonte sem processamento e o que o aparelho entrega de mais cru
        // (sem AGC, cancelamento de eco ou reducao de ruido). Nem todo aparelho
        // suporta: se o AudioRecord nao inicializar, volta ao microfone comum.
        val querCru = unprocessed && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
        var source = if (querCru) MediaRecorder.AudioSource.UNPROCESSED else MediaRecorder.AudioSource.MIC
        var record = AudioRecord(
            source,
            sampleRate,
            channelMask,
            AudioFormat.ENCODING_PCM_16BIT,
            bufferSize,
        )
        if (record.state != AudioRecord.STATE_INITIALIZED && querCru) {
            record.release()
            source = MediaRecorder.AudioSource.MIC
            record = AudioRecord(
                source,
                sampleRate,
                channelMask,
                AudioFormat.ENCODING_PCM_16BIT,
                bufferSize,
            )
        }
        if (record.state != AudioRecord.STATE_INITIALIZED) {
            Log.e(TAG, "AudioRecord nao inicializou (mic indisponivel?)")
            record.release()
            activeFile = null
            return
        }

        recorder = record
        activeFile = file
        activeSampleRate = sampleRate
        activeChannels = if (channels >= 2) 2 else 1
        activeStartedAt = System.currentTimeMillis()
        paused = false
        pausedTotal = 0L
        pauseStart = 0L
        lastLevel = 0f
        isRecording = true
        record.startRecording()
        recordThread = Thread { writePcmToWav(record, file, sampleRate, activeChannels) }
        recordThread?.start()
    }

    private fun writePcmToWav(record: AudioRecord, file: File, sampleRate: Int, channels: Int) {
        var out: FileOutputStream? = null
        try {
            out = FileOutputStream(file)
            out.write(wavHeader(0, 0, sampleRate, channels))
            val data = ByteArray(8192)
            var totalData = 0L
            while (isRecording) {
                val read = record.read(data, 0, data.size)
                if (read < 0) {
                    Log.e(TAG, "AudioRecord.read falhou: $read")
                    break
                }
                if (read > 0) {
                    if (paused) {
                        // Pausado: drena o buffer mas nao grava o trecho.
                        continue
                    }
                    out.write(data, 0, read)
                    totalData += read
                    var peak = 0
                    var i = 0
                    while (i + 1 < read) {
                        var s = (data[i].toInt() and 0xff) or (data[i + 1].toInt() shl 8)
                        if (s < 0) s = -s
                        if (s > peak) peak = s
                        i += 2
                    }
                    lastLevel = peak / 32767f
                }
            }
            out.flush()
            out.close()
            out = null
            patchWavHeader(file, totalData)
        } catch (e: Exception) {
            // Gravar falhou: o arquivo fica incompleto e o JS decide.
            Log.e(TAG, "falha ao gravar o WAV", e)
        } finally {
            try {
                out?.close()
            } catch (e: Exception) {
                Log.e(TAG, "falha ao fechar o WAV", e)
            }
            try {
                record.stop()
            } catch (e: Exception) {
                Log.e(TAG, "falha ao parar o AudioRecord", e)
            }
            try {
                record.release()
            } catch (e: Exception) {
                Log.e(TAG, "falha ao liberar o AudioRecord", e)
            }
            recorder = null
        }
    }

    private fun stopRecording() {
        if (!isRecording) return
        isRecording = false
        try {
            recordThread?.join(2500)
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
        }
        recordThread = null
    }

    private fun acquireWakeLock() {
        val atual = wakeLock
        if (atual != null && atual.isHeld) return
        val manager = getSystemService(PowerManager::class.java)
        val lock = manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dyarium:recording")
        lock.setReferenceCounted(false)
        lock.acquire()
        wakeLock = lock
    }

    private fun releaseWakeLock() {
        wakeLock?.let {
            if (it.isHeld) it.release()
        }
        wakeLock = null
    }

    private fun startForegroundWithNotification(): Boolean {
        ensureChannel(this)
        // Tocar na notificacao abre o app; "Parar" encerra a gravacao mesmo com
        // o app fora dos recentes (o servico continua rodando).
        val openApp = Intent(this, MainActivity::class.java)
            .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            openApp,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stop = Intent(this, RecordingService::class.java).setAction(ACTION_STOP)
        val stopIntent = PendingIntent.getService(
            this,
            1,
            stop,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = notificationBuilder(this, CHANNEL_ID)
        val notification = builder
            .setContentTitle("Gravando")
            .setContentText("dyarium esta gravando o audio")
            .setContentIntent(openIntent)
            .addAction(
                Notification.Action.Builder(
                    Icon.createWithResource(this, R.drawable.ic_stat_dyarium),
                    "Parar",
                    stopIntent,
                ).build(),
            )
            .setSmallIcon(R.drawable.ic_stat_dyarium)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .build()
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            true
        } catch (e: Exception) {
            Log.e(TAG, "startForeground falhou", e)
            false
        }
    }

    companion object {
        private const val TAG = "RecordingService"

        const val ACTION_START = "com.dyarium.shell.recording.START"
        const val ACTION_STOP = "com.dyarium.shell.recording.STOP"
        const val EXTRA_FILE = "file"
        const val EXTRA_RATE = "rate"
        const val EXTRA_CHANNELS = "channels"
        const val EXTRA_UNPROCESSED = "unprocessed"

        /** Taxa padrao quando o web nao manda nada (gravacao antiga). */
        const val DEFAULT_RATE = 48000

        /** Taxa e canais da gravacao em curso, para o plugin devolver. */
        @Volatile
        var activeSampleRate = DEFAULT_RATE

        @Volatile
        var activeChannels = 1

        private const val CHANNEL_ID = "dyarium-recording"
        private const val NOTIFICATION_ID = 4712

        @Volatile
        var isRecording = false

        @Volatile
        var activeFile: File? = null

        @Volatile
        var activeStartedAt = 0L

        @Volatile
        var paused = false

        @Volatile
        var lastLevel = 0f

        @Volatile
        private var pausedTotal = 0L

        @Volatile
        private var pauseStart = 0L

        /** Tempo gravado descontando as pausas (ms). */
        fun elapsedMs(): Long {
            if (activeStartedAt == 0L) return 0L
            val pausing = if (paused && pauseStart > 0L) System.currentTimeMillis() - pauseStart else 0L
            return System.currentTimeMillis() - activeStartedAt - pausedTotal - pausing
        }

        fun pauseRecording() {
            if (isRecording && !paused) {
                paused = true
                pauseStart = System.currentTimeMillis()
            }
        }

        fun resumeRecording() {
            if (paused) {
                pausedTotal += System.currentTimeMillis() - pauseStart
                pauseStart = 0L
                paused = false
            }
        }

        private fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(NotificationManager::class.java)
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                manager.createNotificationChannel(
                    NotificationChannel(CHANNEL_ID, "Gravacao", NotificationManager.IMPORTANCE_LOW),
                )
            }
        }

        internal fun wavHeader(dataSize: Int, riffSize: Int, sampleRate: Int = DEFAULT_RATE, channels: Int = 1): ByteArray {
            val h = ByteArray(44)
            val blockAlign = channels * 2 // 16 bits por amostra
            val byteRate = sampleRate * blockAlign
            h[0] = 'R'.code.toByte()
            h[1] = 'I'.code.toByte()
            h[2] = 'F'.code.toByte()
            h[3] = 'F'.code.toByte()
            writeInt32(h, 4, riffSize)
            h[8] = 'W'.code.toByte()
            h[9] = 'A'.code.toByte()
            h[10] = 'V'.code.toByte()
            h[11] = 'E'.code.toByte()
            h[12] = 'f'.code.toByte()
            h[13] = 'm'.code.toByte()
            h[14] = 't'.code.toByte()
            h[15] = ' '.code.toByte()
            writeInt32(h, 16, 16)
            writeInt16(h, 20, 1)
            writeInt16(h, 22, channels)
            writeInt32(h, 24, sampleRate)
            writeInt32(h, 28, byteRate)
            writeInt16(h, 32, blockAlign)
            writeInt16(h, 34, 16)
            h[36] = 'd'.code.toByte()
            h[37] = 'a'.code.toByte()
            h[38] = 't'.code.toByte()
            h[39] = 'a'.code.toByte()
            writeInt32(h, 40, dataSize)
            return h
        }

        internal fun patchWavHeader(file: File, dataSize: Long) {
            try {
                RandomAccessFile(file, "rw").use { raf ->
                    raf.seek(4)
                    raf.write(intBytes((dataSize + 36).toInt()))
                    raf.seek(40)
                    raf.write(intBytes(dataSize.toInt()))
                }
            } catch (e: Exception) {
                Log.e(TAG, "falha ao corrigir o cabecalho do WAV", e)
            }
        }

        private fun writeInt16(dst: ByteArray, offset: Int, value: Int) {
            dst[offset] = (value and 0xff).toByte()
            dst[offset + 1] = ((value shr 8) and 0xff).toByte()
        }

        private fun writeInt32(dst: ByteArray, offset: Int, value: Int) {
            dst[offset] = (value and 0xff).toByte()
            dst[offset + 1] = ((value shr 8) and 0xff).toByte()
            dst[offset + 2] = ((value shr 16) and 0xff).toByte()
            dst[offset + 3] = ((value shr 24) and 0xff).toByte()
        }

        private fun intBytes(value: Int): ByteArray = byteArrayOf(
            (value and 0xff).toByte(),
            ((value shr 8) and 0xff).toByte(),
            ((value shr 16) and 0xff).toByte(),
            ((value shr 24) and 0xff).toByte(),
        )
    }
}
