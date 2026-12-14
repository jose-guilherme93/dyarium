package com.dyarium.shell;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import java.io.File;
import java.io.FileOutputStream;
import java.io.RandomAccessFile;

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
public class RecordingService extends Service {

    public static final String ACTION_START = "com.dyarium.shell.recording.START";
    public static final String ACTION_STOP = "com.dyarium.shell.recording.STOP";
    public static final String EXTRA_FILE = "file";
    public static final int SAMPLE_RATE = 16000;

    private static final String CHANNEL_ID = "dyarium-recording";
    private static final int NOTIFICATION_ID = 4712;

    public static volatile boolean isRecording = false;
    public static volatile File activeFile = null;
    public static volatile long activeStartedAt = 0L;
    public static volatile boolean paused = false;
    public static volatile float lastLevel = 0f;
    private static volatile long pausedTotal = 0L;
    private static volatile long pauseStart = 0L;

    /** Tempo gravado descontando as pausas (ms). */
    public static long elapsedMs() {
        if (activeStartedAt == 0L) return 0L;
        long pausing = (paused && pauseStart > 0L) ? System.currentTimeMillis() - pauseStart : 0L;
        return System.currentTimeMillis() - activeStartedAt - pausedTotal - pausing;
    }

    public static void pauseRecording() {
        if (isRecording && !paused) {
            paused = true;
            pauseStart = System.currentTimeMillis();
        }
    }

    public static void resumeRecording() {
        if (paused) {
            pausedTotal += System.currentTimeMillis() - pauseStart;
            pauseStart = 0L;
            paused = false;
        }
    }

    private AudioRecord recorder;
    private Thread recordThread;
    private PowerManager.WakeLock wakeLock;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_STOP.equals(intent.getAction())) {
            stopRecording();
            stopSelf();
            return START_NOT_STICKY;
        }
        String filePath = intent.getStringExtra(EXTRA_FILE);
        if (filePath == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        startForegroundWithNotification();
        acquireWakeLock();
        startRecording(new File(filePath));
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (isRecording) stopRecording();
        releaseWakeLock();
        try {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }

    private void startRecording(File file) {
        File parent = file.getParentFile();
        if (parent != null) parent.mkdirs();

        int minBuffer = AudioRecord.getMinBufferSize(
                SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
        int bufferSize = minBuffer > 0 ? minBuffer * 2 : 8192;

        AudioRecord record = new AudioRecord(
                MediaRecorder.AudioSource.MIC,
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufferSize);
        if (record.getState() != AudioRecord.STATE_INITIALIZED) {
            record.release();
            activeFile = null;
            return;
        }

        recorder = record;
        activeFile = file;
        activeStartedAt = System.currentTimeMillis();
        paused = false;
        pausedTotal = 0L;
        pauseStart = 0L;
        lastLevel = 0f;
        isRecording = true;
        record.startRecording();
        recordThread = new Thread(() -> writePcmToWav(record, file));
        recordThread.start();
    }

    private void writePcmToWav(AudioRecord record, File file) {
        FileOutputStream out = null;
        try {
            out = new FileOutputStream(file);
            out.write(wavHeader(0, 0));
            byte[] data = new byte[8192];
            long totalData = 0L;
            while (isRecording) {
                int read = record.read(data, 0, data.length);
                if (read > 0) {
                    if (paused) {
                        // Pausado: drena o buffer mas nao grava o trecho.
                        continue;
                    }
                    out.write(data, 0, read);
                    totalData += read;
                    int peak = 0;
                    for (int i = 0; i + 1 < read; i += 2) {
                        int s = (data[i] & 0xff) | (data[i + 1] << 8);
                        if (s < 0) s = -s;
                        if (s > peak) peak = s;
                    }
                    lastLevel = peak / 32767f;
                }
            }
            out.flush();
            out.close();
            out = null;
            patchWavHeader(file, totalData);
        } catch (Exception ignored) {
            // Gravar falhou: o arquivo fica incompleto e o JS decide.
        } finally {
            if (out != null) { try { out.close(); } catch (Exception ignored) {} }
            try { record.stop(); } catch (Exception ignored) {}
            try { record.release(); } catch (Exception ignored) {}
            recorder = null;
        }
    }

    private void stopRecording() {
        if (!isRecording) return;
        isRecording = false;
        if (recordThread != null) {
            try {
                recordThread.join(2500);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
            }
        }
        recordThread = null;
    }

    private void acquireWakeLock() {
        if (wakeLock != null && wakeLock.isHeld()) return;
        PowerManager manager = (PowerManager) getSystemService(Context.POWER_SERVICE);
        wakeLock = manager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dyarium:recording");
        wakeLock.setReferenceCounted(false);
        wakeLock.acquire();
    }

    private void releaseWakeLock() {
        if (wakeLock != null) {
            if (wakeLock.isHeld()) wakeLock.release();
            wakeLock = null;
        }
    }

    private void startForegroundWithNotification() {
        ensureChannel(this);
        Notification notification = new Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("Gravando")
                .setContentText("dyarium esta gravando o audio")
                .setSmallIcon(R.drawable.ic_stat_dyarium)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .build();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            releaseWakeLock();
            stopSelf();
        }
    }

    private static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager =
                    (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                manager.createNotificationChannel(
                        new NotificationChannel(CHANNEL_ID, "Gravacao", NotificationManager.IMPORTANCE_LOW));
            }
        }
    }

    private static byte[] wavHeader(int dataSize, int riffSize) {
        byte[] h = new byte[44];
        int byteRate = SAMPLE_RATE * 2; // 1 canal * 16 bits
        h[0] = 'R'; h[1] = 'I'; h[2] = 'F'; h[3] = 'F';
        writeInt32(h, 4, riffSize);
        h[8] = 'W'; h[9] = 'A'; h[10] = 'V'; h[11] = 'E';
        h[12] = 'f'; h[13] = 'm'; h[14] = 't'; h[15] = ' ';
        writeInt32(h, 16, 16);
        writeInt16(h, 20, 1);
        writeInt16(h, 22, 1);
        writeInt32(h, 24, SAMPLE_RATE);
        writeInt32(h, 28, byteRate);
        writeInt16(h, 32, 2);
        writeInt16(h, 34, 16);
        h[36] = 'd'; h[37] = 'a'; h[38] = 't'; h[39] = 'a';
        writeInt32(h, 40, dataSize);
        return h;
    }

    private static void patchWavHeader(File file, long dataSize) {
        try (RandomAccessFile raf = new RandomAccessFile(file, "rw")) {
            raf.seek(4);
            raf.write(intBytes((int) (dataSize + 36)));
            raf.seek(40);
            raf.write(intBytes((int) dataSize));
        } catch (Exception ignored) {
        }
    }

    private static void writeInt16(byte[] dst, int offset, int value) {
        dst[offset] = (byte) (value & 0xff);
        dst[offset + 1] = (byte) ((value >> 8) & 0xff);
    }

    private static void writeInt32(byte[] dst, int offset, int value) {
        dst[offset] = (byte) (value & 0xff);
        dst[offset + 1] = (byte) ((value >> 8) & 0xff);
        dst[offset + 2] = (byte) ((value >> 16) & 0xff);
        dst[offset + 3] = (byte) ((value >> 24) & 0xff);
    }

    private static byte[] intBytes(int value) {
        return new byte[]{
                (byte) (value & 0xff),
                (byte) ((value >> 8) & 0xff),
                (byte) ((value >> 16) & 0xff),
                (byte) ((value >> 24) & 0xff),
        };
    }
}
