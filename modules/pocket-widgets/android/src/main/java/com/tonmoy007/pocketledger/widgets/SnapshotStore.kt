package com.tonmoy007.pocketledger.widgets

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The widgets' text in one file, encrypted with AES-GCM under a key that never leaves the Android
 * Keystore (D-199). There is no plain-text fallback: what cannot be encrypted is not stored, and
 * what cannot be read counts as missing. Nothing here is logged.
 */
internal object SnapshotStore {
  private const val KEYSTORE = "AndroidKeyStore"
  private const val KEY_ALIAS = "pocketledger.widgets.v1"
  private const val TRANSFORMATION = "AES/GCM/NoPadding"
  private const val IV_BYTES = 12
  private const val TAG_BITS = 128

  /** Where the key comes from. Replaced in tests, which have no Android Keystore. */
  internal var keySource: () -> SecretKey = ::keystoreKey

  private fun file(context: Context) = AtomicFile(File(context.noBackupFilesDir, "widgets.bin"))

  @Synchronized
  fun write(context: Context, json: String) {
    val target = file(context)
    try {
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.ENCRYPT_MODE, keySource())
      check(cipher.iv.size == IV_BYTES)
      val sealed = cipher.iv + cipher.doFinal(json.toByteArray(Charsets.UTF_8))
      val stream = target.startWrite()
      try {
        stream.write(sealed)
        target.finishWrite(stream)
      } catch (error: Exception) {
        target.failWrite(stream)
        throw error
      }
    } catch (error: Exception) {
      // An older text must not stay behind and pass for the current one.
      target.delete()
      throw error
    }
  }

  @Synchronized
  fun read(context: Context): String? =
    try {
      val sealed = file(context).readFully()
      val cipher = Cipher.getInstance(TRANSFORMATION)
      cipher.init(Cipher.DECRYPT_MODE, keySource(), GCMParameterSpec(TAG_BITS, sealed, 0, IV_BYTES))
      String(cipher.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES), Charsets.UTF_8)
    } catch (_: Exception) {
      null
    }

  @Synchronized
  fun clear(context: Context) = file(context).delete()

  private fun keystoreKey(): SecretKey {
    val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
    (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    val spec = KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).run {
      init(spec)
      generateKey()
    }
  }
}
