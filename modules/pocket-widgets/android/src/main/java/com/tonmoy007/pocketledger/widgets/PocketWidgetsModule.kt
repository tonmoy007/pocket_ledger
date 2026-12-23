package com.tonmoy007.pocketledger.widgets

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The JavaScript side of the home screen widgets; see `src/services/widget-bridge.ts`. */
class PocketWidgetsModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PocketWidgets")

    AsyncFunction("setSnapshot") { json: String ->
      SnapshotStore.write(context, json)
      Widgets.redraw(context)
    }

    AsyncFunction("clear") {
      SnapshotStore.clear(context)
      Widgets.redraw(context)
    }

    AsyncFunction("canPin") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported
    }

    AsyncFunction("pin") { kind: String ->
      val provider = when (kind) {
        "quick_add" -> QuickAddWidget::class.java
        "today" -> TodayWidget::class.java
        else -> null
      }
      provider != null &&
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        AppWidgetManager.getInstance(context).requestPinAppWidget(ComponentName(context, provider), null, null)
    }
  }
}
