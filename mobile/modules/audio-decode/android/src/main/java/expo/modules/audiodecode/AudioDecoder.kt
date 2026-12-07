package expo.modules.audiodecode

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Decodifica o audio da nota para WAV PCM 16-bit mono a 16 kHz, o formato do
 * whisper.cpp.
 *
 * O app grava AAC em ADTS cru. Audio importado chega em container (m4a/mp4,
 * mp3, ogg, flac): o MediaExtractor acha a faixa e o MediaCodec decodifica o
 * codec real. Antes so o parser de frames ADTS existia; para um importado ele
 * encontrava zero frames e a transcricao falhava sempre. O parser ADTS continua
 * como fallback para a gravacao do proprio app.
 */
object AudioDecoder {
  private const val OUT_RATE = 16000
  private const val TIMEOUT_US = 10_000L
  private const val READ_BUFFER = 256 * 1024
  private const val WAV_HEADER = 44
  private val RATES = intArrayOf(
    96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050,
    16000, 12000, 11025, 8000, 7350, 0, 0, 0,
  )

  fun decodeToWav(sourceUri: String, targetUri: String) {
    val source = File(toPath(sourceUri))
    require(source.exists()) { "audio de origem nao existe" }
    val target = File(toPath(targetUri))
    target.parentFile?.mkdirs()
    if (!decodeContainer(source, target)) {
      // O container pode ser ADTS cru ou um arquivo que o extrator nao le.
      target.delete()
      decodeAdts(source, target)
    }
  }

  /**
   * Decodifica um audio em container usando o extrator e o codec do Android.
   * Devolve false quando nao ha faixa de audio ou o codec nao aceita o formato,
   * para o fallback ADTS cuidar da gravacao crua do app.
   */
  private fun decodeContainer(source: File, target: File): Boolean {
    val extractor = MediaExtractor()
    try {
      extractor.setDataSource(source.absolutePath)
      var trackIndex = -1
      var trackFormat: MediaFormat? = null
      for (index in 0 until extractor.trackCount) {
        val candidate = extractor.getTrackFormat(index)
        val mime = candidate.getString(MediaFormat.KEY_MIME) ?: continue
        if (mime.startsWith("audio/")) {
          trackIndex = index
          trackFormat = candidate
          break
        }
      }
      if (trackIndex < 0 || trackFormat == null) return false
      extractor.selectTrack(trackIndex)

      val mime = trackFormat.getString(MediaFormat.KEY_MIME) ?: return false
      val codec = try {
        MediaCodec.createDecoderByType(mime)
      } catch (_: Exception) {
        return false
      }
      codec.configure(trackFormat, null, null, 0)
      codec.start()

      val sampleRate = trackFormat.intOr(MediaFormat.KEY_SAMPLE_RATE, 44100)
      val channels = trackFormat.intOr(MediaFormat.KEY_CHANNEL_COUNT, 1).coerceAtLeast(1)
      val output = BufferedOutputStream(FileOutputStream(target))
      output.write(ByteArray(WAV_HEADER))
      val resampler = Resampler(sampleRate, OUT_RATE) { sample -> writeSample(output, sample) }
      val info = MediaCodec.BufferInfo()
      val inputBuffer = ByteBuffer.allocate(READ_BUFFER)
      var inputDone = false
      var outputDone = false
      var wrote = false

      while (!outputDone) {
        if (!inputDone) {
          val size = extractor.readSampleData(inputBuffer, 0)
          if (size < 0) {
            val inputIndex = codec.dequeueInputBuffer(TIMEOUT_US)
            if (inputIndex >= 0) {
              codec.queueInputBuffer(
                inputIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM,
              )
              inputDone = true
            }
          } else {
            val inputIndex = codec.dequeueInputBuffer(TIMEOUT_US)
            if (inputIndex >= 0) {
              val input = codec.getInputBuffer(inputIndex)
              if (input != null) {
                input.clear()
                inputBuffer.position(0)
                inputBuffer.limit(size)
                input.put(inputBuffer)
                codec.queueInputBuffer(
                  inputIndex,
                  0,
                  size,
                  extractor.sampleTime.coerceAtLeast(0L),
                  0,
                )
                extractor.advance()
              }
            }
          }
        }

        val outputIndex = codec.dequeueOutputBuffer(info, TIMEOUT_US)
        if (outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) continue
        if (outputIndex < 0) continue
        val buffer = codec.getOutputBuffer(outputIndex)
        if (buffer != null && info.size > 0) {
          buffer.position(info.offset)
          buffer.limit(info.offset + info.size)
          val shorts = buffer.order(ByteOrder.nativeOrder()).asShortBuffer()
          var sum = 0
          var count = 0
          while (shorts.hasRemaining()) {
            sum += shorts.get().toInt()
            count += 1
            if (count == channels) {
              resampler.push(sum.toFloat() / (channels * 32768f))
              sum = 0
              count = 0
            }
          }
          wrote = true
        }
        codec.releaseOutputBuffer(outputIndex, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) outputDone = true
      }

      resampler.flush()
      output.flush()
      output.close()
      codec.stop()
      codec.release()
      if (!wrote) return false
      writeWavHeader(target)
      return true
    } catch (_: Exception) {
      return false
    } finally {
      try {
        extractor.release()
      } catch (_: Exception) {
        // extrator ja liberado
      }
    }
  }

  /**
   * Fallback para a gravacao do app: AAC em ADTS cru, sem container. O
   * MediaExtractor nao abre ADTS, entao o cabecalho de cada frame e lido aqui e
   * o payload AAC vai direto para o MediaCodec.
   */
  private fun decodeAdts(source: File, target: File) {
    val bytes = source.readBytes()
    val frames = ArrayList<ByteArray>()
    var sampleRateIndex = 3
    var channels = 1
    var profile = 1
    var offset = 0

    while (offset + 7 <= bytes.size) {
      if ((bytes[offset].toInt() and 0xFF) != 0xFF || (bytes[offset + 1].toInt() and 0xF0) != 0xF0) {
        offset += 1
        continue
      }
      val protectionAbsent = bytes[offset + 1].toInt() and 0x01
      val headerSize = if (protectionAbsent == 1) 7 else 9
      profile = ((bytes[offset + 2].toInt() and 0xC0) ushr 6) + 1
      sampleRateIndex = (bytes[offset + 2].toInt() and 0x3C) ushr 2
      channels = ((bytes[offset + 2].toInt() and 0x01) shl 2) or
        ((bytes[offset + 3].toInt() and 0xC0) ushr 6)
      val frameLength = ((bytes[offset + 3].toInt() and 0x03) shl 11) or
        ((bytes[offset + 4].toInt() and 0xFF) shl 3) or
        ((bytes[offset + 5].toInt() and 0xE0) ushr 5)
      if (frameLength < headerSize || offset + frameLength > bytes.size) break
      frames.add(bytes.copyOfRange(offset + headerSize, offset + frameLength))
      offset += frameLength
    }
    require(frames.isNotEmpty()) { "nenhum frame AAC encontrado" }

    val sampleRate = RATES.getOrElse(sampleRateIndex) { 0 }.let { if (it > 0) it else 48000 }
    val channelCount = if (channels > 0) channels else 1

    val audioSpecificConfig = byteArrayOf(
      ((profile shl 3) or (sampleRateIndex ushr 1)).toByte(),
      (((sampleRateIndex and 1) shl 7) or (channelCount shl 3)).toByte(),
    )

    val format = MediaFormat.createAudioFormat(
      MediaFormat.MIMETYPE_AUDIO_AAC,
      sampleRate,
      channelCount,
    )
    format.setByteBuffer("csd-0", ByteBuffer.wrap(audioSpecificConfig))

    val codec = MediaCodec.createDecoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
    codec.configure(format, null, null, 0)
    codec.start()

    val output = BufferedOutputStream(FileOutputStream(target))
    output.write(ByteArray(WAV_HEADER))

    val resampler = Resampler(sampleRate, OUT_RATE) { sample -> writeSample(output, sample) }
    val info = MediaCodec.BufferInfo()

    fun drain(endOfStream: Boolean) {
      while (true) {
        val index = codec.dequeueOutputBuffer(info, if (endOfStream) TIMEOUT_US else 0L)
        if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
          if (endOfStream) return
          break
        }
        if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED || index < 0) continue
        val buffer = codec.getOutputBuffer(index)
        if (buffer != null && info.size > 0) {
          buffer.position(info.offset)
          buffer.limit(info.offset + info.size)
          val shorts = buffer.order(ByteOrder.nativeOrder()).asShortBuffer()
          var sum = 0
          var count = 0
          while (shorts.hasRemaining()) {
            sum += shorts.get().toInt()
            count += 1
            if (count == channelCount) {
              resampler.push(sum.toFloat() / (channelCount * 32768f))
              sum = 0
              count = 0
            }
          }
        }
        codec.releaseOutputBuffer(index, false)
        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) return
      }
    }

    for (frame in frames) {
      var inputIndex = -1
      var attempts = 0
      while (inputIndex < 0 && attempts < 200) {
        inputIndex = codec.dequeueInputBuffer(TIMEOUT_US)
        attempts += 1
      }
      if (inputIndex < 0) break
      val input = codec.getInputBuffer(inputIndex)
      if (input != null) {
        input.clear()
        input.put(frame)
        codec.queueInputBuffer(inputIndex, 0, frame.size, 0, 0)
      }
      drain(false)
    }

    val endIndex = codec.dequeueInputBuffer(TIMEOUT_US)
    if (endIndex >= 0) {
      codec.queueInputBuffer(endIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
    }
    drain(true)

    codec.stop()
    codec.release()
    resampler.flush()
    output.flush()
    output.close()
    writeWavHeader(target)
  }

  private fun writeWavHeader(target: File) {
    val pcmBytes = (target.length() - WAV_HEADER).toInt()
    val file = RandomAccessFile(target, "rw")
    file.seek(0)
    file.write(wavHeader(pcmBytes))
    file.close()
  }

  private fun writeSample(output: BufferedOutputStream, sample: Short) {
    output.write(sample.toInt() and 0xFF)
    output.write((sample.toInt() ushr 8) and 0xFF)
  }

  private fun wavHeader(dataBytes: Int): ByteArray {
    val header = ByteBuffer.allocate(WAV_HEADER).order(ByteOrder.LITTLE_ENDIAN)
    header.put("RIFF".toByteArray())
    header.putInt(36 + dataBytes)
    header.put("WAVE".toByteArray())
    header.put("fmt ".toByteArray())
    header.putInt(16)
    header.putShort(1) // PCM
    header.putShort(1) // mono
    header.putInt(OUT_RATE)
    header.putInt(OUT_RATE * 2) // byte rate = rate * canais * bytes por amostra
    header.putShort(2) // block align
    header.putShort(16) // bits por amostra
    header.put("data".toByteArray())
    header.putInt(dataBytes)
    return header.array()
  }

  private fun toPath(uri: String): String {
    return if (uri.startsWith("file://")) {
      Uri.parse(uri).path ?: uri.removePrefix("file://")
    } else {
      uri
    }
  }

  private fun MediaFormat.intOr(key: String, fallback: Int): Int =
    if (containsKey(key)) getInteger(key) else fallback

  /** Reamostragem em streaming para 16 kHz (media de caixa ao reduzir). */
  private class Resampler(srcRate: Int, dstRate: Int, private val sink: (Short) -> Unit) {
    private val src = srcRate.toDouble()
    private val dst = dstRate.toDouble()
    private val passthrough = srcRate <= dstRate
    private var sum = 0.0
    private var count = 0
    private var acc = 0.0

    fun push(sample: Float) {
      if (passthrough) {
        emit(sample)
        return
      }
      sum += sample
      count += 1
      acc += dst
      while (acc >= src) {
        acc -= src
        emit((sum / count).toFloat())
        sum = 0.0
        count = 0
      }
    }

    fun flush() {
      if (!passthrough && count > 0) {
        emit((sum / count).toFloat())
        sum = 0.0
        count = 0
      }
    }

    private fun emit(value: Float) {
      val clamped = if (value < -1f) -1f else if (value > 1f) 1f else value
      sink((clamped * 32767f).toInt().toShort())
    }
  }
}
