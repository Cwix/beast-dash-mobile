package com.margelo.nitro.app.bdchrome

import android.app.Activity
import android.content.ContextWrapper
import android.os.Build
import android.provider.Settings
import android.text.InputType
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.inputmethod.BaseInputConnection
import android.widget.EditText
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.core.callAndForget
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridViewSpec
import com.margelo.nitro.renderer.NativeView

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

    override fun caretToEnd() {
      val activity = (AndroidHost.context as ContextWrapper).baseContext as? Activity ?: return
      val editor = activity.currentFocus as? EditText ?: return
      editor.setSelection(editor.length())
    }

    override fun finishComposing(input: HybridViewSpec) {
      val editor = (input as? NativeView)?.nativeState?.view as? EditText ?: return
      BaseInputConnection.removeComposingSpans(editor.text)
    }

    override fun setMasked(input: HybridViewSpec, masked: Boolean) {
      val editor = (input as? NativeView)?.nativeState?.view as? EditText ?: return
      val start = editor.selectionStart
      val end = editor.selectionEnd
      editor.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
      editor.inputType = InputType.TYPE_CLASS_TEXT or
        if (masked) InputType.TYPE_TEXT_VARIATION_PASSWORD else InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
      if (start >= 0 && end >= 0) editor.setSelection(start, end)
    }

    override fun copiedFiles(): Promise<Array<CopiedFile>> = Promise.async { PastedFiles.fromClipboard() }

    override fun acceptPaste(input: HybridViewSpec, onFiles: Callback<(files: Array<CopiedFile>) -> Unit>) {
      val editor = (input as? NativeView)?.nativeState?.view as? EditText ?: return
      PastedFiles.attach(editor) { files -> onFiles.callAndForget(files) }
    }
  }
}
