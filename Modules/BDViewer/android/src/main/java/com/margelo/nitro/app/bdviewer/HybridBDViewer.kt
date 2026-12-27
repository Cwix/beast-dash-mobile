package com.margelo.nitro.app.bdviewer

import android.content.Intent
import android.os.Handler
import android.os.Looper
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import java.lang.ref.WeakReference

class HybridBDViewer : HybridBDViewerSpec() {
  companion object : HybridBDViewerSpec.Companion {
    private val main = Handler(Looper.getMainLooper())

    override fun showPictures(pictures: Array<ViewerPicture>, headers: Map<String, String>, index: Double) {
      val session = PictureSession(
        names = pictures.map { it.name },
        urls = pictures.map { it.url },
        headers = headers,
        sources = pictures.map { WeakReference((it.source as? NativeView)?.nativeState?.view) },
        index = index.toInt(),
      )
      main.post {
        val activity = runCatching { AndroidHost.activity }.getOrNull() ?: return@post
        endAll()
        PictureActivity.session = session
        activity.startActivity(Intent(activity, PictureActivity::class.java))
      }
    }

    override fun playVideo(url: String, headers: Map<String, String>, name: String) {
      main.post {
        val activity = runCatching { AndroidHost.activity }.getOrNull() ?: return@post
        endAll()
        VideoActivity.source = VideoSource(url, headers, name)
        activity.startActivity(Intent(activity, VideoActivity::class.java))
      }
    }

    override fun close() {
      main.post { endAll() }
    }

    private fun endAll() {
      PictureActivity.current?.end()
      VideoActivity.current?.finish()
    }
  }
}
