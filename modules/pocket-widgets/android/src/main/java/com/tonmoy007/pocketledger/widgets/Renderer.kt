package com.tonmoy007.pocketledger.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.SpannableString
import android.text.Spanned
import android.text.style.RelativeSizeSpan
import android.text.style.SuperscriptSpan
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews

/** Draws the widgets. Layouts take their colours from resources, so they follow the phone's dark mode. */
internal object Renderer {
  private const val SCHEME = "pocketledger"
  private const val ADD_EXPENSE = "$SCHEME://quick-add?type=expense"
  private const val ADD_INCOME = "$SCHEME://quick-add?type=income"
  private const val SCAN = "$SCHEME://receipt/capture"

  /** Below this width a widget is two cells wide. */
  private const val WIDE_DP = 250
  private const val TWO_ROWS_DP = 120
  private const val WIDE_FULL_DP = 140
  private const val SMALL_TITLE_DP = 142
  private const val SMALL_FULL_DP = 162
  private const val SYMBOL_SIZE = 0.7f
  private const val MEASURE_PX = 200f
  private const val MIN_WIDTH_DP = 110
  private const val MIN_HEIGHT_DP = 40

  private class Size(val width: Int, val height: Int, val build: () -> RemoteViews)

  fun quickAdd(context: Context, snapshot: Snapshot?, options: Bundle): RemoteViews = responsive(
    options,
    listOf(
      Size(MIN_WIDTH_DP, MIN_HEIGHT_DP) { quickAddViews(context, snapshot, wide = false, items = false) },
      Size(WIDE_DP, MIN_HEIGHT_DP) { quickAddViews(context, snapshot, wide = true, items = false) },
      Size(WIDE_DP, TWO_ROWS_DP) { quickAddViews(context, snapshot, wide = true, items = true) },
    ),
  )

  fun today(context: Context, snapshot: Snapshot?, date: String, options: Bundle): RemoteViews {
    val day = snapshot?.day(date)
    if (snapshot == null || day == null) {
      return responsive(
        options,
        listOf(
          Size(MIN_WIDTH_DP, MIN_HEIGHT_DP) { openViews(context, snapshot, R.layout.pocket_widget_open_small) },
          Size(WIDE_DP, MIN_HEIGHT_DP) { openViews(context, snapshot, R.layout.pocket_widget_open) },
        ),
      )
    }
    return responsive(
      options,
      listOf(
        Size(MIN_WIDTH_DP, MIN_HEIGHT_DP) { todayViews(context, snapshot, day, wide = false, title = false, full = false) },
        Size(MIN_WIDTH_DP, SMALL_TITLE_DP) { todayViews(context, snapshot, day, wide = false, title = true, full = false) },
        Size(MIN_WIDTH_DP, SMALL_FULL_DP) { todayViews(context, snapshot, day, wide = false, title = true, full = true) },
        Size(WIDE_DP, MIN_HEIGHT_DP) { todayViews(context, snapshot, day, wide = true, title = true, full = false) },
        Size(WIDE_DP, WIDE_FULL_DP) { todayViews(context, snapshot, day, wide = true, title = true, full = true) },
      ),
    )
  }

  /** What Quick add looks like at the size it is first added, for the phone's "Add to home screen" question. */
  fun quickAddPreview(context: Context, snapshot: Snapshot?): RemoteViews = quickAddViews(context, snapshot, wide = true, items = false)

  /** The same for Today. It shows only what the widget itself would, so hidden amounts stay hidden. */
  fun todayPreview(context: Context, snapshot: Snapshot?, date: String): RemoteViews {
    val day = snapshot?.day(date) ?: return openViews(context, snapshot, R.layout.pocket_widget_open)
    return todayViews(context, snapshot, day, wide = true, title = true, full = true)
  }

  /** From Android 12 the launcher picks the size itself; before it, the reported size decides. */
  private fun responsive(options: Bundle, sizes: List<Size>): RemoteViews {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      return RemoteViews(sizes.associate { SizeF(it.width.toFloat(), it.height.toFloat()) to it.build() })
    }
    val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
    val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
    return (sizes.lastOrNull { it.width <= width && it.height <= height } ?: sizes.first()).build()
  }

  private fun quickAddViews(context: Context, snapshot: Snapshot?, wide: Boolean, items: Boolean): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.pocket_widget_quick_add)
    views.label(R.id.pocket_expense, R.id.pocket_expense_label, snapshot?.label("expense"), snapshot?.label("addExpense"))
    views.label(R.id.pocket_scan, R.id.pocket_scan_label, snapshot?.label("scan"), snapshot?.label("scanReceipt"))
    views.label(R.id.pocket_income, R.id.pocket_income_label, snapshot?.label("income"), snapshot?.label("addIncome"))
    views.setOnClickPendingIntent(R.id.pocket_expense, link(context, ADD_EXPENSE))
    views.setOnClickPendingIntent(R.id.pocket_scan, link(context, SCAN))
    views.setOnClickPendingIntent(R.id.pocket_income, link(context, ADD_INCOME))
    views.setViewVisibility(R.id.pocket_income, if (wide) View.VISIBLE else View.GONE)

    val shown = if (items) snapshot?.items.orEmpty() else emptyList()
    views.setViewVisibility(R.id.pocket_items, if (shown.isEmpty()) View.GONE else View.VISIBLE)
    ITEM_SLOTS.forEachIndexed { index, slot ->
      val item = shown.getOrNull(index)
      views.setViewVisibility(slot.button, if (item == null) View.GONE else View.VISIBLE)
      if (item != null) {
        views.setTextViewText(slot.name, item.name)
        views.setImageViewResource(slot.icon, widgetIcon(item.icon))
        val type = if (item.type == "income") "income" else "expense"
        views.setOnClickPendingIntent(slot.button, link(context, "$SCHEME://quick-add?type=$type&item=${Uri.encode(item.id)}"))
      }
    }
    return views
  }

  /**
   * The bar shows at every size (D-200). Without room for the [title] above the amount, it takes the place of the
   * share in words, which the bar already draws. [full] adds the extra line and, when [wide], Scan.
   */
  private fun todayViews(context: Context, snapshot: Snapshot, day: DayText, wide: Boolean, title: Boolean, full: Boolean): RemoteViews {
    val views = RemoteViews(context.packageName, if (wide) R.layout.pocket_widget_today_wide else R.layout.pocket_widget_today)
    snapshot.label("spentToday")?.let { views.setTextViewText(R.id.pocket_title, it) }
    views.setTextViewText(R.id.pocket_amount, amountText(day.amount, snapshot.symbol, snapshot.hidden))
    views.setTextViewText(R.id.pocket_line, day.line)
    // The small size has room for the entry count, which stands in for a hidden amount, but not for the month.
    views.setViewVisibility(R.id.pocket_line, if (full && (wide || snapshot.hidden)) View.VISIBLE else View.GONE)
    views.setViewVisibility(R.id.pocket_title, if (title) View.VISIBLE else View.GONE)
    views.setTextViewText(
      R.id.pocket_share,
      if (wide) day.share else if (title) day.shareShort else snapshot.label("spentToday") ?: day.shareShort,
    )
    for ((tone, bar) in BARS) {
      views.setViewVisibility(bar, if (tone == day.tone) View.VISIBLE else View.GONE)
      if (tone == day.tone) views.setProgressBar(bar, 100, day.fill, false)
    }
    views.setContentDescription(R.id.pocket_figures, day.spoken)
    views.setOnClickPendingIntent(android.R.id.background, openApp(context))
    // A short widget has no room for two buttons of 48dp under each other.
    if (wide) views.setViewVisibility(R.id.pocket_scan, if (full) View.VISIBLE else View.GONE)
    bindActions(context, views, snapshot, scan = wide && full)
    return views
  }

  private fun openViews(context: Context, snapshot: Snapshot?, layout: Int): RemoteViews {
    val views = RemoteViews(context.packageName, layout)
    snapshot?.label("openTitle")?.let { views.setTextViewText(R.id.pocket_title, it) }
    if (layout == R.layout.pocket_widget_open) {
      snapshot?.label("openBody")?.let { views.setTextViewText(R.id.pocket_line, it) }
    }
    views.setOnClickPendingIntent(android.R.id.background, openApp(context))
    bindActions(context, views, snapshot, scan = false)
    return views
  }

  private fun bindActions(context: Context, views: RemoteViews, snapshot: Snapshot?, scan: Boolean) {
    snapshot?.label("addExpense")?.let { views.setContentDescription(R.id.pocket_add, it) }
    views.setOnClickPendingIntent(R.id.pocket_add, link(context, ADD_EXPENSE))
    if (scan) {
      snapshot?.label("scanReceipt")?.let { views.setContentDescription(R.id.pocket_scan, it) }
      views.setOnClickPendingIntent(R.id.pocket_scan, link(context, SCAN))
    }
  }

  private fun RemoteViews.label(button: Int, label: Int, text: String?, spoken: String?) {
    if (text != null) setTextViewText(label, text)
    if (spoken != null) setContentDescription(button, spoken)
  }

  /**
   * A smaller currency [symbol] before the number, as in the app (docs/ui-rules.md §6). Digits share its baseline; the
   * dots of a [hidden] amount float above it, so there the symbol is raised until its middle is level with theirs.
   */
  private fun amountText(amount: String, symbol: String, hidden: Boolean): CharSequence = SpannableString(amount).apply {
    val start = amount.indexOf(symbol)
    if (start < 0) return@apply
    val set = { span: Any -> setSpan(span, start, start + symbol.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) }
    val raise = if (hidden) symbolRaise(symbol) else 0f
    if (raise > 0f) {
      // SuperscriptSpan raises by half the text height at the size it finds, so the size is set for the raise first.
      set(RelativeSizeSpan(raise))
      set(SuperscriptSpan())
      set(RelativeSizeSpan(SYMBOL_SIZE / raise))
    } else {
      set(RelativeSizeSpan(SYMBOL_SIZE))
    }
  }

  /** The size, against the digits, at which SuperscriptSpan lifts the middle of [symbol] to the middle of the dots. */
  private fun symbolRaise(symbol: String): Float {
    val paint = Paint().apply {
      typeface = Typeface.DEFAULT_BOLD
      textSize = MEASURE_PX
    }
    val middle = { text: String -> Rect().also { paint.getTextBounds(text, 0, text.length, it) }.exactCenterY() }
    return 2 * (middle("•") - middle(symbol) * SYMBOL_SIZE) / paint.ascent()
  }

  /** A link that only this app can receive. It says what to open and never carries an amount. */
  private fun link(context: Context, uri: String): PendingIntent = activity(
    context,
    Intent(Intent.ACTION_VIEW, Uri.parse(uri)).setComponent(launcher(context)?.component).setPackage(context.packageName),
  )

  /** Like tapping the app icon: back to wherever the app was. */
  private fun openApp(context: Context): PendingIntent = activity(context, launcher(context) ?: Intent().setPackage(context.packageName))

  private fun launcher(context: Context): Intent? = context.packageManager.getLaunchIntentForPackage(context.packageName)

  private fun activity(context: Context, intent: Intent): PendingIntent = PendingIntent.getActivity(
    context,
    0,
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  private class ItemSlot(val button: Int, val icon: Int, val name: Int)

  private val ITEM_SLOTS = listOf(
    ItemSlot(R.id.pocket_item_1, R.id.pocket_item_1_icon, R.id.pocket_item_1_name),
    ItemSlot(R.id.pocket_item_2, R.id.pocket_item_2_icon, R.id.pocket_item_2_name),
    ItemSlot(R.id.pocket_item_3, R.id.pocket_item_3_icon, R.id.pocket_item_3_name),
  )

  /** One bar per colour, because a bar's colour cannot be set from here before Android 12. */
  private val BARS = mapOf(
    "success" to R.id.pocket_bar_success,
    "warning" to R.id.pocket_bar_warning,
    "danger" to R.id.pocket_bar_danger,
    "empty" to R.id.pocket_bar_empty,
  )
}
