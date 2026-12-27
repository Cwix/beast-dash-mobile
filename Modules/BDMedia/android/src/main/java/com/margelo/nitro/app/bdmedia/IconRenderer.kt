package com.margelo.nitro.app.bdmedia

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import android.webkit.WebViewClient
import com.margelo.nitro.renderer.AndroidHost
import java.io.ByteArrayOutputStream
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.max
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

internal object IconRenderer {
  const val MAX_BYTES = 2 * 1024 * 1024
  const val MAX_SIDE = 512

  suspend fun png(data: ByteArray, svg: Boolean, side: Int): ByteArray {
    val bitmap = if (svg) SvgSnapshots.bitmap(data, side) else square(decode(data, side), side)
    val output = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)
    return output.toByteArray()
  }

  private fun decode(data: ByteArray, side: Int): Bitmap {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(data, 0, data.size, options)
    val longest = max(options.outWidth, options.outHeight)
    var sample = 1
    while (longest / (sample * 2) >= side) sample *= 2
    options.inSampleSize = sample
    options.inJustDecodeBounds = false
    return requireNotNull(BitmapFactory.decodeByteArray(data, 0, data.size, options)) { "The icon could not be decoded" }
  }

  private fun square(source: Bitmap, side: Int): Bitmap {
    val fit = side.toFloat() / max(source.width, source.height)
    val width = source.width * fit
    val height = source.height * fit
    val left = (side - width) / 2
    val top = (side - height) / 2
    val target = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
    Canvas(target).drawBitmap(source, null, RectF(left, top, left + width, top + height), Paint(Paint.FILTER_BITMAP_FLAG))
    return target
  }
}

private object SvgSnapshots {
  private const val TIMEOUT_MS = 5_000L
  private const val IDLE_MS = 5_000L
  private const val FRAME_MS = 50L
  private const val FRAMES = 20

  private val turn = Mutex()
  private val main = Handler(Looper.getMainLooper())
  private val release = Runnable { discard() }
  private var web: WebView? = null
  private var loads = 0L

  suspend fun bitmap(data: ByteArray, side: Int): Bitmap = turn.withLock {
    withContext(Dispatchers.Main) {
      main.removeCallbacks(release)
      var drawn: Bitmap? = null
      try {
        drawn = withTimeoutOrNull(TIMEOUT_MS) { draw(data, side) }
      } finally {
        if (drawn == null) discard() else main.postDelayed(release, IDLE_MS)
      }
      requireNotNull(drawn) { "The icon could not be drawn" }
    }
  }

  private suspend fun draw(data: ByteArray, side: Int): Bitmap? {
    val view = web ?: create().also { web = it }
    view.measure(exactly(side), exactly(side))
    view.layout(0, 0, side, side)
    suspendCancellableCoroutine { done -> load(view, data, done) }
    repeat(FRAMES) {
      val bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
      view.draw(Canvas(bitmap))
      if (isPainted(bitmap)) return bitmap
      delay(FRAME_MS)
    }
    return null
  }

  private fun exactly(side: Int) = View.MeasureSpec.makeMeasureSpec(side, View.MeasureSpec.EXACTLY)

  private fun create() = WebView(AndroidHost.context.applicationContext).apply {
    settings.javaScriptEnabled = false
    settings.blockNetworkLoads = true
    settings.allowFileAccess = false
    settings.allowContentAccess = false
    isVerticalScrollBarEnabled = false
    isHorizontalScrollBarEnabled = false
    setLayerType(View.LAYER_TYPE_SOFTWARE, null)
    setBackgroundColor(Color.TRANSPARENT)
  }

  private fun load(view: WebView, data: ByteArray, done: CancellableContinuation<Unit>) {
    val id = ++loads
    view.webViewClient = object : WebViewClient() {
      override fun onPageFinished(finished: WebView, url: String?) {
        finished.postVisualStateCallback(id, object : WebView.VisualStateCallback() {
          override fun onComplete(requestId: Long) {
            if (requestId == id && done.isActive) done.resume(Unit)
          }
        })
      }

      override fun onRenderProcessGone(gone: WebView, detail: RenderProcessGoneDetail): Boolean {
        discard()
        if (done.isActive) done.resumeWithException(IllegalStateException("The icon could not be drawn"))
        return true
      }
    }
    view.loadDataWithBaseURL(null, page(data), "text/html", "utf-8", null)
  }

  private fun page(data: ByteArray) =
    """<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      |<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
      |<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}div{width:100%;height:100%;background:url(data:image/svg+xml;base64,${Base64.encodeToString(data, Base64.NO_WRAP)}) center/contain no-repeat}</style>
      |<div></div>""".trimMargin()

  private fun isPainted(bitmap: Bitmap): Boolean {
    val pixels = IntArray(bitmap.width * bitmap.height)
    bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
    return pixels.any { Color.alpha(it) != 0 }
  }

  private fun discard() {
    web?.destroy()
    web = null
  }
}
