package com.vrbo.shared.json

/**
 * Typed accessors over a parsed document.
 *
 * The design rule here is that **a missing field is not a crash**. A mobile
 * client outlives the server build it was compiled against: someone is always
 * running last month's APK. So `str("title")` on an absent key returns `""`
 * rather than throwing, and the screen renders with a gap instead of a stack
 * trace.
 *
 * Where absence genuinely is a bug — an id, a total — use the `require*`
 * variants, which say so loudly and name the field.
 */

// --- Reading a value -------------------------------------------------------

operator fun JsonValue.get(key: String): JsonValue =
    (this as? JsonValue.Obj)?.entries?.get(key) ?: JsonValue.Null

operator fun JsonValue.get(index: Int): JsonValue =
    (this as? JsonValue.Arr)?.items?.getOrNull(index) ?: JsonValue.Null

val JsonValue.isNull: Boolean get() = this is JsonValue.Null

fun JsonValue.has(key: String): Boolean =
    (this as? JsonValue.Obj)?.entries?.containsKey(key) == true

// --- Scalars ---------------------------------------------------------------

/** A string, or `""` when the field is absent or null. */
fun JsonValue.str(key: String): String = this[key].asString() ?: ""

/** A string, or null — for genuinely optional text where "" would be wrong. */
fun JsonValue.strOrNull(key: String): String? = this[key].asString()

fun JsonValue.asString(): String? = when (this) {
    is JsonValue.Str -> value
    is JsonValue.Num -> writeJson(this)
    is JsonValue.Bool -> value.toString()
    else -> null
}

/** An integer, defaulting to 0. Amounts on this API are always integral. */
fun JsonValue.int(key: String, default: Int = 0): Int = this[key].asDouble()?.toInt() ?: default

fun JsonValue.long(key: String, default: Long = 0L): Long = this[key].asDouble()?.toLong() ?: default

fun JsonValue.double(key: String, default: Double = 0.0): Double = this[key].asDouble() ?: default

fun JsonValue.doubleOrNull(key: String): Double? = this[key].asDouble()

fun JsonValue.intOrNull(key: String): Int? = this[key].asDouble()?.toInt()

fun JsonValue.asDouble(): Double? = when (this) {
    is JsonValue.Num -> value
    is JsonValue.Str -> value.toDoubleOrNull()
    else -> null
}

/**
 * A boolean.
 *
 * SQLite stores booleans as 0/1 and the API's codec layer normally converts
 * them, but a field that slips through untouched must not silently read as
 * false — so numbers are accepted here too.
 */
fun JsonValue.bool(key: String, default: Boolean = false): Boolean = when (val v = this[key]) {
    is JsonValue.Bool -> v.value
    is JsonValue.Num -> v.value != 0.0
    is JsonValue.Str -> v.value == "true" || v.value == "1"
    else -> default
}

// --- Structures ------------------------------------------------------------

fun JsonValue.obj(key: String): JsonValue = this[key]

fun JsonValue.arr(key: String): List<JsonValue> =
    (this[key] as? JsonValue.Arr)?.items ?: emptyList()

fun JsonValue.asArray(): List<JsonValue> = (this as? JsonValue.Arr)?.items ?: emptyList()

fun JsonValue.strings(key: String): List<String> = arr(key).mapNotNull { it.asString() }

/** Maps an array field through a decoder, skipping anything that fails. */
fun <T> JsonValue.list(key: String, decode: (JsonValue) -> T): List<T> =
    arr(key).mapNotNull { runCatching { decode(it) }.getOrNull() }

/** Decodes a nested object, or null when the field is absent. */
fun <T> JsonValue.nested(key: String, decode: (JsonValue) -> T): T? =
    this[key].takeIf { it is JsonValue.Obj }?.let { decode(it) }

/** A `Map<String, String>` field — used for the API's per-field error bags. */
fun JsonValue.stringMap(key: String): Map<String, String> =
    (this[key] as? JsonValue.Obj)?.entries
        ?.mapNotNull { (k, v) -> v.asString()?.let { k to it } }
        ?.toMap()
        ?: emptyMap()

// --- Fields that must be there ---------------------------------------------

fun JsonValue.requireStr(key: String): String =
    this[key].asString() ?: throw JsonException("Missing required string field '$key'")

fun JsonValue.requireInt(key: String): Int =
    this[key].asDouble()?.toInt() ?: throw JsonException("Missing required number field '$key'")
