package com.margelo.nitro.app.bdpush

import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

class BeastPushService : PushService() {
  override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
    PushRegistration.arrived(applicationContext, endpoint, instance)
  }

  override fun onMessage(message: PushMessage, instance: String) {
    if (!message.decrypted || !PushRegistration.isCurrent(applicationContext, instance)) return
    val push = PushPayload.parse(String(message.content, Charsets.UTF_8)) ?: return
    PushNotifications.arrived(applicationContext, push)
  }

  override fun onRegistrationFailed(reason: FailedReason, instance: String) {
    PushRegistration.refused(applicationContext, reason, instance)
  }

  override fun onUnregistered(instance: String) {
    PushRegistration.dropped(applicationContext, instance)
  }
}
