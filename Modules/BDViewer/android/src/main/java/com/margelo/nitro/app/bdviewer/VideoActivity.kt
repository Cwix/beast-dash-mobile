package com.margelo.nitro.app.bdviewer

import android.app.Activity
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.util.Pair
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView

internal class VideoSource(val url: String, val headers: Map<String, String>, val name: String)

@OptIn(UnstableApi::class)
class VideoActivity : Activity() {
  private var player: ExoPlayer? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val video = source
    if (video == null) {
      finish()
      return
    }
    current = this
    coverCutout()
    WindowCompat.setDecorFitsSystemWindows(window, false)
    val requests = DefaultHttpDataSource.Factory().setDefaultRequestProperties(video.headers)
    val sound = AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build()
    val exo = ExoPlayer.Builder(this)
      .setMediaSourceFactory(DefaultMediaSourceFactory(requests))
      .setAudioAttributes(sound, true)
      .setHandleAudioBecomingNoisy(true)
      .build()
    val top = ViewerBar(this, video.name) { finish() }
    val screen = PlayerView(this).apply {
      setBackgroundColor(Color.BLACK)
      setShowNextButton(false)
      setShowPreviousButton(false)
      setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
      keepScreenOn = true
      setErrorMessageProvider { _: PlaybackException -> Pair(0, "This video can't be played") }
      setFullscreenButtonClickListener { turn() }
      setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { visibility ->
        top.visibility = visibility
        showBars(visibility == View.VISIBLE)
      })
      player = exo
    }
    setContentView(FrameLayout(this).apply {
      addView(screen, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
      addView(top, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
    })
    player = exo
    exo.setMediaItem(MediaItem.fromUri(video.url))
    exo.playWhenReady = true
    exo.prepare()
  }

  override fun onStop() {
    super.onStop()
    player?.pause()
  }

  override fun onDestroy() {
    super.onDestroy()
    player?.release()
    player = null
    if (current === this) {
      current = null
      if (!isChangingConfigurations) source = null
    }
  }

  private fun turn() {
    requestedOrientation = if (resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) {
      ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
    } else {
      ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
    }
  }

  private fun showBars(visible: Boolean) {
    val bars = WindowCompat.getInsetsController(window, window.decorView)
    bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    if (visible) bars.show(WindowInsetsCompat.Type.systemBars()) else bars.hide(WindowInsetsCompat.Type.systemBars())
  }

  internal companion object {
    var source: VideoSource? = null
    var current: VideoActivity? = null
  }
}
