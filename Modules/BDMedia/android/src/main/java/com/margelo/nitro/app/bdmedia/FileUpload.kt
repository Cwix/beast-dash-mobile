package com.margelo.nitro.app.bdmedia

import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

internal class FileUpload {
  @Volatile private var cancelled = false
  @Volatile private var connection: HttpURLConnection? = null

  fun cancel() {
    cancelled = true
    connection?.disconnect()
  }

  fun run(file: File, url: String, headers: Map<String, String>, onProgress: (Double, Double) -> Unit): UploadResult {
    val total = file.length()
    val open = URL(url).openConnection() as HttpURLConnection
    connection = open
    try {
      if (cancelled) throw IOException("Cancelled")
      open.requestMethod = "POST"
      open.doOutput = true
      open.instanceFollowRedirects = false
      open.connectTimeout = 15_000
      open.readTimeout = 180_000
      headers.forEach { (name, value) -> open.setRequestProperty(name, value) }
      open.setFixedLengthStreamingMode(total)
      file.inputStream().use { input ->
        open.outputStream.use { output ->
          val buffer = ByteArray(64 * 1024)
          var sent = 0L
          var reported = 0L
          while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            if (cancelled) throw IOException("Cancelled")
            output.write(buffer, 0, count)
            sent += count
            val now = System.currentTimeMillis()
            if (now - reported >= 100 || sent == total) {
              reported = now
              onProgress(sent.toDouble(), total.toDouble())
            }
          }
        }
      }
      val status = open.responseCode
      val body = (if (status < 400) open.inputStream else open.errorStream)?.use { it.readBytes().decodeToString() }
      return UploadResult(status = status.toDouble(), body = body.orEmpty())
    } finally {
      open.disconnect()
    }
  }
}

internal class UploadRegistry {
  private val uploads = ConcurrentHashMap<String, FileUpload>()

  fun add(id: String) = FileUpload().also { uploads[id] = it }

  fun remove(id: String) {
    uploads.remove(id)
  }

  fun cancel(id: String) {
    uploads[id]?.cancel()
  }
}
