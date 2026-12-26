package com.margelo.nitro.app.bdpush

import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

class HybridBDPush : HybridBDPushSpec() {
  private val context = AndroidHost.context.applicationContext

  override fun registerPhone(ask: Boolean): Promise<PushStatus> = Promise.async { PushRegistration.register(context, ask) }

  override fun unregisterPhone(): Promise<PushStatus> = Promise.async { PushRegistration.unregister(context) }

  override fun takeOpened(): String? = PushOpened.take()

  override fun addOnOpenedListener(listener: Callback<() -> Unit>): ListenerSubscription {
    val remove = PushOpened.listen(listener)
    return ListenerSubscription(Callback.native { remove() })
  }

  override fun setActiveChat(session: String?) {
    PushNotifications.activeChat = session
  }

  override fun clear(session: String) = PushNotifications.clear(context, session)

  companion object : HybridBDPushSpec.Companion {
    override fun constructor() = HybridBDPush()
  }
}
