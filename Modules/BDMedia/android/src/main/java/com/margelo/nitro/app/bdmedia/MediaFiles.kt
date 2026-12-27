package com.margelo.nitro.app.bdmedia

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.exifinterface.media.ExifInterface
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.util.UUID
import kotlin.math.max
import kotlin.math.roundToInt

internal object MediaFiles {
  private const val MAX_EDGE = 1568
  private const val QUALITY = 88
  private val SHRUNK = setOf("image/jpeg", "image/png", "image/webp", "image/heic", "image/heif")

  private val context get() = AndroidHost.context.applicationContext

  fun file(uri: String): File = File(requireNotNull(Uri.parse(uri).path) { "Not a file: $uri" })

  fun discard(uri: String) {
    val file = file(uri)
    val parent = file.parentFile
    if (parent?.parentFile?.name == "bd-media") parent.deleteRecursively() else file.delete()
  }

  fun keepAll(uris: List<Uri>): Array<PickedFile> = uris.map { keep(it, nameOf(it)) }.toTypedArray()

  fun keep(source: Uri, name: String): PickedFile {
    val directory = File(context.cacheDir, "bd-media/${UUID.randomUUID()}").apply { mkdirs() }
    val extension = name.substringAfterLast('.', "").lowercase()
    val mime = context.contentResolver.getType(source)
      ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)
      ?: "application/octet-stream"
    val original = File(directory, name)
    requireNotNull(context.contentResolver.openInputStream(source)) { "$name could not be read" }.use { input ->
      original.outputStream().use { input.copyTo(it) }
    }
    if (mime !in SHRUNK) return picked(original, mime)
    val jpegName = "${name.substringBeforeLast('.')}.jpg"
    val temporary = File(directory, "shrunk.tmp")
    shrink(original, temporary)
    original.delete()
    val jpeg = File(directory, jpegName)
    check(temporary.renameTo(jpeg)) { "The image could not be written" }
    return picked(jpeg, "image/jpeg")
  }

  private fun picked(file: File, mime: String) =
    PickedFile(uri = Uri.fromFile(file).toString(), name = file.name, size = file.length().toDouble(), mime = mime)

  private fun nameOf(uri: Uri): String {
    val name = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) cursor.getString(0) else null
    }
    return (name ?: uri.lastPathSegment ?: "file").replace('/', '-')
  }

  private fun shrink(source: File, destination: File) {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(source.path, bounds)
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_EDGE) sample *= 2
    val decoded = requireNotNull(
      BitmapFactory.decodeFile(source.path, BitmapFactory.Options().apply { inSampleSize = sample }),
    ) { "${source.name} could not be read as an image" }
    val exif = ExifInterface(source)
    val scale = minOf(1f, MAX_EDGE.toFloat() / max(decoded.width, decoded.height))
    val scaled = Bitmap.createScaledBitmap(
      decoded, (decoded.width * scale).roundToInt(), (decoded.height * scale).roundToInt(), true,
    )
    val matrix = Matrix().apply {
      if (exif.isFlipped) postScale(-1f, 1f)
      postRotate(exif.rotationDegrees.toFloat())
    }
    val upright = Bitmap.createBitmap(scaled, 0, 0, scaled.width, scaled.height, matrix, true)
    val opaque = Bitmap.createBitmap(upright.width, upright.height, Bitmap.Config.ARGB_8888)
    Canvas(opaque).apply {
      drawColor(Color.WHITE)
      drawBitmap(upright, 0f, 0f, null)
    }
    destination.outputStream().use { check(opaque.compress(Bitmap.CompressFormat.JPEG, QUALITY, it)) }
  }
}
