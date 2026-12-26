package com.margelo.nitro.app.bdchrome

import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.Corner
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

class HybridAccessible
private constructor(
  private val accessible: AccessibleView,
  override val nativeState: ViewState,
) : HybridAccessibleSpec(), NativeView, ViewOperations by nativeState {
  init {
    nativeState.bind(this)
  }

  override var label: String = ""
    set(value) {
      field = value
      accessible.contentDescription = value
    }

  override var role: AccessibleRole by accessible::role
  override var disabled: Boolean by accessible::isOff
  override var selected: Boolean by accessible::isChosen
  override var silent: Boolean by accessible::isSilent

  override var ripple: Double? = null
    set(value) {
      accessible.setRipple(value?.let(ViewState::colorToArgb))
      field = value
    }

  override fun afterUpdate() {
    nativeState.afterUpdate()
    val radius = (cornerRadius * nativeState.density).toFloat()
    val corners = arrayOf(Corner.TOPLEFT, Corner.TOPRIGHT, Corner.BOTTOMRIGHT, Corner.BOTTOMLEFT)
    accessible.setRippleCorners(FloatArray(8) { if (corners[it / 2] in maskedCorners) radius else 0f })
  }

  companion object : HybridAccessibleSpec.Companion {
    override fun constructor(): HybridAccessible {
      val view = AccessibleView(AndroidHost.context)
      return HybridAccessible(view, ViewState(view))
    }
  }
}
