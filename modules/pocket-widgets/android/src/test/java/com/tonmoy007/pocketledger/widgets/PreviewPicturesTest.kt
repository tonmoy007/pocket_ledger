package com.tonmoy007.pocketledger.widgets

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The pictures some launchers show in place of the layout (`previewImage`). They are drawn from the real layouts.
 * After a change of layout, wording or colour, write them again:
 * `POCKET_WIDGET_PREVIEWS=write ./gradlew :pocket-widgets:testDebugUnitTest --tests '*PreviewPicturesTest'`.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [30], qualifiers = "w411dp-h891dp-xhdpi")
class PreviewPicturesTest {
  private val context: Context get() = RuntimeEnvironment.getApplication()

  private fun check(folder: String, spentToday: String, entries: String, share: String, expense: String, scan: String, income: String) {
    val json = snapshotJson("d", hidden = true)
      .replace("Spent today\",\"exp", "$spentToday\",\"exp").replace("3 entries today", entries).replace("41% of this month’s income", share)
      .replace("\"Expense\"", "\"$expense\"").replace("\"Scan\"", "\"$scan\"").replace("\"Income\"", "\"$income\"")
    val snapshot = Snapshot.parse(json)
    picture(folder, "today", Renderer.todayPreview(context, snapshot, "d"), 320, 150)
    picture(folder, "quick_add", Renderer.quickAddPreview(context, snapshot), 320, 80)
  }

  private fun picture(folder: String, name: String, views: RemoteViews, width: Int, height: Int) {
    val density = context.resources.displayMetrics.density
    val pixels = { dp: Int -> (dp * density).toInt() }
    val view = views.apply(context, FrameLayout(context))
    view.measure(
      View.MeasureSpec.makeMeasureSpec(pixels(width), View.MeasureSpec.EXACTLY),
      View.MeasureSpec.makeMeasureSpec(pixels(height), View.MeasureSpec.EXACTLY),
    )
    view.layout(0, 0, view.measuredWidth, view.measuredHeight)
    val drawn = Bitmap.createBitmap(pixels(width), pixels(height), Bitmap.Config.ARGB_8888)
    view.draw(Canvas(drawn))
    val file = File("src/main/res/$folder/pocket_widget_preview_$name.png")
    if (System.getenv("POCKET_WIDGET_PREVIEWS") == "write") {
      file.parentFile?.mkdirs()
      file.outputStream().use { drawn.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
    val saved = BitmapFactory.decodeFile(file.path)
    assertEquals("$file", drawn.width to drawn.height, saved.width to saved.height)
    var different = 0
    for (y in 0 until drawn.height step 2) for (x in 0 until drawn.width step 2) if (!near(drawn.getPixel(x, y), saved.getPixel(x, y))) different++
    val share = different * 4f / (drawn.width * drawn.height)
    assertEquals("$file is out of date", 0f, share, 0.01f)
  }

  /** Same colour but for the edges of letters and curves, which another computer may smooth differently. */
  private fun near(a: Int, b: Int) = listOf(0, 8, 16, 24).all { shift -> Math.abs((a ushr shift and 0xFF) - (b ushr shift and 0xFF)) < 48 }

  private fun english(folder: String) =
    check(folder, "Spent today", "3 entries today", "41% of this month’s income", "Expense", "Scan", "Income")

  private fun bangla(folder: String) = check(folder, "আজ খরচ", "আজ ৩টি এন্ট্রি", "এই মাসের আয়ের ৪১%", "খরচ", "স্ক্যান", "আয়")

  @Test fun light() = english("drawable-xhdpi")

  @Test @Config(qualifiers = "+night") fun dark() = english("drawable-night-xhdpi")

  @Test fun `light in Bangla`() = bangla("drawable-bn-xhdpi")

  @Test @Config(qualifiers = "+night") fun `dark in Bangla`() = bangla("drawable-bn-night-xhdpi")
}
