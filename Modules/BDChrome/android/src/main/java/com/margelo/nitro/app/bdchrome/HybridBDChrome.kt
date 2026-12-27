package com.margelo.nitro.app.bdchrome

import android.app.Activity
import android.content.ContextWrapper
import android.os.Build
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.widget.EditText
import com.margelo.nitro.renderer.AndroidHost

class HybridBDChrome : HybridBDChromeSpec() {
  companion object : HybridBDChromeSpec.Companion {
    override fun haptic(kind: HapticKind) {
      val activity = (AndroidHost.context as ContextWrapper).baseContext as? Activity ?: return
      val hasOutcomes = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
      val constant = when (kind) {
        HapticKind.LIGHT -> HapticFeedbackConstants.CONTEXT_CLICK
        HapticKind.MEDIUM -> HapticFeedbackConstants.LONG_PRESS
        HapticKind.SUCCESS -> if (hasOutcomes) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.CONTEXT_CLICK
        HapticKind.WARNING -> if (hasOutcomes) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
      }
      activity.window.decorView.performHapticFeedback(constant)
    }

    override fun osVersion(): Double = Build.VERSION.SDK_INT.toDouble()

    override fun reduceMotion(): Boolean =
      Settings.Global.getFloat(AndroidHost.context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f

    override fun reduceTransparency(): Boolean = false

    override fun fontScale(): Double = AndroidHost.context.resources.configuration.fontScale.toDouble()

    override fun setSwipeBack(enabled: Boolean) {}

    override fun caretToEnd() {
      val activity = (AndroidHost.context as ContextWrapper).baseContext as? Activity ?: return
      val editor = activity.currentFocus as? EditText ?: return
      editor.setSelection(editor.length())
    }
  }
}
