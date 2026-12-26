package com.margelo.nitro.app.bdchrome

import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.LayoutNode
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class HybridSpinner
private constructor(
  private val spinner: SpinnerView,
  override val nativeState: ViewState,
) : HybridSpinnerSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  override var color: Double = 0x000000ff.toDouble()
    set(value) {
      spinner.color = ViewState.colorToArgb(value)
      field = value
    }

  override var size: Double = 14.0
    set(value) {
      field = value
      spinner.size = value.toFloat()
      nativeState.layoutNode.markDirty()
    }

  override var lineWidth: Double = 2.0
    set(value) {
      field = value
      spinner.lineWidth = (value * nativeState.density).toFloat()
    }

  override var animating: Boolean = false
    set(value) {
      field = value
      spinner.isAnimating = value
    }

  companion object : HybridSpinnerSpec.Companion {
    override fun constructor(): HybridSpinner {
      val spinner = SpinnerView(AndroidHost.context)
      val state = ViewState(spinner) { width, widthMode, height, heightMode ->
        LayoutNode.measuredSize(fit(spinner.size, width, widthMode), fit(spinner.size, height, heightMode))
      }
      return HybridSpinner(spinner, state)
    }

    private fun fit(size: Float, available: Float, mode: Int) =
      when (mode) {
        LayoutNode.MEASURE_EXACTLY -> available
        LayoutNode.MEASURE_AT_MOST -> minOf(size, available)
        else -> size
      }
  }
}
