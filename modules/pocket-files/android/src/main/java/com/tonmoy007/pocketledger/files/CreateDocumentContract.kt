package com.tonmoy007.pocketledger.files

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import java.io.Serializable

internal data class CreateDocumentInput(val name: String, val mimeType: String) : Serializable

/** Android's own "save as" screen. The result is null when the user goes back without saving. */
internal class CreateDocumentContract : AppContextActivityResultContract<CreateDocumentInput, Uri?> {
  override fun createIntent(context: Context, input: CreateDocumentInput): Intent =
    Intent(Intent.ACTION_CREATE_DOCUMENT)
      .addCategory(Intent.CATEGORY_OPENABLE)
      .setType(input.mimeType)
      .putExtra(Intent.EXTRA_TITLE, input.name)

  override fun parseResult(input: CreateDocumentInput, resultCode: Int, intent: Intent?): Uri? =
    if (resultCode == Activity.RESULT_OK) intent?.data else null
}
