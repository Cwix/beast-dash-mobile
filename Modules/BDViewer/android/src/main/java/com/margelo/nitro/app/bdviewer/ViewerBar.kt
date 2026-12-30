package com.margelo.nitro.app.bdviewer

import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Build
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.margelo.nitroui.runtime.R
import kotlin.math.roundToInt

internal const val GLASS = 0xB31C1C20.toInt()
private const val GLASS_EDGE = 0x26FFFFFF
private const val BUTTON = 48

internal fun View.dp(value: Int): Int = (value * resources.displayMetrics.density).roundToInt()

internal fun View.glass(): GradientDrawable = GradientDrawable().apply {
  setColor(GLASS)
  setStroke(dp(1), GLASS_EDGE)
  cornerRadius = dp(BUTTON).toFloat()
}

private fun shade() =
  intArrayOf(0xCC000000.toInt(), 0xB3000000.toInt(), 0xA6000000.toInt(), 0x99000000.toInt(), Color.TRANSPARENT)

internal fun Activity.coverCutout() {
  if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return
  window.attributes = window.attributes.apply {
    layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
  }
}

internal class ViewerButton(context: Context, icon: Int, label: String, glass: Boolean, onTap: () -> Unit) : ImageButton(context) {
  init {
    setImageResource(icon)
    contentDescription = label
    val round = GradientDrawable().apply {
      shape = GradientDrawable.OVAL
      setColor(Color.WHITE)
    }
    background = RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), if (glass) glass() else null, round)
    setOnClickListener { onTap() }
    layoutParams = LinearLayout.LayoutParams(dp(BUTTON), dp(BUTTON))
    alpha = 1f
  }

  override fun setEnabled(enabled: Boolean) {
    super.setEnabled(enabled)
    alpha = if (enabled) 1f else 0.4f
  }
}

internal class ViewerBar(context: Context, name: String, onClose: () -> Unit) : LinearLayout(context) {
  private val title = line(15f, Color.WHITE).apply { typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL) }
  private val detail = line(12f, 0xE6FFFFFF.toInt())

  init {
    gravity = Gravity.CENTER_VERTICAL
    background = GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, shade())
    addView(ViewerButton(context, R.drawable.bd_viewer_close, "Close", true, onClose))
    addView(
      LinearLayout(context).apply {
        orientation = VERTICAL
        gravity = Gravity.CENTER
        addView(title)
        addView(detail)
      },
      LayoutParams(0, WRAP_CONTENT, 1f).apply { setMargins(dp(12), 0, dp(12), 0) },
    )
    addView(View(context), LayoutParams(dp(BUTTON), dp(BUTTON)))
    show(name, null)
    ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
      val safe = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      setPadding(safe.left + dp(16), safe.top + dp(8), safe.right + dp(16), dp(40))
      insets
    }
  }

  fun show(name: String, counter: String?) {
    title.text = name
    detail.text = counter
    detail.visibility = if (counter == null) GONE else VISIBLE
  }

  private fun line(size: Float, ink: Int) = TextView(context).apply {
    textSize = size
    setTextColor(ink)
    maxLines = 1
    ellipsize = TextUtils.TruncateAt.MIDDLE
    gravity = Gravity.CENTER
  }
}

internal class ViewerFoot(context: Context, tools: View) : LinearLayout(context) {
  private val caption = TextView(context).apply {
    textSize = 14f
    setTextColor(Color.WHITE)
    maxLines = 3
    ellipsize = TextUtils.TruncateAt.END
    gravity = Gravity.CENTER
  }

  init {
    orientation = VERTICAL
    gravity = Gravity.CENTER_HORIZONTAL
    background = GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP, shade())
    addView(caption, LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { bottomMargin = dp(12) })
    addView(tools, LayoutParams(WRAP_CONTENT, WRAP_CONTENT))
    ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
      val safe = insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      setPadding(safe.left + dp(16), dp(48), safe.right + dp(16), safe.bottom + dp(16))
      insets
    }
  }

  fun show(words: String?) {
    caption.text = words
    caption.visibility = if (words.isNullOrEmpty()) GONE else VISIBLE
  }
}
