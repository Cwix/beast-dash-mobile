package com.margelo.nitro.app.bdpush

import org.json.JSONException
import org.json.JSONObject

internal class PushAsk(val rid: String, val question: String, val options: List<String>)

internal class PushPayload(
  val json: String,
  val title: String,
  val body: String,
  val tag: String,
  val session: String?,
  val kind: String?,
  val since: Long?,
  val ask: PushAsk?,
) {
  val canAnswer: Boolean
    get() = session != null && since != null && (kind == "permission" || ask != null)

  fun sameRequest(other: PushPayload) =
    session == other.session && since == other.since && kind == other.kind && ask?.rid == other.ask?.rid

  companion object {
    private val SESSION = Regex("[\\w.-]{1,64}")

    fun parse(json: String): PushPayload? = try {
      val data = JSONObject(json)
      val session = data.text("session")?.takeIf { SESSION.matches(it) }
      PushPayload(
        json = json,
        title = data.text("title") ?: "Beast",
        body = data.text("body") ?: "",
        tag = data.text("tag") ?: session ?: "beast",
        session = session,
        kind = data.text("kind"),
        since = (data.opt("since") as? Number)?.takeIf { it is Long || it is Int }?.toLong(),
        ask = data.optJSONObject("ask")?.let(::ask),
      )
    } catch (_: JSONException) {
      null
    }

    private fun ask(data: JSONObject): PushAsk? {
      val rid = data.text("rid") ?: return null
      val question = data.text("question") ?: return null
      val list = data.optJSONArray("options")
      val options = (0 until (list?.length() ?: 0)).mapNotNull { list?.opt(it) as? String }
      return PushAsk(rid, question, options)
    }

    private fun JSONObject.text(name: String) = (opt(name) as? String)?.takeIf { it.isNotEmpty() }
  }
}
