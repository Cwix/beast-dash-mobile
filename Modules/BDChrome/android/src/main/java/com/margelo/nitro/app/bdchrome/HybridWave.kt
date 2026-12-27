package com.margelo.nitro.app.bdchrome

import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.LayoutNode
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class HybridWave
private constructor(
  private val wave: WaveView,
  override val nativeState: ViewState,
) : HybridWaveSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  override var color: Double = 0x000000ff.toDouble()
    set(value) {
      wave.color = ViewState.colorToArgb(value)
      field = value
    }

  override var level: Double = 0.0
    set(value) {
      wave.level = value
      field = value
    }

  companion object : HybridWaveSpec.Companion {
    override fun constructor(): HybridWave {
      val wave = WaveView(AndroidHost.context)
      val state = ViewState(wave) { width, widthMode, height, heightMode ->
        LayoutNode.measuredSize(
          if (widthMode == LayoutNode.MEASURE_EXACTLY || widthMode == LayoutNode.MEASURE_AT_MOST) width else 0f,
          if (heightMode == LayoutNode.MEASURE_EXACTLY) height else 0f,
        )
      }
      return HybridWave(wave, state)
    }
  }
}
