package com.tonmoy007.pocketledger.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import java.util.Calendar

/** Redraws the widgets and keeps the change of day scheduled. */
internal object Widgets {
  fun redraw(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    val quickAdd = manager.getAppWidgetIds(ComponentName(context, QuickAddWidget::class.java))
    val today = manager.getAppWidgetIds(ComponentName(context, TodayWidget::class.java))
    if (quickAdd.isEmpty() && today.isEmpty()) return
    val snapshot = Snapshot.parse(SnapshotStore.read(context))
    for (id in quickAdd) manager.updateAppWidget(id, Renderer.quickAdd(context, snapshot, manager.getAppWidgetOptions(id)))
    for (id in today) manager.updateAppWidget(id, Renderer.today(context, snapshot, Snapshot.today(), manager.getAppWidgetOptions(id)))
    if (today.isNotEmpty()) scheduleNextDay(context)
  }

  /** The first second of tomorrow. Set through the calendar, so days of 23 or 25 hours are right. */
  fun nextDay(now: Calendar): Calendar = (now.clone() as Calendar).apply {
    add(Calendar.DAY_OF_MONTH, 1)
    set(Calendar.HOUR_OF_DAY, 0)
    set(Calendar.MINUTE, 0)
    set(Calendar.SECOND, 1)
    set(Calendar.MILLISECOND, 0)
  }

  /** An inexact alarm that never wakes the phone: it runs once the screen is on. No permission needed. */
  private fun scheduleNextDay(context: Context) {
    val alarms = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    alarms.set(AlarmManager.RTC, nextDay(Calendar.getInstance()).timeInMillis, dayChange(context))
  }

  fun cancelNextDay(context: Context) {
    (context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager)?.cancel(dayChange(context))
  }

  private fun dayChange(context: Context): PendingIntent = PendingIntent.getBroadcast(
    context,
    0,
    Intent(context, DayChangeReceiver::class.java),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )
}

/** Midnight, a changed clock or time zone, and an app update. After a restart Android updates widgets itself. */
class DayChangeReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = Widgets.redraw(context.applicationContext)
}

abstract class PocketWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = Widgets.redraw(context.applicationContext)

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
    Widgets.redraw(context.applicationContext)
}

/** Expense, Scan and Income, plus the first saved items on the largest size. Never a figure. */
class QuickAddWidget : PocketWidget()

/** Spent today and this month's income bar. */
class TodayWidget : PocketWidget() {
  override fun onDisabled(context: Context) = Widgets.cancelNextDay(context.applicationContext)
}
