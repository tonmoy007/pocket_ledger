package com.tonmoy007.pocketledger.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Bundle
import android.text.Spanned
import android.text.style.RelativeSizeSpan
import android.view.View
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import java.io.File
import java.util.Calendar
import java.util.GregorianCalendar
import java.util.TimeZone
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [30], qualifiers = "w411dp-h891dp-xhdpi")
class WidgetsTest {
  private val context: Context get() = RuntimeEnvironment.getApplication()
  private val realKey = SnapshotStore.keySource
  private val day = "2026-12-23"

  @Before
  fun setUp() {
    val key = testKey()
    SnapshotStore.keySource = { key }
    val main = ComponentName(context.packageName, "${context.packageName}.MainActivity")
    val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    shadowOf(context.packageManager).run {
      addActivityIfNotPresent(main)
      addIntentFilterForActivity(main, android.content.IntentFilter(Intent.ACTION_MAIN).apply { addCategory(Intent.CATEGORY_LAUNCHER) })
    }
    assertNotNull(context.packageManager.resolveActivity(launcher, 0))
  }

  @After
  fun tearDown() {
    SnapshotStore.keySource = realKey
  }

  private fun file() = File(context.noBackupFilesDir, "widgets.bin")
  private fun View.text(id: Int) = findViewById<TextView>(id).text.toString()
  private fun View.shown(id: Int) = findViewById<View>(id).visibility == View.VISIBLE
  private fun View.opens(id: Int): Intent {
    findViewById<View>(id).performClick()
    return shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
  }

  private fun quickAdd(json: String?, options: Bundle): View =
    Renderer.quickAdd(context, Snapshot.parse(json), options).apply(context, FrameLayout(context))

  private fun today(json: String?, options: Bundle, date: String = day): View =
    Renderer.today(context, Snapshot.parse(json), date, options).apply(context, FrameLayout(context))

  @Test
  fun `stored text is unreadable in the file and comes back whole`() {
    val json = snapshotJson(day)
    SnapshotStore.write(context, json)
    val raw = String(file().readBytes(), Charsets.ISO_8859_1)
    assertFalse(raw.contains("1,240") || raw.contains("Rickshaw"))
    assertEquals(json, SnapshotStore.read(context))
    SnapshotStore.clear(context)
    assertFalse(file().exists())
    assertNull(SnapshotStore.read(context))
  }

  @Test
  fun `text that cannot be encrypted is not stored and the old text goes too`() {
    SnapshotStore.write(context, snapshotJson(day))
    SnapshotStore.keySource = { throw IllegalStateException("no key") }
    assertThrows(IllegalStateException::class.java) { SnapshotStore.write(context, snapshotJson(day)) }
    assertFalse(file().exists())
  }

  @Test
  fun `another key or a damaged file reads as missing`() {
    SnapshotStore.write(context, snapshotJson(day))
    val other = testKey()
    val key = SnapshotStore.keySource
    SnapshotStore.keySource = { other }
    assertNull(SnapshotStore.read(context))
    SnapshotStore.keySource = key
    file().writeBytes(byteArrayOf(1, 2, 3))
    assertNull(SnapshotStore.read(context))
  }

  @Test
  fun `text the widget does not know reads as missing`() {
    for (json in listOf(null, "", "{}", """{"v":2}""", """{"v":1,"hidden":true}""")) assertNull(Snapshot.parse(json))
  }

  @Test
  fun `today shows the prepared day and one bar in its colour`() {
    val bars = mapOf(
      "success" to R.id.pocket_bar_success, "warning" to R.id.pocket_bar_warning,
      "danger" to R.id.pocket_bar_danger, "empty" to R.id.pocket_bar_empty,
    )
    for ((tone, id) in bars) {
      val view = today(snapshotJson(day, fill = 41, tone = tone), size(350, 160))
      assertEquals("৳1,240", view.text(R.id.pocket_amount))
      assertEquals("This month ৳18,450", view.text(R.id.pocket_line))
      assertEquals("41% of this month’s income", view.text(R.id.pocket_share))
      assertEquals(listOf(id), bars.values.filter { view.shown(it) })
      assertEquals(41, view.findViewById<ProgressBar>(id).progress)
      assertEquals("Spent today, ৳1,240.", view.findViewById<View>(R.id.pocket_figures).contentDescription)
    }
  }

  @Test
  fun `the small size shows the entry count only in place of a hidden amount`() {
    assertFalse(today(snapshotJson(day), size(160, 170)).shown(R.id.pocket_line))
    val hidden = today(snapshotJson(day, hidden = true), size(160, 170))
    assertTrue(hidden.shown(R.id.pocket_line))
    assertEquals("Month: 41% of income", hidden.text(R.id.pocket_share))
  }

  @Test
  @GraphicsMode(GraphicsMode.Mode.NATIVE)
  @Config(qualifiers = "xxxhdpi")
  fun `the symbol of a hidden amount is level with the dots`() {
    for (symbol in listOf(null, "৳", "Tk", "Tk.", "টাকা", "BDT", "$", "Rs", "mmmm")) {
      for ((width, height) in listOf(350 to 160, 170 to 170, 130 to 125)) {
        val density = context.resources.displayMetrics.density
        val view = today(snapshotJson(day, hidden = true, symbol = symbol), size(width, height))
        val exact = { dp: Int -> View.MeasureSpec.makeMeasureSpec((dp * density).toInt(), View.MeasureSpec.EXACTLY) }
        view.measure(exact(width), exact(height))
        view.layout(0, 0, view.measuredWidth, view.measuredHeight)
        val amount = view.findViewById<TextView>(R.id.pocket_amount)
        val drawn = Bitmap.createBitmap(amount.width, amount.height, Bitmap.Config.ARGB_8888)
        amount.draw(Canvas(drawn))
        val split = amount.layout.getPrimaryHorizontal(amount.text.indexOf('•')).toInt()
        val middle = { columns: IntRange ->
          val rows = (0 until drawn.height).filter { y -> columns.any { x -> Color.alpha(drawn.getPixel(x, y)) > 128 } }
          (rows.first() + rows.last()) / 2f / density
        }
        val sign = middle(0 until split)
        val dots = middle(split until drawn.width)
        assertEquals("$symbol at $width x $height", dots, sign, 0.5f)
      }
    }
  }

  @Test
  fun `a chosen symbol of several letters is drawn smaller as a whole`() {
    val text = today(snapshotJson(day, symbol = "Tk"), size(350, 160)).findViewById<TextView>(R.id.pocket_amount).text as Spanned
    assertEquals("Tk\u00a01,240", text.toString())
    val span = text.getSpans(0, text.length, RelativeSizeSpan::class.java).single()
    assertEquals(0 to 2, text.getSpanStart(span) to text.getSpanEnd(span))
  }

  @Test
  fun `a short wide widget keeps Add and drops Scan instead of overlapping them`() {
    assertTrue(today(snapshotJson(day), size(350, 140)).shown(R.id.pocket_scan))
    val short = today(snapshotJson(day), size(350, 139))
    assertTrue(short.shown(R.id.pocket_add))
    assertFalse(short.shown(R.id.pocket_scan) || short.shown(R.id.pocket_line))
  }

  @Test
  @Config(fontScale = 1.3f)
  fun `the whole bar fits at every small size, also with large text`() {
    val density = context.resources.displayMetrics.density
    for (height in listOf(120, 141, 142, 161, 162, 200)) {
      for (hidden in listOf(true, false)) {
        val view = today(snapshotJson(day, hidden = hidden), size(130, height))
        val exact = { dp: Int -> View.MeasureSpec.makeMeasureSpec((dp * density).toInt(), View.MeasureSpec.EXACTLY) }
        view.measure(exact(130), exact(height))
        view.layout(0, 0, view.measuredWidth, view.measuredHeight)
        val figures = view.findViewById<View>(R.id.pocket_figures)
        val bar = view.findViewById<View>(R.id.pocket_bar_success).parent as View
        assertTrue("bar cut at ${height}dp, hidden=$hidden: ${bar.bottom} > ${figures.height}", bar.bottom <= figures.height)
        assertEquals((8 * density).toInt(), bar.height)
      }
    }
  }

  @Test
  fun `a day that was not prepared asks for the app and never shows an old figure`() {
    for (options in listOf(size(350, 160), size(160, 170))) {
      for (json in listOf(null, snapshotJson("2026-12-22"))) {
        val view = today(json, options)
        assertEquals("Open Pocket Ledger to update", view.text(R.id.pocket_title))
        assertNull(view.findViewById<View>(R.id.pocket_amount))
        assertEquals("pocketledger://quick-add?type=expense", view.opens(R.id.pocket_add).dataString)
      }
    }
  }

  @Test
  fun `quick add fits its buttons to the size`() {
    val small = quickAdd(snapshotJson(day), size(160, 90))
    assertFalse(small.shown(R.id.pocket_income) || small.shown(R.id.pocket_items))
    val row = quickAdd(snapshotJson(day), size(350, 90))
    assertTrue(row.shown(R.id.pocket_income) && !row.shown(R.id.pocket_items))
    val full = quickAdd(snapshotJson(day, items = 2), size(350, 160))
    assertEquals("Rickshaw", full.text(R.id.pocket_item_1_name))
    assertTrue(full.shown(R.id.pocket_item_2) && !full.shown(R.id.pocket_item_3))
  }

  @Test
  fun `quick add works before the app has sent anything`() {
    val view = quickAdd(null, size(350, 160))
    assertEquals("Expense", view.text(R.id.pocket_expense_label))
    assertFalse(view.shown(R.id.pocket_items))
  }

  @Test
  fun `links open only this app and carry no amount`() {
    val view = quickAdd(snapshotJson(day), size(350, 160))
    val links = mapOf(
      R.id.pocket_expense to "pocketledger://quick-add?type=expense",
      R.id.pocket_income to "pocketledger://quick-add?type=income",
      R.id.pocket_scan to "pocketledger://receipt/capture",
      R.id.pocket_item_1 to "pocketledger://quick-add?type=expense&item=item-0",
      R.id.pocket_item_3 to "pocketledger://quick-add?type=income&item=item-2",
    )
    for ((id, link) in links) {
      val intent = view.opens(id)
      assertEquals(link, intent.dataString)
      assertEquals(context.packageName, intent.component?.packageName)
    }
  }

  @Test
  @Config(sdk = [35])
  fun `builds one view per size for the launcher on newer Android`() {
    today(snapshotJson(day), size(350, 160))
    quickAdd(snapshotJson(day), size(350, 160))
  }

  @Test
  fun `asking the phone to add a widget hands it a picture that keeps amounts hidden`() {
    shadowOf(android.appwidget.AppWidgetManager.getInstance(context)).setRequestPinAppWidgetSupported(true)
    SnapshotStore.write(context, snapshotJson(Snapshot.today(), hidden = true))
    val preview = Renderer.todayPreview(context, Snapshot.parse(SnapshotStore.read(context)), Snapshot.today())
      .apply(context, FrameLayout(context))
    assertEquals("৳••••", preview.text(R.id.pocket_amount))
    assertTrue(Widgets.pin(context, "today") && Widgets.pin(context, "quick_add"))
    assertFalse(Widgets.pin(context, "other"))
  }

  @Test
  fun `the picture before the app has sent anything asks for the app`() {
    val preview = Renderer.todayPreview(context, null, day).apply(context, FrameLayout(context))
    assertEquals("Open Pocket Ledger to update", preview.text(R.id.pocket_title))
  }

  @Test
  fun `a placed today widget schedules the next day without waking the phone`() {
    SnapshotStore.write(context, snapshotJson(Snapshot.today()))
    val widgets = shadowOf(android.appwidget.AppWidgetManager.getInstance(context))
    val id = widgets.createWidget(TodayWidget::class.java, R.layout.pocket_widget_today_wide)
    assertEquals("৳1,240", widgets.getViewFor(id).text(R.id.pocket_amount))
    val alarms = shadowOf(context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).scheduledAlarms
    assertEquals(1, alarms.size)
    assertEquals(AlarmManager.RTC, alarms[0].type)
    assertTrue(alarms[0].triggerAtTime > System.currentTimeMillis())
    assertNotNull(alarms[0].operation as PendingIntent)
  }

  @Test
  fun `the next day starts at midnight, over a month end and a clock change`() {
    val dhaka = GregorianCalendar(TimeZone.getTimeZone("Asia/Dhaka")).apply { set(2026, Calendar.DECEMBER, 31, 23, 59, 59) }
    assertEquals("2027-01-01", Snapshot.today(Widgets.nextDay(dhaka)))
    val london = GregorianCalendar(TimeZone.getTimeZone("Europe/London")).apply { set(2026, Calendar.OCTOBER, 25, 0, 30, 0) }
    val next = Widgets.nextDay(london)
    assertEquals("2026-10-26", Snapshot.today(next))
    assertEquals(0, next.get(Calendar.HOUR_OF_DAY))
  }
}
