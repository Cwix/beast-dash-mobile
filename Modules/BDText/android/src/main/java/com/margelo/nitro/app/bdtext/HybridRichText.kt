package com.margelo.nitro.app.bdtext

import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.method.ArrowKeyMovementMethod
import android.text.method.LinkMovementMethod
import android.text.style.BackgroundColorSpan
import android.text.style.ClickableSpan
import android.text.style.ForegroundColorSpan
import android.text.style.RelativeSizeSpan
import android.text.style.StrikethroughSpan
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.util.TypedValue
import android.view.View
import android.widget.TextView
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.LayoutNode
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState
import kotlin.math.ceil

class HybridRichText
private constructor(
  private val textView: TextView,
  override val nativeState: ViewState,
) : HybridRichTextSpec(), NativeView, ViewOperations by nativeState, ActivityAttachment {
  init {
    nativeState.bind(this)
    AndroidHost.register(this)
  }

  private val defaultLinkColors = textView.linkTextColors
  private var codeTextColor: Int? = null
  private var needsTextUpdate = true

  override var runs: Array<RichTextRun> = emptyArray()
    set(value) {
      field = value
      needsTextUpdate = true
    }

  override var size: Double = 17.0
    set(value) {
      require(value.isFinite() && value > 0) { "size must be positive and finite." }
      field = value
      needsTextUpdate = true
    }

  override var lineHeight: Double? = null
    set(value) {
      require(value == null || (value.isFinite() && value > 0)) { "lineHeight must be positive and finite." }
      field = value
      needsTextUpdate = true
    }

  override var color: Double = 0x000000ff.toDouble()
    set(value) {
      val nativeColor = ViewState.colorToArgb(value)
      field = value
      textView.setTextColor(nativeColor)
    }

  override var codeColor: Double? = null
    set(value) {
      codeTextColor = value?.let(ViewState::colorToArgb)
      field = value
      needsTextUpdate = true
    }

  override var codeSize: Double? = null
    set(value) {
      require(value == null || (value.isFinite() && value > 0)) { "codeSize must be positive and finite." }
      field = value
      needsTextUpdate = true
    }

  override var linkColor: Double? = null
    set(value) {
      val nativeColors = value?.let { ColorStateList.valueOf(ViewState.colorToArgb(it)) }
      field = value
      textView.setLinkTextColor(nativeColors ?: defaultLinkColors)
    }

  override var selectable: Boolean = false
    set(value) {
      field = value
      textView.setTextIsSelectable(value)
      needsTextUpdate = true
    }

  override var onLink: Callback<(link: String) -> Unit>? = null

  override fun onActivityAttached(activity: FragmentActivity) {
    showText()
  }

  override fun onActivityDetached() {}

  override fun afterUpdate() {
    nativeState.afterUpdate()
    if (needsTextUpdate) showText()
  }

  private fun showText() {
    val isCodeBlock = runs.all { it.code == true }
    val codeScale = ((codeSize ?: if (isCodeBlock) size else size * 0.9) / size).toFloat()
    val content = SpannableStringBuilder()
    for (run in runs) {
      val start = content.length
      content.append(run.text)
      for (span in spans(run, codeScale)) {
        content.setSpan(span, start, content.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
      }
    }
    lineHeight?.let {
      val pixels = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, it.toFloat(), textView.resources.displayMetrics)
      content.setSpan(RichTextLineHeightSpan(ceil(pixels).toInt()), 0, content.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
    }
    textView.setTextSize(TypedValue.COMPLEX_UNIT_SP, size.toFloat())
    textView.movementMethod = when {
      runs.any { it.link != null } -> LinkMovementMethod.getInstance()
      selectable -> ArrowKeyMovementMethod.getInstance()
      else -> null
    }
    textView.text = content
    nativeState.layoutNode.markDirty()
    needsTextUpdate = false
  }

  private fun spans(run: RichTextRun, codeScale: Float): List<Any> = buildList {
    val bold = if (run.bold == true) Typeface.BOLD else Typeface.NORMAL
    val italic = if (run.italic == true) Typeface.ITALIC else Typeface.NORMAL
    val style = bold or italic
    if (style != Typeface.NORMAL) add(StyleSpan(style))
    run.fill?.let { add(BackgroundColorSpan(ViewState.colorToArgb(it))) }
    if (run.strike == true) add(StrikethroughSpan())
    if (run.code == true) {
      add(TypefaceSpan("monospace"))
      add(RelativeSizeSpan(codeScale))
      codeTextColor?.let { add(ForegroundColorSpan(it)) }
    }
    run.link?.let { link ->
      add(object : ClickableSpan() {
        override fun onClick(widget: View) {
          onLink?.callOnUI(link)
        }
      })
    }
  }

  companion object : HybridRichTextSpec.Companion {
    override fun constructor(): HybridRichText {
      val textView = TextView(AndroidHost.context)
      textView.setTextColor(Color.BLACK)
      textView.includeFontPadding = false
      val state = ViewState(textView) { width, widthMode, height, heightMode ->
        measure(textView, width, widthMode, height, heightMode)
      }
      return HybridRichText(textView, state)
    }

    private fun measure(textView: TextView, width: Float, widthMode: Int, height: Float, heightMode: Int): Long {
      val density = textView.resources.displayMetrics.density
      val left = textView.paddingLeft
      val top = textView.paddingTop
      val right = textView.paddingRight
      val bottom = textView.paddingBottom
      textView.setPadding(0, 0, 0, 0)
      textView.measure(measureSpec(width, widthMode, density), measureSpec(height, heightMode, density))
      val size = LayoutNode.measuredSize(textView.measuredWidth / density, textView.measuredHeight / density)
      textView.setPadding(left, top, right, bottom)
      return size
    }

    private fun measureSpec(value: Float, mode: Int, density: Float): Int {
      if (mode == LayoutNode.MEASURE_UNDEFINED) return View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
      val pixels = ceil(value * density).toInt().coerceAtLeast(0)
      val androidMode = if (mode == LayoutNode.MEASURE_EXACTLY) View.MeasureSpec.EXACTLY else View.MeasureSpec.AT_MOST
      return View.MeasureSpec.makeMeasureSpec(pixels, androidMode)
    }
  }
}
