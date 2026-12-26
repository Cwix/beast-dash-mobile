package com.margelo.nitro.app.bdchrome

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Bundle
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import androidx.core.view.ViewCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import com.margelo.nitro.renderer.NitroViewGroup

class AccessibleView(context: Context) : NitroViewGroup(context) {
  var role = AccessibleRole.TEXT
    set(value) = changed(field != value) { field = value }

  var isOff = false
    set(value) = changed(field != value) { field = value }

  var isChosen = false
    set(value) = changed(field != value) { field = value }

  var isSilent = false
    set(value) {
      field = value
      importantForAccessibility =
        if (value) IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else IMPORTANT_FOR_ACCESSIBILITY_YES
    }

  private val mask = GradientDrawable().apply { setColor(Color.WHITE) }
  private var isPressPending = false
  private val press = Runnable {
    isPressPending = false
    isPressed = true
  }
  private val release = Runnable { isPressed = false }

  init {
    isSilent = false
    ViewCompat.setScreenReaderFocusable(this, true)
  }

  private inline fun changed(isChanged: Boolean, set: () -> Unit) {
    if (!isChanged) return
    set()
    sendAccessibilityEvent(AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED)
  }

  fun setRipple(color: Int?) {
    foreground = color?.let { RippleDrawable(ColorStateList.valueOf(it), null, mask) }
  }

  fun setRippleCorners(radii: FloatArray) {
    mask.cornerRadii = radii
  }

  override fun getAccessibilityClassName(): CharSequence =
    when (role) {
      AccessibleRole.BUTTON -> "android.widget.Button"
      AccessibleRole.IMAGE -> "android.widget.ImageView"
      AccessibleRole.HEADER, AccessibleRole.TEXT -> "android.widget.TextView"
    }

  override fun addChildrenForAccessibility(outChildren: ArrayList<View>) {}

  override fun onInterceptHoverEvent(event: MotionEvent) = true

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    AccessibilityNodeInfoCompat.wrap(info).isHeading = role == AccessibleRole.HEADER
    info.isEnabled = !isOff
    info.isSelected = isChosen
    info.isClickable = find { it.isClickable } != null
    info.isLongClickable = find { it.isLongClickable } != null
    if (isOff) return
    if (info.isClickable) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_CLICK)
    if (info.isLongClickable) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_LONG_CLICK)
  }

  override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean =
    when (action) {
      AccessibilityNodeInfo.ACTION_CLICK -> !isOff && find { it.isClickable }?.performClick() == true
      AccessibilityNodeInfo.ACTION_LONG_CLICK -> !isOff && find { it.isLongClickable }?.performLongClick() == true
      else -> super.performAccessibilityAction(action, arguments)
    }

  private fun find(view: View = this, matches: (View) -> Boolean): View? {
    if (!view.isEnabled || view.visibility != VISIBLE) return null
    if (matches(view)) return view
    if (view !is ViewGroup) return null
    return (0 until view.childCount).firstNotNullOfOrNull { find(view.getChildAt(it), matches) }
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    val handled = super.dispatchTouchEvent(event)
    if (foreground == null) return handled
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> if (handled && !isOff) startPress(event.x, event.y)
      MotionEvent.ACTION_MOVE -> if (!isInside(event.x, event.y)) cancelPress()
      MotionEvent.ACTION_UP -> endPress()
      MotionEvent.ACTION_CANCEL -> cancelPress()
    }
    return handled
  }

  override fun dispatchSetPressed(pressed: Boolean) {}

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    cancelPress()
  }

  private fun isInside(x: Float, y: Float): Boolean {
    val slop = ViewConfiguration.get(context).scaledTouchSlop
    return x >= -slop && y >= -slop && x < width + slop && y < height + slop
  }

  private fun startPress(x: Float, y: Float) {
    cancelPress()
    foreground.setHotspot(x, y)
    isPressPending = isInScroller()
    if (isPressPending) postDelayed(press, ViewConfiguration.getTapTimeout().toLong()) else press.run()
  }

  private fun endPress() {
    if (!isPressPending) {
      cancelPress()
      return
    }
    removeCallbacks(press)
    press.run()
    postDelayed(release, ViewConfiguration.getPressedStateDuration().toLong())
  }

  private fun cancelPress() {
    isPressPending = false
    removeCallbacks(press)
    removeCallbacks(release)
    release.run()
  }

  private fun isInScroller() =
    generateSequence(parent) { it.parent }.any { it is View && (it.canScrollVertically(1) || it.canScrollVertically(-1)) }
}
