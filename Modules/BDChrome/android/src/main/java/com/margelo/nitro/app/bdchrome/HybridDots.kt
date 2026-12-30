package com.margelo.nitro.app.bdchrome

import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.LayoutNode
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class HybridDots private constructor(
  private val dots: DotsView,
  override val nativeState: ViewState
) : HybridDotsSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  override var color: Double = 0x000000ff.toDouble()
    set(value) {
      dots.color = ViewState.colorToArgb(value)
      field = value
    }

  override var square: Boolean by dots::isSquare

  override var active: Boolean by dots::isActive

  companion object : HybridDotsSpec.Companion {
    override fun constructor(): HybridDots {
      val dots = DotsView(AndroidHost.context)
      val state = ViewState(dots) { width, widthMode, height, heightMode ->
        LayoutNode.measuredSize(
          if (widthMode == LayoutNode.MEASURE_EXACTLY) width else 0f,
          if (heightMode == LayoutNode.MEASURE_EXACTLY) height else 0f
        )
      }
      return HybridDots(dots, state)
    }
  }
}
