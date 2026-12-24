package com.tonmoy007.pocketledger.files

import android.app.Activity
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Intent
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

private const val AUTHORITY = "com.tonmoy007.pocketledger.files.test"

/** Stands in for the phone's Files app: one document backed by a plain file. */
class FakeDocuments : ContentProvider() {
  companion object {
    lateinit var file: File
    var refuse = false
    var deleted = false
    var mode = ""
  }

  override fun onCreate() = true

  override fun query(uri: Uri, projection: Array<String>?, selection: String?, args: Array<String>?, order: String?): Cursor =
    MatrixCursor(projection).apply {
      addRow(projection!!.map { if (it == OpenableColumns.SIZE) file.length() else file.name }.toTypedArray())
    }

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    Companion.mode = mode
    if (refuse) throw FileNotFoundException("full")
    return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))
  }

  override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
    if (method == "android:deleteDocument") deleted = true
    return Bundle()
  }

  override fun getType(uri: Uri): String? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, args: Array<String>?) = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<String>?) = 0
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PocketFilesTest {
  @get:Rule
  val folder = TemporaryFolder()

  private val target = DocumentsContract.buildDocumentUri(AUTHORITY, "1")
  private val resolver get() = RuntimeEnvironment.getApplication().contentResolver
  private lateinit var source: File

  @Before
  fun setUp() {
    Robolectric.setupContentProvider(FakeDocuments::class.java, AUTHORITY)
    FakeDocuments.file = folder.newFile("pocketledger (1).plbackup")
    FakeDocuments.refuse = false
    FakeDocuments.deleted = false
    source = folder.newFile("source.plbackup").apply { writeBytes(ByteArray(50_000) { (it % 251).toByte() }) }
  }

  @Test
  fun `copies every byte and reports the name Android gave the file`() {
    assertEquals("pocketledger (1).plbackup", DocumentCopy.copy(resolver, source, target))
    assertArrayEquals(source.readBytes(), FakeDocuments.file.readBytes())
    assertFalse(FakeDocuments.deleted)
  }

  @Test
  fun `replacing a longer file leaves nothing of it behind`() {
    FakeDocuments.file.writeBytes(ByteArray(90_000) { 7 })
    DocumentCopy.copy(resolver, source, target)
    assertEquals("wt", FakeDocuments.mode)
    assertArrayEquals(source.readBytes(), FakeDocuments.file.readBytes())
  }

  @Test
  fun `a failed save removes the empty document it created`() {
    FakeDocuments.refuse = true
    assertThrows(IOException::class.java) { DocumentCopy.copy(resolver, source, target) }
    assertTrue(FakeDocuments.deleted)
  }

  @Test
  fun `a failed save never removes a file that was there before`() {
    FakeDocuments.file.writeText("older backup")
    FakeDocuments.refuse = true
    assertThrows(IOException::class.java) { DocumentCopy.copy(resolver, source, target) }
    assertFalse(FakeDocuments.deleted)
    assertEquals("older backup", FakeDocuments.file.readText())
  }

  @Test
  fun `only files inside the app's cache can be saved`() {
    val cache = folder.newFolder("cache")
    val inside = File(cache, "a.plbackup").apply { writeText("x") }
    assertEquals(inside.canonicalFile, DocumentCopy.requireInside(cache, inside.path))
    assertThrows(IOException::class.java) { DocumentCopy.requireInside(cache, "${cache.path}/../source.plbackup") }
    assertThrows(IOException::class.java) { DocumentCopy.requireInside(cache, "${cache.path}/missing") }
  }

  @Test
  fun `asks for a new document with the backup's name, and cancel gives nothing`() {
    val contract = CreateDocumentContract()
    val input = CreateDocumentInput("a.plbackup", "application/octet-stream")
    val intent = contract.createIntent(RuntimeEnvironment.getApplication(), input)
    assertEquals(Intent.ACTION_CREATE_DOCUMENT, intent.action)
    assertEquals("a.plbackup", intent.getStringExtra(Intent.EXTRA_TITLE))
    assertEquals("application/octet-stream", intent.type)
    assertNull(contract.parseResult(input, Activity.RESULT_CANCELED, null))
    assertEquals(target, contract.parseResult(input, Activity.RESULT_OK, Intent().setData(target)))
  }
}
