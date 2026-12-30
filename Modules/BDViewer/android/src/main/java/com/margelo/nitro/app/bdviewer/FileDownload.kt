package com.margelo.nitro.app.bdviewer

import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

internal class FileDownload(
  private val url: String,
  private val headers: Map<String, String>,
  private val name: String,
  private val onProgress: (Double) -> Unit,
) {
  private val mime =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"

  @RequiresApi(Build.VERSION_CODES.Q)
  fun keep(context: Context) {
    val resolver = context.contentResolver
    val entry = ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, name)
      put(MediaStore.Downloads.MIME_TYPE, mime)
      put(MediaStore.Downloads.IS_PENDING, 1)
    }
    val target = checkNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, entry))
    try {
      checkNotNull(resolver.openOutputStream(target)).use { fetch(it) }
      resolver.update(target, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
    } catch (error: Throwable) {
      resolver.delete(target, null, null)
      throw error
    }
  }

  fun share(context: Context): Intent {
    val link = cached(context)
    val send = Intent(Intent.ACTION_SEND)
      .setType(mime)
      .putExtra(Intent.EXTRA_STREAM, link)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    send.clipData = ClipData.newUri(context.contentResolver, name, link)
    return Intent.createChooser(send, null)
  }

  fun cached(context: Context): Uri {
    val file = File(context.cacheDir, "bd-media/${UUID.randomUUID()}/$name")
    file.parentFile?.mkdirs()
    try {
      file.outputStream().use { fetch(it) }
    } catch (error: Throwable) {
      file.delete()
      throw error
    }
    return FileProvider.getUriForFile(context, "${context.packageName}.bdmedia", file)
  }

  private fun fetch(output: OutputStream) {
    val open = URL(url).openConnection() as HttpURLConnection
    try {
      open.instanceFollowRedirects = false
      open.connectTimeout = 15_000
      open.readTimeout = 60_000
      headers.forEach { (name, value) -> open.setRequestProperty(name, value) }
      if (open.responseCode != 200) throw IOException("The server answered ${open.responseCode}")
      val total = open.contentLengthLong
      open.inputStream.use { input ->
        val buffer = ByteArray(64 * 1024)
        var received = 0L
        var reported = 0L
        while (true) {
          val count = input.read(buffer)
          if (count < 0) break
          output.write(buffer, 0, count)
          received += count
          val now = System.currentTimeMillis()
          if (total > 0 && now - reported >= 100) {
            reported = now
            onProgress(received.toDouble() / total)
          }
        }
      }
    } finally {
      open.disconnect()
    }
  }
}
