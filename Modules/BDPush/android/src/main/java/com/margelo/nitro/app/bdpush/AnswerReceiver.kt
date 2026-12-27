package com.margelo.nitro.app.bdpush

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.RemoteInput
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class AnswerReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != PushNotifications.ACTION_ANSWER) return
    val app = context.applicationContext
    val pending = goAsync()
    scope.launch {
      try {
        answer(app, intent)
      } finally {
        pending.finish()
      }
    }
  }

  private suspend fun answer(context: Context, intent: Intent) {
    val push = intent.getStringExtra(PushNotifications.EXTRA_PUSH)?.let(PushPayload::parse)
    val action = intent.getStringExtra(PushNotifications.EXTRA_ACTION)
    if (push == null || action == null) return PushNotifications.showFailure(context, NOTHING, push)
    if (!unlocked(context)) {
      return refuse(context, push, "Unlock the phone to answer.")
    }
    val typed = RemoteInput.getResultsFromIntent(intent)?.getCharSequence(PushAnswer.REPLY)?.toString()
    val answer = PushAnswer.from(push, action, typed) ?: return refuse(context, push, NOTHING)
    if (answer.isTooLong) return refuse(context, push, "The answer is too long for a notification. Open the chat to answer.")
    val server = ServerSecret.read(context) ?: return refuse(context, push, "This phone is not paired. Open the app to pair it.")
    PushNotifications.cancel(context, push)
    val failure = Dashboard(context, server).post(answer.path, answer.body, ANSWER_MILLIS)
    if (typed != null) PushNotifications.cancelReplied(context, push)
    if (failure != null) PushNotifications.showFailure(context, failure, push)
  }

  // Android sends the action as soon as the PIN is right, a moment before isDeviceLocked turns false.
  private suspend fun unlocked(context: Context): Boolean {
    val keyguard = context.getSystemService(KeyguardManager::class.java)
    return withTimeoutOrNull(UNLOCK_MILLIS) {
      while (keyguard.isDeviceLocked) delay(50)
      true
    } ?: false
  }

  private fun refuse(context: Context, push: PushPayload, message: String) {
    if (PushNotifications.isCurrent(context, push)) PushNotifications.show(context, push, quiet = true)
    PushNotifications.showFailure(context, message, push)
  }

  private companion object {
    const val ANSWER_MILLIS = 8_000L
    const val UNLOCK_MILLIS = 2_000L
    const val NOTHING = "There was nothing to send. Open the chat to answer."
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  }
}
