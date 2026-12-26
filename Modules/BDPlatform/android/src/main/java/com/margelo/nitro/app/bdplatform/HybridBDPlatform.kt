package com.margelo.nitro.app.bdplatform

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Handler
import android.os.Looper
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import java.util.UUID

class HybridBDPlatform : HybridBDPlatformSpec() {
  override fun readSecret(key: String): Promise<String?> = Promise.parallel { SecretFiles.read(key) }

  override fun writeSecret(key: String, value: String?): Promise<Unit> = Promise.parallel {
    if (value == null) SecretFiles.remove(key) else SecretFiles.write(key, value)
  }

  override fun copyText(text: String) {
    Handler(Looper.getMainLooper()).post {
      val clipboard = AndroidHost.context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      clipboard.setPrimaryClip(ClipData.newPlainText("Beast", text))
    }
  }

  override fun randomId(): String = UUID.randomUUID().toString()

  companion object : HybridBDPlatformSpec.Companion {
    override fun constructor() = HybridBDPlatform()
  }
}
