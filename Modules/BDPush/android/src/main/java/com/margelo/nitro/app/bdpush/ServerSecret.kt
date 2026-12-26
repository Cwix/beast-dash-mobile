package com.margelo.nitro.app.bdpush

import android.content.Context
import java.io.File
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONException
import org.json.JSONObject

internal class ServerSecret(val url: String, val token: String) {
  companion object {
    private const val FILE = "server.secret"
    private const val ALIAS = "beast.secrets"
    private const val IV_BYTES = 12
    private const val TAG_BITS = 128
    private val TOKEN = Regex("[A-Za-z0-9_-]{43}")

    fun read(context: Context): ServerSecret? = try {
      val sealed = File(context.noBackupFilesDir, FILE).readBytes()
      val key = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.getKey(ALIAS, null)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, sealed, 0, IV_BYTES))
      val saved = JSONObject(String(cipher.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES), Charsets.UTF_8))
      ServerSecret(saved.getString("url"), saved.getString("token")).takeIf { TOKEN.matches(it.token) }
    } catch (_: IOException) {
      null
    } catch (_: GeneralSecurityException) {
      null
    } catch (_: IllegalArgumentException) {
      null
    } catch (_: JSONException) {
      null
    }
  }
}
