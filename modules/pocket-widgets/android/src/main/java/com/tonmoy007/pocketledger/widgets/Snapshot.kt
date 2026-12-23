package com.tonmoy007.pocketledger.widgets

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import org.json.JSONException
import org.json.JSONObject

internal data class DayText(
  val amount: String,
  val line: String,
  val share: String,
  val shareShort: String,
  val fill: Int,
  val tone: String,
  val spoken: String,
)

internal data class ItemText(val id: String, val name: String, val icon: String, val type: String)

/** The finished text from the app (`WidgetSnapshot` in `src/services/widget-snapshot.ts`). */
internal class Snapshot private constructor(
  val hidden: Boolean,
  /** The currency symbol inside an amount. Text stored before it could be chosen has ৳. */
  val symbol: String,
  private val labels: JSONObject,
  val items: List<ItemText>,
  private val days: Map<String, DayText>,
) {
  fun label(key: String): String? = labels.optString(key).ifEmpty { null }

  /** The text for a calendar day, or null when the app has not prepared it. */
  fun day(date: String): DayText? = days[date]

  companion object {
    private const val VERSION = 1

    fun parse(json: String?): Snapshot? {
      if (json == null) return null
      return try {
        val root = JSONObject(json)
        if (root.getInt("v") != VERSION) return null
        val items = root.getJSONArray("items")
        val days = root.getJSONArray("days")
        Snapshot(
          hidden = root.getBoolean("hidden"),
          symbol = root.optString("symbol").ifEmpty { "৳" },
          labels = root.getJSONObject("labels"),
          items = (0 until items.length()).map { index ->
            val item = items.getJSONObject(index)
            ItemText(item.getString("id"), item.getString("name"), item.getString("icon"), item.getString("type"))
          },
          days = (0 until days.length()).associate { index ->
            val day = days.getJSONObject(index)
            day.getString("date") to DayText(
              amount = day.getString("amount"),
              line = day.getString("line"),
              share = day.getString("share"),
              shareShort = day.getString("shareShort"),
              fill = day.getInt("fill"),
              tone = day.getString("tone"),
              spoken = day.getString("spoken"),
            )
          },
        )
      } catch (_: JSONException) {
        null
      }
    }

    /** Today on the phone's own calendar, as the app writes dates: `YYYY-MM-DD`. */
    fun today(now: Calendar = Calendar.getInstance()): String =
      SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = now.timeZone }.format(now.time)
  }
}
