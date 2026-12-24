package com.tonmoy007.pocketledger.files

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import java.io.File
import java.io.IOException

/** Copies a private file into the document the user just chose. */
internal object DocumentCopy {
  /** Only files in the app's own cache may be handed out, whatever path JavaScript sends. */
  fun requireInside(folder: File, path: String): File {
    val file = File(path).canonicalFile
    if (!file.toPath().startsWith(folder.canonicalFile.toPath()) || !file.isFile) {
      throw IOException("Not a file of this app")
    }
    return file
  }

  /** Returns the name the file ended up with: the user can change it, and Android numbers duplicates. */
  fun copy(resolver: ContentResolver, source: File, target: Uri): String? {
    // The user may pick a file that already exists. Only a document this save created is removed on failure.
    val isNew = query(resolver, target, OpenableColumns.SIZE)?.toLongOrNull() == 0L
    try {
      // "wt" cuts off what is left of a longer file being replaced; plain "w" does not on Android 10+.
      val output = resolver.openOutputStream(target, "wt") ?: throw IOException("The document cannot be written")
      val written = output.use { out -> source.inputStream().use { it.copyTo(out) } }
      if (written != source.length()) throw IOException("The document is incomplete")
    } catch (error: Exception) {
      if (isNew) runCatching { DocumentsContract.deleteDocument(resolver, target) }
      throw error
    }
    return query(resolver, target, OpenableColumns.DISPLAY_NAME)
  }

  private fun query(resolver: ContentResolver, uri: Uri, column: String): String? =
    runCatching {
      resolver.query(uri, arrayOf(column), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst() && !cursor.isNull(0)) cursor.getString(0) else null
      }
    }.getOrNull()
}
