package com.margelo.nitro.app.bdpush

import android.Manifest
import android.content.Context
import android.os.Build
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import java.lang.ref.WeakReference
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal object NotificationPermission {
  private var activity = WeakReference<ComponentActivity>(null)
  private var asking: CompletableDeferred<Unit>? = null

  fun attach(activity: ComponentActivity) {
    this.activity = WeakReference(activity)
    asking?.complete(Unit)
  }

  suspend fun ask(context: Context) = withContext(Dispatchers.Main) {
    val host = activity.get()
    if (Build.VERSION.SDK_INT < 33 || PushNotifications.allowed(context) || host == null) return@withContext
    val answer = CompletableDeferred<Unit>()
    asking = answer
    val contract = ActivityResultContracts.RequestPermission()
    val launcher: ActivityResultLauncher<String> =
      host.activityResultRegistry.register("bdpush.permission", contract) { answer.complete(Unit) }
    launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
    answer.await()
    launcher.unregister()
    asking = null
  }
}
