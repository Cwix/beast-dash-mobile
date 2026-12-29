package com.milanblaz.beastdash

import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.graphics.Color
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatDelegate
import androidx.lifecycle.Lifecycle
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.install.model.UpdateAvailability
import com.margelo.nitroui.runtime.NitroActivity

class MainActivity : NitroActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    AppCompatDelegate.setDefaultNightMode(AppCompatDelegate.MODE_NIGHT_YES)
    super.onCreate(savedInstanceState)
    val bars = SystemBarStyle.dark(Color.TRANSPARENT)
    enableEdgeToEdge(bars, bars)
  }

  private val updates by lazy { AppUpdateManagerFactory.create(this) }
  private var updateDialog: AlertDialog? = null

  override fun onResume() {
    super.onResume()
    if (updateDialog?.isShowing == true) return
    updates.appUpdateInfo.addOnSuccessListener(this) { info ->
      if (isFinishing || lifecycle.currentState != Lifecycle.State.RESUMED) return@addOnSuccessListener
      if (info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE) return@addOnSuccessListener
      val preferences = getSharedPreferences("updates", MODE_PRIVATE)
      val version = info.availableVersionCode()
      if (version == postponed || preferences.getInt("dismissed", 0) == version || updateDialog?.isShowing == true) return@addOnSuccessListener

      updateDialog = AlertDialog.Builder(this)
        .setTitle("Update available")
        .setMessage("A new version of Beast is available on Google Play.")
        .setPositiveButton("Open Google Play") { _, _ ->
          val uri = Uri.parse("https://play.google.com/store/apps/details?id=$packageName")
          try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).setPackage("com.android.vending"))
          } catch (_: ActivityNotFoundException) {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
          }
        }
        .setNegativeButton("Skip this version") { _, _ ->
          preferences.edit().putInt("dismissed", version).apply()
        }
        .setNeutralButton("Later", null)
        .setOnDismissListener { if (!isChangingConfigurations) postponed = version }
        .show()
    }
  }

  override fun onDestroy() {
    updateDialog?.dismiss()
    super.onDestroy()
  }

  // NitroUI crashes when a new Activity starts before the finished one is destroyed.
  override fun finishAfterTransition() {
    if (!moveTaskToBack(true)) super.finishAfterTransition()
  }

  private companion object {
    var postponed = 0
  }
}
