package com.tonmoy007.pocketledger.widgets

import android.appwidget.AppWidgetManager
import android.os.Bundle
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

internal fun testKey(): SecretKey = KeyGenerator.getInstance("AES").run {
  init(256)
  generateKey()
}

internal fun size(width: Int, height: Int) = Bundle().apply {
  putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, width)
  putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, width)
  putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, height)
  putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, height)
}

/** What the app sends (`src/services/widget-snapshot.ts`). */
internal fun snapshotJson(date: String, hidden: Boolean = false, fill: Int = 41, tone: String = "success", items: Int = 3): String {
  val names = listOf("Rickshaw" to "bus", "Tea" to "coffee", "Salary" to "cash").take(items)
  val itemJson = names.mapIndexed { index, (name, icon) ->
    """{"id":"item-$index","name":"$name","icon":"$icon","type":"${if (icon == "cash") "income" else "expense"}"}"""
  }
  val amount = if (hidden) "৳••••" else "৳1,240"
  val line = if (hidden) "3 entries today" else "This month ৳18,450"
  return """{"v":1,"hidden":$hidden,"labels":{"spentToday":"Spent today","expense":"Expense","scan":"Scan","income":"Income",
    "addExpense":"Add an expense","scanReceipt":"Scan receipt","addIncome":"Add income","openTitle":"Open PocketLedger to update",
    "openBody":"You can still add an expense."},"items":[${itemJson.joinToString(",")}],
    "days":[{"date":"$date","amount":"$amount","line":"$line","share":"$fill% of this month’s income",
    "shareShort":"Month: $fill% of income","fill":$fill,"tone":"$tone","spoken":"Spent today, $amount."}]}"""
}
