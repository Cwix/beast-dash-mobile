package com.margelo.nitro.app.bdpush

import android.Manifest
import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull

internal object PushNotifications {
  const val EXTRA_PUSH = "bdpush.push"
  const val EXTRA_ACTION = "bdpush.action"
  const val ACTION_OPEN = "bdpush.OPEN"
  const val ACTION_ANSWER = "bdpush.ANSWER"
  private const val PUSH = 1
  private const val FAILURE = 2
  private const val ASKS = "asks"
  private const val UPDATES = "updates"
  private const val FAILURE_MILLIS = 10_000L
  private const val REPLIED_MILLIS = 1_000L
  private val askKinds = setOf("permission", "permission-open", "question", "secret")

  @Volatile var activeChat: String? = null

  fun allowed(context: Context): Boolean {
    val granted = Build.VERSION.SDK_INT < 33 ||
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
    return granted && manager(context).areNotificationsEnabled()
  }

  fun arrived(context: Context, push: PushPayload) {
    if (push.session != null && push.session == activeChat && onScreen()) return
    val shown = current(context, push.tag)
    if (shown?.since != null && push.since != null && shown.since > push.since) return
    show(context, push, quiet = false)
  }

  fun isCurrent(context: Context, push: PushPayload) = current(context, push.tag)?.sameRequest(push) == true

  fun show(context: Context, push: PushPayload, quiet: Boolean) {
    if (!allowed(context)) return
    val builder = base(context, if (push.kind in askKinds) ASKS else UPDATES, push)
      .setContentTitle(push.title)
      .setContentText(push.body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(text(push)))
      .setSilent(quiet)
    if (push.canAnswer) actions(context, push).forEach(builder::addAction)
    manager(context).notify(push.tag, PUSH, builder.build())
  }

  fun showFailure(context: Context, message: String, push: PushPayload?) {
    if (!allowed(context)) return
    val notification = base(context, ASKS, push)
      .setContentTitle("Answer not confirmed")
      .setContentText(message)
      .setStyle(NotificationCompat.BigTextStyle().bigText(message))
      .build()
    manager(context).notify(push?.tag, FAILURE, notification)
  }

  fun cancel(context: Context, push: PushPayload) {
    if (isCurrent(context, push)) manager(context).cancel(push.tag, PUSH)
  }

  // Android keeps a notification after a typed reply and ignores cancel until the app posts it again.
  suspend fun cancelReplied(context: Context, push: PushPayload) {
    if (!isCurrent(context, push)) return
    show(context, push, quiet = true)
    withTimeoutOrNull(REPLIED_MILLIS) {
      while (isCurrent(context, push)) {
        delay(100)
        cancel(context, push)
      }
    }
  }

  fun clear(context: Context, session: String) {
    val manager = manager(context)
    for (shown in manager.activeNotifications) {
      if (pushOf(shown)?.session != session) continue
      if (shown.id == FAILURE && System.currentTimeMillis() - shown.postTime < FAILURE_MILLIS) continue
      manager.cancel(shown.tag, shown.id)
    }
  }

  fun clearAll(context: Context) = manager(context).cancelAll()

  // Not exported, unlike the activity behind it, so another app cannot open a chat.
  fun openChat(context: Context) = ComponentName(context.packageName, "${context.packageName}.OpenChat")

  private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

  private fun current(context: Context, tag: String) =
    manager(context).activeNotifications.firstOrNull { it.id == PUSH && it.tag == tag }?.let(::pushOf)

  private fun pushOf(shown: StatusBarNotification) =
    shown.notification.extras.getString(EXTRA_PUSH)?.let(PushPayload::parse)

  private fun onScreen(): Boolean {
    val state = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(state)
    return state.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }

  private fun base(context: Context, channel: String, push: PushPayload?): NotificationCompat.Builder {
    channels(context)
    val hidden = NotificationCompat.Builder(context, channel)
      .setSmallIcon(icon(context))
      .setContentTitle("Beast")
      .setContentText("Open the app")
      .build()
    return NotificationCompat.Builder(context, channel)
      .setSmallIcon(icon(context))
      .setCategory(if (channel == ASKS) Notification.CATEGORY_MESSAGE else Notification.CATEGORY_STATUS)
      .setPriority(if (channel == ASKS) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(hidden)
      .setAutoCancel(true)
      .setContentIntent(openIntent(context, push))
      .addExtras(Bundle().apply { putString(EXTRA_PUSH, push?.json) })
  }

  private fun channels(context: Context) {
    val asks = NotificationChannel(ASKS, "Questions and permissions", NotificationManager.IMPORTANCE_HIGH)
    val updates = NotificationChannel(UPDATES, "Finished work and problems", NotificationManager.IMPORTANCE_DEFAULT)
    for (channel in listOf(asks, updates)) channel.lockscreenVisibility = Notification.VISIBILITY_PRIVATE
    manager(context).createNotificationChannels(listOf(asks, updates))
  }

  private fun icon(context: Context): Int {
    val own = context.resources.getIdentifier("ic_stat_beast", "drawable", context.packageName)
    return if (own != 0) own else android.R.drawable.stat_notify_chat
  }

  private fun text(push: PushPayload): String {
    val options = push.ask?.options ?: return push.body
    if (options.size <= PushAnswer.MAX_OPTIONS) return push.body
    return (listOf(push.body) + options.mapIndexed { index, option -> "${index + 1}. $option" }).joinToString("\n")
  }

  private fun actions(context: Context, push: PushPayload): List<NotificationCompat.Action> {
    val ask = push.ask
    if (push.kind == "permission" || ask == null) {
      return listOf(button(context, push, PushAnswer.ALLOW, "Allow"), button(context, push, PushAnswer.DENY, "Deny"))
    }
    val options = ask.options.take(PushAnswer.MAX_OPTIONS).mapIndexed { index, option ->
      button(context, push, "${PushAnswer.OPTION}$index", option)
    }
    val reply = NotificationCompat.Action.Builder(0, "Reply", answerIntent(context, push, PushAnswer.REPLY, PendingIntent.FLAG_MUTABLE))
      .addRemoteInput(RemoteInput.Builder(PushAnswer.REPLY).setLabel("Your answer").build())
      .setAuthenticationRequired(true)
      .setAllowGeneratedReplies(false)
      .build()
    return options + reply
  }

  private fun button(context: Context, push: PushPayload, action: String, title: String) =
    NotificationCompat.Action.Builder(0, title, answerIntent(context, push, action, PendingIntent.FLAG_IMMUTABLE))
      .setAuthenticationRequired(true)
      .build()

  private fun answerIntent(context: Context, push: PushPayload, action: String, mutability: Int): PendingIntent {
    val intent = Intent(context, AnswerReceiver::class.java)
      .setAction(ACTION_ANSWER)
      .setData(address("answer", push, action))
      .putExtra(EXTRA_PUSH, push.json)
      .putExtra(EXTRA_ACTION, action)
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_ONE_SHOT or mutability
    return PendingIntent.getBroadcast(context, 0, intent, flags)
  }

  private fun openIntent(context: Context, push: PushPayload?): PendingIntent {
    val intent = Intent(ACTION_OPEN)
      .setComponent(openChat(context))
      .setData(address("open", push, ""))
      .putExtra(EXTRA_PUSH, push?.json ?: "{}")
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun address(use: String, push: PushPayload?, action: String): Uri =
    Uri.Builder().scheme("bdpush").authority(use)
      .appendQueryParameter("tag", push?.tag)
      .appendQueryParameter("since", push?.since?.toString())
      .appendQueryParameter("rid", push?.ask?.rid)
      .appendQueryParameter("action", action)
      .build()
}
