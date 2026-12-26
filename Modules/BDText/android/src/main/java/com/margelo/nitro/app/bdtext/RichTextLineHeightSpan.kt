package com.margelo.nitro.app.bdtext

import android.graphics.Paint
import android.text.style.LineHeightSpan
import kotlin.math.ceil

internal class RichTextLineHeightSpan(private val pixels: Int) : LineHeightSpan {
  override fun chooseHeight(
    text: CharSequence,
    start: Int,
    end: Int,
    spanStartVertical: Int,
    lineVertical: Int,
    metrics: Paint.FontMetricsInt,
  ) {
    val leading = pixels - (metrics.descent - metrics.ascent)
    val above = ceil(leading / 2.0).toInt()
    metrics.ascent -= above
    metrics.descent += leading - above
    if (start == 0) metrics.top = metrics.ascent
    if (end == text.length) metrics.bottom = metrics.descent
  }
}
