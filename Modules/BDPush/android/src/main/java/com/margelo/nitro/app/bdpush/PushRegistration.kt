package com.margelo.nitro.app.bdpush

import android.content.Context
import android.os.Build
import java.security.MessageDigest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.UnifiedPush
import org.unifiedpush.android.connector.data.PushEndpoint

internal object PushRegistration {
  private const val INSTANCE = "instance"
  private const val ENDPOINT = "endpoint"
  private const val GOOGLE = "https://fcm.googleapis.com/"
  private const val ENDPOINT_MILLIS = 45_000L
  private const val NO_PLAY = "This phone has no Google Play services, so notifications cannot arrive."
  private val VAPID = Regex("[A-Za-z0-9_-]{87}")

  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private val turn = Mutex()
  @Volatile private var waiting: CompletableDeferred<PushStatus>? = null

  suspend fun register(context: Context, ask: Boolean): PushStatus = withContext(Dispatchers.IO) {
    turn.withLock { subscribe(context, ask) }
  }

  suspend fun unregister(context: Context): PushStatus = withContext(Dispatchers.IO) {
    turn.withLock {
      val saved = saved(context)
      val instance = saved.getString(INSTANCE, null)
      val endpoint = saved.getString(ENDPOINT, null)
      saved.edit().clear().commit()
      PushNotifications.clearAll(context)
      val server = ServerSecret.read(context)
      val failure = if (server == null || endpoint == null) null else unsubscribe(context, server, endpoint)
      if (instance != null) UnifiedPush.unregister(context, instance)
      PushStatus(PushState.OFF, failure ?: "")
    }
  }

  fun isCurrent(context: Context, instance: String) = saved(context).getString(INSTANCE, null) == instance

  fun arrived(context: Context, endpoint: PushEndpoint, instance: String) {
    if (!isCurrent(context, instance) || endpoint.temporary) return
    scope.launch { finish(send(context, endpoint, instance)) }
  }

  fun refused(context: Context, reason: FailedReason, instance: String) {
    if (!isCurrent(context, instance)) return
    finish(
      when (reason) {
        FailedReason.ACTION_REQUIRED -> PushStatus(PushState.UNAVAILABLE, NO_PLAY)
        FailedReason.NETWORK -> failed("There is no network. Try again later.")
        else -> failed("Google did not accept the registration.")
      },
    )
  }

  fun dropped(context: Context, instance: String) {
    if (!isCurrent(context, instance)) return
    val saved = saved(context)
    val endpoint = saved.getString(ENDPOINT, null)
    saved.edit().clear().commit()
    val server = ServerSecret.read(context) ?: return
    if (endpoint != null) scope.launch { unsubscribe(context, server, endpoint) }
  }

  private suspend fun subscribe(context: Context, ask: Boolean): PushStatus {
    val server = ServerSecret.read(context) ?: return PushStatus(PushState.OFF, "Pair this phone first.")
    if (context.packageName !in UnifiedPush.getDistributors(context)) return PushStatus(PushState.UNAVAILABLE, NO_PLAY)
    if (ask) NotificationPermission.ask(context)
    if (!PushNotifications.allowed(context)) {
      return PushStatus(PushState.DENIED, "Notifications are turned off for this app in the phone settings.")
    }
    val reply = Dashboard(context, server).get("push/key") ?: return failed("The dashboard did not answer. Check the network.")
    if (reply.status != 200) return failed(reply.failure ?: "The dashboard gave no push key.")
    val key = (reply.json?.opt("key") as? String)?.takeIf(VAPID::matches) ?: return failed("The dashboard gave no push key.")
    val instance = instanceOf(server, key)
    val saved = saved(context)
    val old = saved.getString(INSTANCE, null)
    if (old != instance) {
      saved.edit().clear().putString(INSTANCE, instance).commit()
      if (old != null) UnifiedPush.unregister(context, old)
    }
    val answer = CompletableDeferred<PushStatus>()
    waiting = answer
    UnifiedPush.saveDistributor(context, context.packageName)
    UnifiedPush.register(context, instance, null, key)
    return withTimeoutOrNull(ENDPOINT_MILLIS) { answer.await() } ?: failed("Google did not give this phone a push address.")
  }

  private suspend fun send(context: Context, endpoint: PushEndpoint, instance: String): PushStatus {
    val keys = endpoint.pubKeySet
    if (keys == null || !endpoint.url.startsWith(GOOGLE)) return failed("The push address is not one the dashboard accepts.")
    val server = ServerSecret.read(context) ?: return PushStatus(PushState.OFF, "Pair this phone first.")
    val subscription = JSONObject()
      .put("endpoint", endpoint.url)
      .put("keys", JSONObject().put("p256dh", keys.pubKey).put("auth", keys.auth))
    val body = JSONObject().put("subscription", subscription).put("label", Build.MODEL)
    val failure = Dashboard(context, server).post("push-subscribe", body)
    if (failure != null) return failed(failure)
    if (!isCurrent(context, instance)) {
      unsubscribe(context, server, endpoint.url)
      return PushStatus(PushState.OFF, "")
    }
    val saved = saved(context)
    val old = saved.getString(ENDPOINT, null)
    saved.edit().putString(ENDPOINT, endpoint.url).commit()
    if (old != null && old != endpoint.url) unsubscribe(context, server, old)
    return PushStatus(PushState.ON, "")
  }

  private suspend fun unsubscribe(context: Context, server: ServerSecret, endpoint: String) =
    Dashboard(context, server).post("push-unsubscribe", JSONObject().put("endpoint", endpoint))

  private fun finish(status: PushStatus) {
    waiting?.complete(status)
    waiting = null
  }

  private fun failed(message: String) = PushStatus(PushState.FAILED, message)

  private fun saved(context: Context) = context.getSharedPreferences("bdpush", Context.MODE_PRIVATE)

  private fun instanceOf(server: ServerSecret, key: String): String {
    val hash = MessageDigest.getInstance("SHA-256").digest("${server.url}\n$key".toByteArray())
    return hash.take(8).joinToString("") { "%02x".format(it) }
  }
}
