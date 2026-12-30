package com.margelo.nitro.app.bdchrome

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class HybridPasteButton
private constructor(
  private val button: PasteButtonView,
  override val nativeState: ViewState,
) : HybridPasteButtonSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
    button.onPaste = { onPaste?.callAndForget(it) }
  }

  override var title: String = ""
    set(value) {
      field = value
      button.text = value
    }

  override var fill: Double = 0xffffffff.toDouble()
    set(value) {
      button.fill = ViewState.colorToArgb(value)
      field = value
    }

  override var ink: Double = 0x000000ff.toDouble()
    set(value) {
      button.ink = ViewState.colorToArgb(value)
      field = value
    }

  override var disabled: Boolean by button::isOff
  override var onPaste: Callback<(text: String) -> Unit>? = null

  companion object : HybridPasteButtonSpec.Companion {
    override fun constructor(): HybridPasteButton {
      val view = PasteButtonView(AndroidHost.context)
      return HybridPasteButton(view, ViewState(view))
    }
  }
}
