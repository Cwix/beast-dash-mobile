package com.margelo.nitro.app.bdpush

import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer

object PushModule : NitroActivityInitializer {
  override fun onCreate(activity: NitroActivity) {
    NotificationPermission.attach(activity)
    PushOpened.receive(activity, activity.intent)
    activity.addOnNewIntentListener { PushOpened.receive(activity, it) }
  }
}
