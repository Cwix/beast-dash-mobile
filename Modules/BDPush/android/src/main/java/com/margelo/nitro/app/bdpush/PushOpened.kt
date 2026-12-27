package com.margelo.nitro.app.bdpush

import android.content.Context
import android.content.Intent
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.RuntimeResources
import com.margelo.nitro.core.callOnUI

internal object PushOpened {
  private class Listener(val callback: Callback<() -> Unit>) : AutoCloseable {
    override fun close() {
      listeners.remove(this)
    }
  }

  private val listeners = mutableSetOf<Listener>()
  private var opened: String? = null

  fun receive(context: Context, intent: Intent) {
    if (intent.component != PushNotifications.openChat(context)) return
    if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    val push = intent.getStringExtra(PushNotifications.EXTRA_PUSH) ?: return
    intent.removeExtra(PushNotifications.EXTRA_PUSH)
    opened = push
    for (listener in listeners.toList()) listener.callback.callOnUI()
  }

  fun take(): String? {
    val push = opened
    opened = null
    return push
  }

  fun listen(callback: Callback<() -> Unit>): () -> Unit {
    val listener = Listener(callback)
    RuntimeResources.register(listener)
    listeners.add(listener)
    return {
      RuntimeResources.unregister(listener)
      listener.close()
    }
  }
}
