package com.margelo.nitro.app.bdchrome

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class HybridShowPage
private constructor(
  private val page: ShowPageView,
  override val nativeState: ViewState,
) : HybridShowPageSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
    page.onHeight = { onHeight?.callAndForget(it) }
    page.onGone = { onGone?.callAndForget() }
  }

  override var html: String by page::html
  override var onHeight: Callback<(height: Double) -> Unit>? = null
  override var onGone: Callback<() -> Unit>? = null

  companion object : HybridShowPageSpec.Companion {
    override fun constructor(): HybridShowPage {
      val view = ShowPageView(AndroidHost.context)
      return HybridShowPage(view, ViewState(view))
    }
  }
}
