package com.margelo.nitro.app.bdchrome

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.drawable.AnimatedVectorDrawable
import android.graphics.drawable.Drawable
import android.view.View
import com.margelo.nitroui.runtime.R

class SpinnerView(context: Context) : View(context) {
  private val arc = context.getDrawable(R.drawable.bd_spinner)!!.mutate() as AnimatedVectorDrawable
  private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
  private val ring = Path()
  private var isSeen = false

  var color = Color.BLACK
    set(value) {
      field = value
      arc.setTint(value)
      track.color = value
      track.alpha = Color.alpha(value) / 4
      invalidate()
    }

  var size = 14f

  var lineWidth = 0f
    set(value) {
      field = value
      track.strokeWidth = value
      invalidate()
    }

  var isAnimating = false
    set(value) {
      field = value
      updateAnimation()
    }

  init {
    arc.callback = this
  }

  override fun verifyDrawable(who: Drawable) = who === arc || super.verifyDrawable(who)

  override fun onVisibilityAggregated(isVisible: Boolean) {
    super.onVisibilityAggregated(isVisible)
    isSeen = isVisible
    updateAnimation()
  }

  private fun updateAnimation() {
    if (isAnimating && isSeen) arc.start() else arc.stop()
  }

  override fun onDraw(canvas: Canvas) {
    val x = width / 2f
    val y = height / 2f
    val radius = minOf(x, y)
    canvas.drawCircle(x, y, radius - lineWidth / 2, track)
    ring.rewind()
    ring.addCircle(x, y, radius, Path.Direction.CW)
    ring.addCircle(x, y, radius - lineWidth, Path.Direction.CCW)
    canvas.clipPath(ring)
    arc.setBounds((x - radius).toInt(), (y - radius).toInt(), (x + radius).toInt(), (y + radius).toInt())
    arc.draw(canvas)
  }
}
