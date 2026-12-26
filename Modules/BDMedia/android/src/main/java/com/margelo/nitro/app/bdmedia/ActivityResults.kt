package com.margelo.nitro.app.bdmedia

import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContract
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.renderer.ActivityAttachment
import com.margelo.nitro.renderer.AndroidHost
import java.util.UUID
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

internal object ActivityResults {
  private var pending: ActivityAttachment? = null

  suspend fun <I, O> launch(contract: ActivityResultContract<I, O>, input: I): O = withContext(Dispatchers.Main) {
    check(pending == null) { "Another picker is open" }
    suspendCancellableCoroutine { continuation ->
      val key = "bd_media_${UUID.randomUUID()}"
      var launcher: ActivityResultLauncher<I>? = null
      var done = false
      val attachment = object : ActivityAttachment {
        override fun onActivityAttached(activity: FragmentActivity) {
          if (done) return
          launcher = activity.activityResultRegistry.register(key, contract) { result ->
            done = true
            pending = null
            launcher?.unregister()
            continuation.resume(result)
          }
        }

        override fun onActivityDetached() = Unit
      }
      pending = attachment
      AndroidHost.register(attachment)
      attachment.onActivityAttached(AndroidHost.activity)
      try {
        checkNotNull(launcher).launch(input)
      } catch (error: Exception) {
        done = true
        pending = null
        launcher?.unregister()
        throw error
      }
    }
  }
}
