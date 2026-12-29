package com.margelo.nitro.app.bdchrome

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

@SuppressLint("SetJavaScriptEnabled")
class ShowPageView(context: Context) : FrameLayout(context) {
  var html = ""
    set(value) {
      if (field == value) return
      field = value
      isLoaded = false
      load()
    }
  var onHeight: ((Double) -> Unit)? = null
  var onGone: (() -> Unit)? = null

  private var isLoaded = false
  private var page: WebView? = null
  private val main = Handler(Looper.getMainLooper())
  private val drop = Runnable { dropPage() }

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    load()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    main.removeCallbacks(drop)
    load()
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    main.postDelayed(drop, KEEP_MS)
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    page?.let {
      it.measure(MeasureSpec.makeMeasureSpec(right - left, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(bottom - top, MeasureSpec.EXACTLY))
      it.layout(0, 0, right - left, bottom - top)
    }
  }

  private fun load() {
    if (isLoaded || !isAttachedToWindow || width == 0 || html.isEmpty()) return
    isLoaded = true
    val page = page ?: makePage()
    page.measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY))
    page.layout(0, 0, width, height)
    page.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null)
  }

  private fun dropPage() {
    page?.let {
      removeView(it)
      it.destroy()
    }
    page = null
    isLoaded = false
  }

  private fun makePage(): WebView {
    val page = WebView(context)
    page.setBackgroundColor(Color.TRANSPARENT)
    page.isVerticalScrollBarEnabled = false
    page.isHorizontalScrollBarEnabled = false
    page.overScrollMode = OVER_SCROLL_NEVER
    page.settings.apply {
      javaScriptEnabled = true
      blockNetworkLoads = true
      allowFileAccess = false
      allowContentAccess = false
      textZoom = 100
    }
    page.addJavascriptInterface(Bridge(), "BDShow")
    page.webViewClient = Client()
    addView(page)
    this.page = page
    return page
  }

  private inner class Bridge {
    @JavascriptInterface
    fun postMessage(height: String) {
      val value = height.toDoubleOrNull()?.takeIf { it.isFinite() } ?: return
      post { onHeight?.invoke(value) }
    }
  }

  private inner class Client : WebViewClient() {
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
      val url = request.url
      if (request.hasGesture() && url.scheme?.lowercase() in listOf("http", "https")) {
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
      }
      return true
    }

    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      dropPage()
      onGone?.invoke()
      return true
    }
  }

  private companion object {
    const val KEEP_MS = 2000L
  }
}
