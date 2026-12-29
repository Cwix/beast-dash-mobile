package com.margelo.nitro.app.bdmedia

import android.content.Context
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaRecorder
import android.media.ToneGenerator
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.WindowManager
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.util.UUID

private const val READY_MS = 150
private const val READY_VOLUME = 80

internal class DictationRecorder {
  private var recorder: MediaRecorder? = null
  private var file: File? = null
  private var focus: AudioFocusRequest? = null

  private val context get() = AndroidHost.context.applicationContext
  private val audio get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  @Synchronized
  fun start(onInterrupted: () -> Unit) {
    stop()?.let { MediaFiles.discard(it.uri) }
    val directory = File(context.noBackupFilesDir, "bd-recordings").apply { mkdirs() }
    val target = File(directory, "${UUID.randomUUID()}.m4a")
    val next = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(context) else @Suppress("DEPRECATION") MediaRecorder()
    try {
      next.setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
      next.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
      next.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
      next.setAudioChannels(1)
      next.setAudioSamplingRate(16_000)
      next.setAudioEncodingBitRate(32_000)
      next.setOutputFile(target.path)
      next.prepare()
      next.start()
    } catch (error: Exception) {
      next.release()
      target.delete()
      throw error
    }
    recorder = next
    file = target
    val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
      .setOnAudioFocusChangeListener { change ->
        if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) onInterrupted()
      }
      .build()
    audio.requestAudioFocus(request)
    focus = request
    keepAwake(true)
    playReady()
  }

  @Synchronized
  fun stop(): PickedFile? {
    val stopped = recorder ?: return null
    val target = file ?: return null
    recorder = null
    file = null
    focus?.let { audio.abandonAudioFocusRequest(it) }
    focus = null
    val complete = runCatching { stopped.stop() }.isSuccess
    stopped.release()
    keepAwake(false)
    if (!complete) {
      target.delete()
      return null
    }
    return PickedFile(
      uri = Uri.fromFile(target).toString(), name = target.name, size = target.length().toDouble(), mime = "audio/mp4",
    )
  }

  @Synchronized
  fun level(): Double = (recorder?.maxAmplitude ?: 0) / 32767.0

  private fun playReady() {
    runCatching {
      val tone = ToneGenerator(AudioManager.STREAM_MUSIC, READY_VOLUME)
      tone.startTone(ToneGenerator.TONE_PROP_BEEP, READY_MS)
      Handler(Looper.getMainLooper()).postDelayed({ tone.release() }, READY_MS * 2L)
    }
  }

  private fun keepAwake(enabled: Boolean) {
    val activity = runCatching { AndroidHost.activity }.getOrNull() ?: return
    activity.runOnUiThread {
      if (enabled) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }
}
