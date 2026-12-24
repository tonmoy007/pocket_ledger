package com.tonmoy007.pocketledger.files

import android.content.Context
import android.net.Uri
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The message carries no path, name or cause: it can reach a log. */
internal class SaveFailedException : CodedException("ERR_SAVE_FAILED", "The file could not be saved", null)

/** "Save to phone"; the JavaScript side is `src/services/document-saver.ts`. */
class PocketFilesModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private lateinit var createDocument: AppContextActivityResultLauncher<CreateDocumentInput, Uri?>

  override fun definition() = ModuleDefinition {
    Name("PocketFiles")

    RegisterActivityContracts {
      createDocument = registerForActivityResult(CreateDocumentContract())
    }

    /** Resolves to `{ name }` once every byte is written, or to null when the user cancelled. */
    AsyncFunction("saveCopy") Coroutine { path: String, name: String, mimeType: String ->
      try {
        val source = DocumentCopy.requireInside(context.cacheDir, path)
        val target = createDocument.launch(CreateDocumentInput(name, mimeType)) ?: return@Coroutine null
        val saved = withContext(Dispatchers.IO) { DocumentCopy.copy(context.contentResolver, source, target) }
        mapOf("name" to (saved ?: name))
      } catch (error: Exception) {
        if (error is CancellationException) throw error
        throw SaveFailedException()
      }
    }
  }
}
