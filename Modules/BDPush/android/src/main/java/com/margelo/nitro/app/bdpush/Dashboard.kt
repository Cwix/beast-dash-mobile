package com.margelo.nitro.app.bdpush

import android.content.Context
import android.content.pm.ApplicationInfo
import java.io.IOException
import java.net.HttpURLConnection
import java.net.MalformedURLException
import java.net.URL
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONException
import org.json.JSONObject

internal class DashboardReply(val status: Int, val json: JSONObject?) {
  val failure: String?
    get() = when {
      status == 401 -> "This phone is not paired any more. Pair it again."
      status == 200 && json?.opt("ok") == true -> null
      else -> (json?.opt("error") as? String) ?: "The dashboard did not accept it ($status)."
    }
}

internal class Dashboard(private val context: Context, private val server: ServerSecret) {
  suspend fun get(path: String): DashboardReply? = call("GET", path, null, SLOW_MILLIS)

  suspend fun post(path: String, body: JSONObject, millis: Long = SLOW_MILLIS): String? {
    val reply = call("POST", path, body, millis) ?: return "The dashboard did not confirm it. Check the network."
    return reply.failure
  }

  private suspend fun call(method: String, path: String, body: JSONObject?, millis: Long): DashboardReply? {
    val url = address(path) ?: return null
    val connection = url.openConnection() as HttpURLConnection
    val reply = scope.async { exchange(connection, method, body, millis.toInt()) }
    return withTimeoutOrNull(millis) { reply.await() } ?: run {
      scope.async { connection.disconnect() }
      null
    }
  }

  private fun address(path: String): URL? {
    val base = try {
      URL(server.url)
    } catch (_: MalformedURLException) {
      return null
    }
    val debuggable = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
    val allowed = base.protocol == "https" || (debuggable && base.protocol == "http")
    if (!allowed || base.host.isEmpty() || base.userInfo != null) return null
    return URL(base.protocol, base.host, base.port, "/api/$path")
  }

  private fun exchange(connection: HttpURLConnection, method: String, body: JSONObject?, millis: Int): DashboardReply? = try {
    connection.requestMethod = method
    connection.connectTimeout = millis
    connection.readTimeout = millis
    connection.instanceFollowRedirects = false
    connection.useCaches = false
    connection.setRequestProperty("authorization", "Bearer ${server.token}")
    if (body != null) {
      val bytes = body.toString().toByteArray()
      connection.doOutput = true
      connection.setRequestProperty("content-type", "application/json")
      connection.setFixedLengthStreamingMode(bytes.size)
      connection.outputStream.use { it.write(bytes) }
    }
    val status = connection.responseCode
    val stream = if (status < 400) connection.inputStream else connection.errorStream
    DashboardReply(status, stream?.use { parse(it.readBytes()) })
  } catch (_: IOException) {
    null
  } finally {
    connection.disconnect()
  }

  private fun parse(bytes: ByteArray): JSONObject? = try {
    JSONObject(String(bytes, Charsets.UTF_8))
  } catch (_: JSONException) {
    null
  }

  companion object {
    private const val SLOW_MILLIS = 15_000L
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  }
}
