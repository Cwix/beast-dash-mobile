package com.margelo.nitro.app.bdmedia

import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.margelo.nitro.renderer.AndroidHost
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

internal object CodeScanner {
  suspend fun scan(): String? = withContext(Dispatchers.Main) {
    val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build()
    suspendCancellableCoroutine { continuation ->
      GmsBarcodeScanning.getClient(AndroidHost.activity, options).startScan()
        .addOnSuccessListener { continuation.resume(it.rawValue) }
        .addOnCanceledListener { continuation.resume(null) }
        .addOnFailureListener { continuation.resumeWithException(it) }
    }
  }
}
