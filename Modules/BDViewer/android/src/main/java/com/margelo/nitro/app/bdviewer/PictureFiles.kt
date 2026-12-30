package com.margelo.nitro.app.bdviewer

import android.content.ContentValues
import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteBuffer
import java.util.UUID
import kotlin.math.max

internal object PictureFiles {
  private const val MAX_EDGE = 4096

  fun load(url: String, headers: Map<String, String>): ByteArray? = runCatching {
    val link = URL(url).openConnection() as HttpURLConnection
    link.instanceFollowRedirects = false
    link.connectTimeout = 15_000
    link.readTimeout = 30_000
    for ((name, value) in headers) link.setRequestProperty(name, value)
    try {
      if (link.responseCode == 200) link.inputStream.use { it.readBytes() } else null
    } finally {
      link.disconnect()
    }
  }.getOrNull()

  fun decode(context: Context, bytes: ByteArray): Drawable? = runCatching {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      ImageDecoder.decodeDrawable(ImageDecoder.createSource(ByteBuffer.wrap(bytes))) { decoder, info, _ ->
        val edge = max(info.size.width, info.size.height)
        if (edge > MAX_EDGE) {
          decoder.setTargetSize(max(1, info.size.width * MAX_EDGE / edge), max(1, info.size.height * MAX_EDGE / edge))
        }
      }.also { if (it is AnimatedImageDrawable) it.start() }
    } else {
      val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
      var sample = 1
      while (max(size.outWidth, size.outHeight) / sample > MAX_EDGE) sample *= 2
      BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
        ?.let { BitmapDrawable(context.resources, it) }
    }
  }.getOrNull()

  fun mimeOf(name: String): String =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.').lowercase()) ?: "image/*"

  fun shared(context: Context, name: String, bytes: ByteArray): Uri {
    val file = File(context.cacheDir, "bd-media/${UUID.randomUUID()}/$name")
    file.parentFile?.mkdirs()
    file.writeBytes(bytes)
    return FileProvider.getUriForFile(context, "${context.packageName}.bdmedia", file)
  }

  @RequiresApi(Build.VERSION_CODES.Q)
  fun save(context: Context, name: String, bytes: ByteArray): Boolean = runCatching {
    val resolver = context.contentResolver
    val entry = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, name)
      put(MediaStore.Images.Media.MIME_TYPE, mimeOf(name))
      put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Beast")
    }
    val target = checkNotNull(resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, entry))
    checkNotNull(resolver.openOutputStream(target)).use { it.write(bytes) }
  }.isSuccess
}
