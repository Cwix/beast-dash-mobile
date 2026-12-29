package com.margelo.nitro.app.bdchrome

import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.LayoutNode
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class HybridRing
private constructor(
  private val ring: RingView,
  override val nativeState: ViewState,
) : HybridRingSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  override var color: Double = 0x000000ff.toDouble()
    set(value) {
      ring.color = ViewState.colorToArgb(value)
      field = value
    }

  override var trackColor: Double = 0x000000ff.toDouble()
    set(value) {
      ring.trackColor = ViewState.colorToArgb(value)
      field = value
    }

  override var markColor: Double = 0x000000ff.toDouble()
    set(value) {
      ring.markColor = ViewState.colorToArgb(value)
      field = value
    }

  override var pct: Double = 0.0
    set(value) {
      ring.pct = value
      field = value
    }

  override var mark: Double? = null
    set(value) {
      ring.mark = value
      field = value
    }

  companion object : HybridRingSpec.Companion {
    override fun constructor(): HybridRing {
      val ring = RingView(AndroidHost.context)
      val state = ViewState(ring) { width, widthMode, height, heightMode ->
        LayoutNode.measuredSize(
          if (widthMode == LayoutNode.MEASURE_EXACTLY) width else 0f,
          if (heightMode == LayoutNode.MEASURE_EXACTLY) height else 0f,
        )
      }
      return HybridRing(ring, state)
    }
  }
}
