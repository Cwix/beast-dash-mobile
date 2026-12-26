package com.milanblaz.beastdash

import android.os.Bundle
import androidx.appcompat.app.AppCompatDelegate
import com.margelo.nitroui.runtime.NitroActivity

class MainActivity : NitroActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    AppCompatDelegate.setDefaultNightMode(AppCompatDelegate.MODE_NIGHT_YES)
    super.onCreate(savedInstanceState)
  }
}
