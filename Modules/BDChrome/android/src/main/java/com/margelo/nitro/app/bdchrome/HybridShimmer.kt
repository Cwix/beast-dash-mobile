package com.margelo.nitro.app.bdchrome

import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class HybridShimmer
private constructor(
  private val shimmer: ShimmerView,
  override val nativeState: ViewState,
) : HybridShimmerSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  override var active: Boolean by shimmer::isActive
  override var pulse: Boolean by shimmer::isPulse

  companion object : HybridShimmerSpec.Companion {
    override fun constructor(): HybridShimmer {
      val view = ShimmerView(AndroidHost.context)
      return HybridShimmer(view, ViewState(view))
    }
  }
}
