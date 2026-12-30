package com.margelo.nitro.app.bdviewer

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import java.lang.ref.WeakReference
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class HybridBDViewer : HybridBDViewerSpec() {
  companion object : HybridBDViewerSpec.Companion {
    private val main = Handler(Looper.getMainLooper())

    override fun showPictures(pictures: Array<ViewerPicture>, headers: Map<String, String>, index: Double) {
      val session = PictureSession(
        names = pictures.map { it.name },
        urls = pictures.map { it.url },
        links = pictures.map { it.link },
        captions = pictures.map { it.caption },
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

    override fun saveFile(
      url: String,
      headers: Map<String, String>,
      name: String,
      onProgress: Callback<(part: Double) -> Unit>,
    ): Promise<Boolean> = Promise.parallel {
      val context = AndroidHost.context.applicationContext
      val download = FileDownload(url, headers, name) { onProgress.callAndForget(it) }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        download.keep(context)
        main.post { Toast.makeText(context, "Saved to Downloads", Toast.LENGTH_SHORT).show() }
        true
      } else {
        val chooser = download.share(context)
        main.post { runCatching { AndroidHost.activity }.getOrNull()?.startActivity(chooser) }
        false
      }
    }

    override fun copyPicture(url: String, headers: Map<String, String>, name: String): Promise<Unit> = Promise.parallel {
      val context = AndroidHost.context.applicationContext
      val link = FileDownload(url, headers, name) {}.cached(context)
      context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newUri(context.contentResolver, name, link))
    }

    override fun sharePicture(url: String, headers: Map<String, String>, name: String): Promise<Unit> = Promise.async {
      val context = AndroidHost.context.applicationContext
      val chooser = withContext(Dispatchers.IO) { FileDownload(url, headers, name) {}.share(context) }
      withContext(Dispatchers.Main) { top().startActivity(chooser) }
    }

    override fun shareText(text: String) {
      main.post {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        runCatching { top().startActivity(Intent.createChooser(send, null)) }
      }
    }

    override fun close() {
      main.post { endAll() }
    }

    private fun top(): Activity = PictureActivity.current ?: VideoActivity.current ?: AndroidHost.activity

    private fun endAll() {
      PictureActivity.current?.end()
      VideoActivity.current?.finish()
    }
  }
}
