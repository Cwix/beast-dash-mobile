package com.margelo.nitro.app.bdviewer

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView

internal enum class PageState { LOADING, LOADED, FAILED }

internal class PicturePage(context: Context) : FrameLayout(context) {
  val picture = PictureView(context)
  var onRetry: () -> Unit = {}

  private val spinner = ProgressBar(context).apply {
    indeterminateTintList = ColorStateList.valueOf(Color.WHITE)
    visibility = GONE
  }
  private val showSpinner = Runnable { spinner.visibility = VISIBLE }
  private val failure = LinearLayout(context).apply {
    orientation = LinearLayout.VERTICAL
    gravity = Gravity.CENTER
    visibility = GONE
    addView(words("Couldn't load the image").apply { alpha = 0.8f })
    addView(
      words("Try again").apply {
        background = glass()
        minHeight = dp(44)
        setPadding(dp(20), 0, dp(20), 0)
        setOnClickListener { onRetry() }
      },
      LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = dp(12) },
    )
  }

  init {
    layoutParams = LayoutParams(MATCH_PARENT, MATCH_PARENT)
    addView(picture, LayoutParams(MATCH_PARENT, MATCH_PARENT))
    addView(spinner, LayoutParams(dp(36), dp(36), Gravity.CENTER))
    addView(failure, LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.CENTER))
  }

  fun show(image: Drawable?, state: PageState) {
    if (picture.drawable !== image) picture.show(image)
    removeCallbacks(showSpinner)
    spinner.visibility = GONE
    if (state == PageState.LOADING && image == null) postDelayed(showSpinner, 250)
    failure.visibility = if (state == PageState.FAILED) VISIBLE else GONE
    picture.alpha = if (state == PageState.FAILED) 0.35f else 1f
  }

  private fun words(text: String) = TextView(context).apply {
    this.text = text
    textSize = 15f
    setTextColor(Color.WHITE)
    gravity = Gravity.CENTER
  }
}
