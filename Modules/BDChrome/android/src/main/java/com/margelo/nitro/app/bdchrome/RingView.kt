package com.margelo.nitro.app.bdchrome

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.view.View
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

class RingView(context: Context) : View(context) {
  private val density = resources.displayMetrics.density
  private val stroke =
    Paint(Paint.ANTI_ALIAS_FLAG).apply {
      style = Paint.Style.STROKE
      strokeCap = Paint.Cap.ROUND
      strokeWidth = LINE_WIDTH * density
    }
  private val fill = Paint(Paint.ANTI_ALIAS_FLAG)

  var color = Color.BLACK
    set(value) {
      field = value
      invalidate()
    }

  var trackColor = Color.BLACK
    set(value) {
      field = value
      invalidate()
    }

  var markColor = Color.BLACK
    set(value) {
      field = value
      invalidate()
    }

  var pct = 0.0
    set(value) {
      field = value
      invalidate()
    }

  var mark: Double? = null
    set(value) {
      field = value
      invalidate()
    }

  override fun onDraw(canvas: Canvas) {
    val x = width / 2f
    val y = height / 2f
    val radius = (min(width, height) - MARK_SIZE * density) / 2
    stroke.color = trackColor
    canvas.drawCircle(x, y, radius, stroke)
    if (pct > 0) {
      stroke.color = color
      canvas.drawArc(x - radius, y - radius, x + radius, y + radius, -90f, (pct * 3.6).toFloat(), false, stroke)
    }
    mark?.let {
      val angle = (it / 100 * 2 - 0.5) * PI
      fill.color = markColor
      canvas.drawCircle(x + radius * cos(angle).toFloat(), y + radius * sin(angle).toFloat(), MARK_SIZE / 2 * density, fill)
    }
  }

  private companion object {
    const val LINE_WIDTH = 2f
    const val MARK_SIZE = 3f
  }
}
