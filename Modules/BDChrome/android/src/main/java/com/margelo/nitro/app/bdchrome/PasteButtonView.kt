package com.margelo.nitro.app.bdchrome

import android.content.ClipboardManager
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.Gravity
import android.widget.TextView
import androidx.core.graphics.ColorUtils

class PasteButtonView(context: Context) : TextView(context) {
  var onPaste: (String) -> Unit = {}

  var fill = Color.WHITE
    set(value) {
      field = value
      paintFill.color = value
      invalidate()
    }

  var ink = Color.BLACK
    set(value) {
      field = value
      setTextColor(value)
      foreground = RippleDrawable(ColorStateList.valueOf(ColorUtils.setAlphaComponent(value, 40)), null, mask)
    }

  var isOff = false
    set(value) {
      field = value
      isEnabled = !value
      alpha = if (value) 0.4f else 1f
    }

  private val paintFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
  private val mask = GradientDrawable().apply { setColor(Color.WHITE) }

  init {
    gravity = Gravity.CENTER
    textSize = 17f
    typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    maxLines = 1
    setOnClickListener { paste() }
  }

  private fun paste() {
    val clip = context.getSystemService(ClipboardManager::class.java).primaryClip ?: return
    if (clip.itemCount == 0) return
    val text = clip.getItemAt(0).text?.toString()
    if (!text.isNullOrBlank()) onPaste(text)
  }

  override fun getAccessibilityClassName(): CharSequence = "android.widget.Button"

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    mask.cornerRadius = height / 2f
  }

  override fun onDraw(canvas: Canvas) {
    canvas.drawRoundRect(0f, 0f, width.toFloat(), height.toFloat(), height / 2f, height / 2f, paintFill)
    super.onDraw(canvas)
  }
}
