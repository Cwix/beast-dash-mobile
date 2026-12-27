package com.margelo.nitro.app.bdmedia

import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.os.Build
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

internal object VideoPosters {
  fun make(url: String, headers: Map<String, String>, edge: Int): Pair<ByteArray, Double> {
    val video = MediaMetadataRetriever()
    try {
      video.setDataSource(url, headers)
      val length = video.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0
      val at = min(1_000_000L, length * 100)
      val frame = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        video.getScaledFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, edge, edge)
      } else {
        video.getFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)?.let { full ->
          val scale = min(1.0, edge.toDouble() / max(full.width, full.height))
          Bitmap.createScaledBitmap(full, (full.width * scale).roundToInt().coerceAtLeast(1), (full.height * scale).roundToInt().coerceAtLeast(1), true)
        }
      }
      val jpeg = ByteArrayOutputStream()
      checkNotNull(frame) { "The video has no picture" }.compress(Bitmap.CompressFormat.JPEG, 80, jpeg)
      return jpeg.toByteArray() to length / 1000.0
    } finally {
      video.release()
    }
  }
}
