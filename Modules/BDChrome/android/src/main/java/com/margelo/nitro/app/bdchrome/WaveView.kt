package com.margelo.nitro.app.bdchrome

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.view.View
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

class WaveView(context: Context) : View(context) {
  private class Line(val turns: Double, val speed: Double, val gain: Double, val opacity: Double, val width: Float)

  private val density = resources.displayMetrics.density
  private val lines =
    listOf(
      Line(2.1, -3.1, 0.45, 0.28, 1.5f * density),
      Line(3.4, 4.3, 0.7, 0.5, 1.5f * density),
      Line(2.6, 5.6, 1.0, 1.0, 2.5f * density),
    )
  private val paint =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeJoin = Paint.Join.ROUND
    }
  private val path = Path()
  private var drawnAt = 0L
  private var time = 0.0
  private var shown = 0.0

  var color = Color.BLACK
    set(value) {
      field = value
      invalidate()
    }

  var level = 0.0

  override fun onVisibilityAggregated(isVisible: Boolean) {
    super.onVisibilityAggregated(isVisible)
    drawnAt = 0
    if (isVisible) invalidate()
  }

  override fun onDraw(canvas: Canvas) {
    val now = drawingTime
    val seconds = if (drawnAt == 0L) 0.0 else min(0.1, (now - drawnAt) / 1000.0)
    drawnAt = now
    if (ValueAnimator.areAnimatorsEnabled()) time += seconds
    shown += (level - shown) * (1 - exp(-seconds * (if (level > shown) 22 else 5)))
    val middle = height / 2.0
    for (line in lines) {
      val reach = (height - line.width) / 2 * line.gain * max(REST, shown)
      path.rewind()
      var x = 0f
      while (true) {
        val part = x / width.toDouble()
        val edge = 1 - (2 * part - 1) * (2 * part - 1)
        val y = (middle + reach * edge * sin(2 * PI * line.turns * part - time * line.speed)).toFloat()
        if (x == 0f) path.moveTo(x, y) else path.lineTo(x, y)
        if (x >= width) break
        x = min(width.toFloat(), x + STEP * density)
      }
      paint.color = color
      paint.alpha = (Color.alpha(color) * line.opacity).toInt()
      paint.strokeWidth = line.width
      canvas.drawPath(path, paint)
    }
    if (isShown) postInvalidateOnAnimation()
  }

  private companion object {
    const val REST = 0.07
    const val STEP = 3f
  }
}
