package com.margelo.nitro.app.bdchrome

import android.content.ClipData
import android.content.ClipboardManager
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import android.widget.EditText
import androidx.core.view.ViewCompat
import com.margelo.nitro.renderer.AndroidHost
import java.io.File
import java.util.UUID
import kotlin.concurrent.thread

internal object PastedFiles {
  private val FILE_TYPES = arrayOf("image/*", "video/*", "audio/*", "application/*", "text/*")

  private val context get() = AndroidHost.context.applicationContext

  fun fromClipboard(): Array<CopiedFile> {
    val clip = context.getSystemService(ClipboardManager::class.java).primaryClip
    val uris = clip?.let(::urisOf).orEmpty()
    check(uris.isNotEmpty()) { "Copy a picture or a file first" }
    return copyAll(uris)
  }

  fun attach(editor: EditText, onFiles: (Array<CopiedFile>) -> Unit) {
    ViewCompat.setOnReceiveContentListener(editor, FILE_TYPES) { _, payload ->
      val split = payload.partition { it.uri?.scheme == "content" }
      split.first?.let { files ->
        thread { onFiles(copyAll(urisOf(files.clip))) }
      }
      split.second
    }
  }

  private fun urisOf(clip: ClipData): List<Uri> =
    (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }.filter { it.scheme == "content" }

  private fun copyAll(uris: List<Uri>): Array<CopiedFile> = uris.map { uri -> runCatching { copy(uri) }.getOrDefault(CopiedFile(uri = "", name = "")) }.toTypedArray()

  private fun copy(uri: Uri): CopiedFile {
    val name = nameOf(uri)
    val file = File(context.cacheDir, "bd-paste/${UUID.randomUUID()}/$name").apply { parentFile?.mkdirs() }
    requireNotNull(context.contentResolver.openInputStream(uri)) { "$name could not be read" }.use { input ->
      file.outputStream().use { input.copyTo(it) }
    }
    return CopiedFile(uri = Uri.fromFile(file).toString(), name = name)
  }

  private fun nameOf(uri: Uri): String {
    val shown = context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) cursor.getString(0) else null
    }
    val name = (shown ?: uri.lastPathSegment ?: "pasted").replace('/', '-')
    val types = MimeTypeMap.getSingleton()
    val extension = types.getExtensionFromMimeType(context.contentResolver.getType(uri))
    val known = types.hasExtension(name.substringAfterLast('.', "").lowercase())
    return if (known || extension == null) name else "$name.$extension"
  }
}
