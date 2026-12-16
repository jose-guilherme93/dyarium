package com.dyarium.shell

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Cabecalho WAV do gravador: PCM 16 bits na taxa e canais escolhidos. */
class WavHeaderTest {

    @get:Rule
    val folder = TemporaryFolder()

    private fun leInt32(bytes: ByteArray, offset: Int): Int =
        ByteBuffer.wrap(bytes, offset, 4).order(ByteOrder.LITTLE_ENDIAN).int

    private fun leInt16(bytes: ByteArray, offset: Int): Int =
        ByteBuffer.wrap(bytes, offset, 2).order(ByteOrder.LITTLE_ENDIAN).short.toInt()

    @Test
    fun `cabecalho descreve pcm mono 16k 16 bits`() {
        val h = RecordingService.wavHeader(0, 0, 16000, 1)
        assertEquals(44, h.size)
        assertEquals("RIFF", String(h, 0, 4, Charsets.US_ASCII))
        assertEquals("WAVE", String(h, 8, 4, Charsets.US_ASCII))
        assertEquals("fmt ", String(h, 12, 4, Charsets.US_ASCII))
        assertEquals("data", String(h, 36, 4, Charsets.US_ASCII))
        assertEquals(1, leInt16(h, 20)) // PCM
        assertEquals(1, leInt16(h, 22)) // mono
        assertEquals(16000, leInt32(h, 24)) // sample rate
        assertEquals(16000 * 2, leInt32(h, 28)) // byte rate
        assertEquals(2, leInt16(h, 32)) // block align
        assertEquals(16, leInt16(h, 34)) // bits por amostra
    }

    @Test
    fun `cabecalho acompanha a qualidade escolhida`() {
        val h = RecordingService.wavHeader(0, 0, 48000, 2)
        assertEquals(2, leInt16(h, 22)) // estereo
        assertEquals(48000, leInt32(h, 24))
        assertEquals(48000 * 4, leInt32(h, 28)) // 2 canais x 16 bits
        assertEquals(4, leInt16(h, 32))
    }

    @Test
    fun `patch grava os tamanhos reais no arquivo`() {
        val file = folder.newFile("gravacao.wav")
        file.writeBytes(RecordingService.wavHeader(0, 0, 48000, 1))

        RecordingService.patchWavHeader(file, 3200)

        val bytes = file.readBytes()
        assertEquals(3200 + 36, leInt32(bytes, 4)) // RIFF: 36 + dados
        assertEquals(3200, leInt32(bytes, 40)) // data
        assertTrue(File(file.absolutePath).length() >= 44)
    }
}
