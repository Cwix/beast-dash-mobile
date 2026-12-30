package com.margelo.nitro.app.bdchrome

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PointF
import android.os.SystemClock
import android.view.View
import android.view.animation.Interpolator
import android.view.animation.PathInterpolator
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

private const val TURN = 1650.0
private const val RING = TURN * 5 / 3
private const val SQUARE = 1234.0
private val HALF = listOf(PointF(-10f, -10f), PointF(-9f, -8f), PointF(-8f, -5.6f), PointF(-6.2f, -1.3f), PointF(-3f, 5f), PointF(1f, 10.4f), PointF(4.4f, 12f), PointF(6.4f, 12f), PointF(8.2f, 11.3f), PointF(9.3f, 10.5f), PointF(10f, 10f))
private val AT = listOf(0f, 0.11f, 0.22f, 0.32f, 0.43f, 0.54f, 0.65f, 0.7f, 0.81f, 0.92f, 1f)

private class Frame(val offset: Float, val x: Float, val y: Float)

private fun squarePath(side: Float, first: Boolean): List<Frame> {
  val path = HALF.zip(AT) { point, at ->
    Frame((at + if (first) 0 else 1) / 2, point.x * side * 0.62f, point.y * side * if (first) 0.62f else -0.62f)
  }
  return if (first) path + Frame(1f, path.last().x, path.last().y) else listOf(Frame(0f, path.first().x, path.first().y)) + path
}

private val PATHS = listOf(squarePath(1f, true), squarePath(-1f, true), squarePath(1f, false), squarePath(-1f, false))

class DotsView(context: Context) : View(context) {
  private val density = resources.displayMetrics.density
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val grow = PathInterpolator(0.2f, 0.9f, 0.3f, 1.1f)
  private val shrink = PathInterpolator(0.5f, 0f, 0.8f, 0.4f)
  private val loop = ValueAnimator.ofFloat(0f, 1f).apply {
    repeatCount = ValueAnimator.INFINITE
    addUpdateListener { invalidate() }
  }
  private var isSeen = false
  private var ringFrom = 1f
  private var squareFrom = 0f
  private var swappedAt = 0L

  var color = 0
    set(value) {
      field = value
      invalidate()
    }

  var isActive = false
    set(value) {
      field = value
      updateAnimation()
    }

  var isSquare = false
    set(value) {
      if (field == value) return
      ringFrom = ringScale()
      squareFrom = squareScale()
      field = value
      swappedAt = if (loop.isStarted) SystemClock.uptimeMillis() else 0L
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
      invalidate()
    }
  }

  private fun ringScale() = scaleOf(!isSquare, ringFrom)

  private fun squareScale() = scaleOf(isSquare, squareFrom)

  private fun scaleOf(shown: Boolean, from: Float): Float {
    val to = if (shown) 1f else 0f
    if (!loop.isStarted) return to
    val elapsed = SystemClock.uptimeMillis() - swappedAt
    val ease: Interpolator = if (shown) grow else shrink
    val progress = if (shown) (elapsed - 300) / 400f else elapsed / 300f
    return from + (to - from) * ease.getInterpolation(progress.coerceIn(0f, 1f))
  }

  override fun onDraw(canvas: Canvas) {
    paint.color = color
    val now = if (loop.isStarted) SystemClock.uptimeMillis() else 0L
    canvas.translate(width / 2f, height / 2f)
    canvas.scale(density, density)
    draw(canvas, ringScale()) { drawRing(canvas, now % RING) }
    draw(canvas, squareScale()) { drawSquare(canvas, (now % SQUARE / SQUARE).toFloat()) }
  }

  private inline fun draw(canvas: Canvas, scale: Float, shape: () -> Unit) {
    if (scale <= 0f) return
    canvas.save()
    canvas.scale(scale, scale)
    shape()
    canvas.restore()
  }

  private fun drawRing(canvas: Canvas, time: Double) {
    val tilt = sin(2 * PI * time / RING)
    for (index in 0..2) {
      val angle = 2 * PI * (time / TURN + index / 3.0 + 1.0 / 12)
      canvas.drawCircle((-9 * cos(angle)).toFloat(), (5.2 * tilt * sin(angle)).toFloat(), (2.5 * (1 + 0.28 * sin(angle))).toFloat(), paint)
    }
  }

  private fun drawSquare(canvas: Canvas, at: Float) {
    for (path in PATHS) {
      val next = path.indexOfFirst { it.offset >= at }.coerceAtLeast(1)
      val from = path[next - 1]
      val to = path[next]
      val part = (at - from.offset) / (to.offset - from.offset)
      canvas.drawCircle(from.x + (to.x - from.x) * part, from.y + (to.y - from.y) * part, 2.5f, paint)
    }
  }
}
