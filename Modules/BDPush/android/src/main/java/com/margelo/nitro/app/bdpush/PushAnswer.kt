package com.margelo.nitro.app.bdpush

import org.json.JSONObject

internal class PushAnswer private constructor(val path: String, val body: JSONObject, private val text: String) {
  val isTooLong: Boolean
    get() = text.length > MAX_LENGTH

  companion object {
    const val ALLOW = "allow"
    const val DENY = "deny"
    const val REPLY = "reply"
    const val OPTION = "option."
    const val MAX_OPTIONS = 2
    private const val MAX_LENGTH = 2000

    fun from(push: PushPayload, action: String, typed: String?): PushAnswer? {
      val session = push.session ?: return null
      val since = push.since ?: return null
      val body = JSONObject().put("session", session).put("since", since)
      if (action == ALLOW || action == DENY) {
        if (push.kind != "permission") return null
        return PushAnswer("answer", body.put("choice", action), action)
      }
      val ask = push.ask ?: return null
      val answer = answer(ask, action, typed)?.takeIf { it.isNotEmpty() } ?: return null
      body.put("rid", ask.rid).put("decision", "allow").put("answers", JSONObject().put(ask.question, answer))
      return PushAnswer("hl-answer", body, answer)
    }

    private fun answer(ask: PushAsk, action: String, typed: String?): String? {
      if (action != REPLY) return action.removePrefix(OPTION).toIntOrNull()?.let(ask.options::getOrNull)
      val text = typed?.trim() ?: return null
      if (ask.options.size <= MAX_OPTIONS) return text
      return text.toIntOrNull()?.let { ask.options.getOrNull(it - 1) } ?: text
    }
  }
}
