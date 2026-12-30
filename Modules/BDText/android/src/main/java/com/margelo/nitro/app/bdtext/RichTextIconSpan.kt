package com.margelo.nitro.app.bdtext

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.Rect
import android.graphics.RectF
import android.text.style.ReplacementSpan
import com.margelo.nitro.renderer.NativeImage
import com.margelo.nitro.renderer.ViewState
import kotlin.math.roundToInt

internal class RichTextIconSpan(icon: RichTextIcon) : ReplacementSpan() {
  private val image = icon.image as? NativeImage
  private val tint = icon.color?.let { PorterDuffColorFilter(ViewState.colorToArgb(it), PorterDuff.Mode.SRC_IN) }
  private val brush = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { colorFilter = tint }
  private val capital = Rect()
  private val box = RectF()
  private val corners = Path()

  private fun side(paint: Paint) = (paint.textSize * 0.95f).roundToInt()

  override fun getSize(paint: Paint, text: CharSequence, start: Int, end: Int, metrics: Paint.FontMetricsInt?): Int {
    metrics?.let(paint::getFontMetricsInt)
    return side(paint) + (paint.textSize * 0.25f).roundToInt()
  }

  override fun draw(canvas: Canvas, text: CharSequence, start: Int, end: Int, x: Float, top: Int, y: Int, bottom: Int, paint: Paint) {
    val bitmap = image?.bitmap ?: return
    paint.getTextBounds("H", 0, 1, capital)
    val side = side(paint).toFloat()
    val above = y - (capital.height() + side) / 2
    box.set(x, above, x + side, above + side)
    canvas.save()
    if (tint == null) {
      corners.rewind()
      corners.addRoundRect(box, side * 0.2f, side * 0.2f, Path.Direction.CW)
      canvas.clipPath(corners)
    }
    canvas.drawBitmap(bitmap, null, box, brush)
    canvas.restore()
  }
}
