package com.margelo.nitro.app.bdchrome

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.Shader
import android.view.View
import android.view.animation.LinearInterpolator
import com.margelo.nitro.renderer.NitroViewGroup
import kotlin.math.abs

class ShimmerView(context: Context) : NitroViewGroup(context) {
  private val bandWidth = 72 * resources.displayMetrics.density
  private val band = Paint().apply {
    xfermode = PorterDuffXfermode(PorterDuff.Mode.DST_IN)
    shader = LinearGradient(0f, 0f, bandWidth, 0f, intArrayOf(Color.TRANSPARENT, Color.WHITE, Color.TRANSPARENT), null, Shader.TileMode.CLAMP)
  }
  private val loop = ValueAnimator.ofFloat(0f, 1f).apply {
    duration = 2400
    repeatCount = ValueAnimator.INFINITE
    interpolator = LinearInterpolator()
    addUpdateListener { step(it.animatedValue as Float) }
  }
  private var isSeen = false

  var isActive = false
    set(value) {
      field = value
      updateAnimation()
    }

  var isPulse = false
    set(value) {
      field = value
      invalidate()
    }

  override fun onVisibilityAggregated(isVisible: Boolean) {
    super.onVisibilityAggregated(isVisible)
    isSeen = isVisible
    updateAnimation()
  }

  private fun updateAnimation() {
    if (isActive && isSeen && ValueAnimator.areAnimatorsEnabled()) {
      if (!loop.isStarted) loop.start()
    } else {
      loop.cancel()
      alpha = 1f
      invalidate()
    }
  }

  private fun step(at: Float) {
    if (isPulse) alpha = 0.4f + 0.6f * abs(1 - 2 * at) else invalidate()
  }

  override fun drawChild(canvas: Canvas, child: View, drawingTime: Long): Boolean {
    if (isPulse || child !== getChildAt(childCount - 1)) return super.drawChild(canvas, child, drawingTime)
    val at = loop.animatedFraction / 0.6f
    if (!loop.isStarted || at >= 1) return false
    val x = at * (width + bandWidth) - bandWidth
    val layer = canvas.saveLayer(x, 0f, x + bandWidth, height.toFloat(), null)
    val drew = super.drawChild(canvas, child, drawingTime)
    canvas.translate(x, 0f)
    canvas.drawRect(0f, 0f, bandWidth, height.toFloat(), band)
    canvas.restoreToCount(layer)
    return drew
  }
}
