package com.margelo.nitro.app.bdmedia

import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.os.Build
import java.io.ByteArrayOutputStream
import kotlin.math.min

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
        video.getFrameAtTime(at, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
      }
      val jpeg = ByteArrayOutputStream()
      checkNotNull(frame) { "The video has no picture" }.compress(Bitmap.CompressFormat.JPEG, 80, jpeg)
      return jpeg.toByteArray() to length / 1000.0
    } finally {
      video.release()
    }
  }
}
