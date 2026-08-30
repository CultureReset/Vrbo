package com.vrbo.shared.json

/**
 * A JSON codec, written by hand.
 *
 * Not because parsing JSON is interesting, but because the alternative is a
 * reflection-based or codegen serializer, and both of those cost more than
 * they pay for here: an annotation processor in the build, a `proguard` rule
 * to remember, a KSP version to keep in step with Kotlin, and a class of
 * runtime failure ("no serializer found") that a compiler never catches.
 *
 * This is ~250 lines, has no dependencies, and every decode site is ordinary
 * Kotlin the compiler checks. The API returns snake_case nowhere — the server
 * already speaks camelCase — so there is no naming strategy to configure.
 *
 * Numbers are held as [Double] with an [long] accessor, which is correct for
 * this API: every amount on the wire is an integer in minor units, and every
 * one of them is far inside the 2^53 that a double represents exactly.
 */
sealed interface JsonValue {
    data object Null : JsonValue
    data class Bool(val value: Boolean) : JsonValue
    data class Num(val value: Double) : JsonValue
    data class Str(val value: String) : JsonValue
    data class Arr(val items: List<JsonValue>) : JsonValue
    data class Obj(val entries: Map<String, JsonValue>) : JsonValue
}

class JsonException(message: String) : RuntimeException(message)

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/** Parses a JSON document. Throws [JsonException] with an offset on bad input. */
fun parseJson(text: String): JsonValue {
    val parser = JsonParser(text)
    val value = parser.parseValue()
    parser.skipWhitespace()
    if (!parser.atEnd()) parser.fail("Trailing content after the top-level value")
    return value
}

private class JsonParser(private val src: String) {
    private var i = 0

    fun atEnd() = i >= src.length

    fun fail(message: String): Nothing =
        throw JsonException("$message at offset $i in ${src.take(120)}")

    fun skipWhitespace() {
        while (i < src.length && src[i].isJsonWhitespace()) i++
    }

    fun parseValue(): JsonValue {
        skipWhitespace()
        if (atEnd()) fail("Unexpected end of input")

        return when (val c = src[i]) {
            '{' -> parseObject()
            '[' -> parseArray()
            '"' -> JsonValue.Str(parseString())
            't' -> literal("true", JsonValue.Bool(true))
            'f' -> literal("false", JsonValue.Bool(false))
            'n' -> literal("null", JsonValue.Null)
            else -> if (c == '-' || c.isDigit()) parseNumber() else fail("Unexpected character '$c'")
        }
    }

    private fun literal(word: String, value: JsonValue): JsonValue {
        if (!src.startsWith(word, i)) fail("Expected '$word'")
        i += word.length
        return value
    }

    private fun parseObject(): JsonValue.Obj {
        i++ // '{'
        val entries = LinkedHashMap<String, JsonValue>()
        skipWhitespace()

        if (i < src.length && src[i] == '}') {
            i++
            return JsonValue.Obj(entries)
        }

        while (true) {
            skipWhitespace()
            if (atEnd() || src[i] != '"') fail("Expected an object key")
            val key = parseString()

            skipWhitespace()
            if (atEnd() || src[i] != ':') fail("Expected ':' after key '$key'")
            i++

            entries[key] = parseValue()

            skipWhitespace()
            when {
                atEnd() -> fail("Unterminated object")
                src[i] == ',' -> i++
                src[i] == '}' -> { i++; return JsonValue.Obj(entries) }
                else -> fail("Expected ',' or '}'")
            }
        }
    }

    private fun parseArray(): JsonValue.Arr {
        i++ // '['
        val items = ArrayList<JsonValue>()
        skipWhitespace()

        if (i < src.length && src[i] == ']') {
            i++
            return JsonValue.Arr(items)
        }

        while (true) {
            items += parseValue()
            skipWhitespace()
            when {
                atEnd() -> fail("Unterminated array")
                src[i] == ',' -> i++
                src[i] == ']' -> { i++; return JsonValue.Arr(items) }
                else -> fail("Expected ',' or ']'")
            }
        }
    }

    private fun parseString(): String {
        i++ // opening quote
        val out = StringBuilder()

        while (true) {
            if (atEnd()) fail("Unterminated string")
            when (val c = src[i]) {
                '"' -> { i++; return out.toString() }
                '\\' -> {
                    i++
                    if (atEnd()) fail("Unterminated escape")
                    when (val esc = src[i]) {
                        '"' -> out.append('"')
                        '\\' -> out.append('\\')
                        '/' -> out.append('/')
                        'b' -> out.append('\b')
                        'f' -> out.append('')
                        'n' -> out.append('\n')
                        'r' -> out.append('\r')
                        't' -> out.append('\t')
                        'u' -> {
                            if (i + 4 >= src.length) fail("Truncated \\u escape")
                            val hex = src.substring(i + 1, i + 5)
                            val code = hex.toIntOrNull(16) ?: fail("Bad \\u escape '$hex'")
                            out.append(code.toChar())
                            i += 4
                        }
                        else -> fail("Unknown escape '\\$esc'")
                    }
                    i++
                }
                else -> { out.append(c); i++ }
            }
        }
    }

    private fun parseNumber(): JsonValue.Num {
        val start = i
        if (src[i] == '-') i++
        while (i < src.length && src[i].isDigit()) i++
        if (i < src.length && src[i] == '.') {
            i++
            while (i < src.length && src[i].isDigit()) i++
        }
        if (i < src.length && (src[i] == 'e' || src[i] == 'E')) {
            i++
            if (i < src.length && (src[i] == '+' || src[i] == '-')) i++
            while (i < src.length && src[i].isDigit()) i++
        }
        val text = src.substring(start, i)
        return JsonValue.Num(text.toDoubleOrNull() ?: fail("Bad number '$text'"))
    }
}

private fun Char.isJsonWhitespace() = this == ' ' || this == '\n' || this == '\r' || this == '\t'

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

/** Serialises a value. Used for request bodies, so compact rather than pretty. */
fun writeJson(value: JsonValue): String = StringBuilder().also { write(value, it) }.toString()

private fun write(value: JsonValue, out: StringBuilder) {
    when (value) {
        is JsonValue.Null -> out.append("null")
        is JsonValue.Bool -> out.append(if (value.value) "true" else "false")
        is JsonValue.Str -> writeString(value.value, out)
        is JsonValue.Num -> {
            val d = value.value
            // An integral double must not serialise as "42.0" — the API's
            // integer validators reject it.
            if (d == d.toLong().toDouble() && !d.isInfinite()) out.append(d.toLong()) else out.append(d)
        }
        is JsonValue.Arr -> {
            out.append('[')
            value.items.forEachIndexed { index, item ->
                if (index > 0) out.append(',')
                write(item, out)
            }
            out.append(']')
        }
        is JsonValue.Obj -> {
            out.append('{')
            var first = true
            for ((key, item) in value.entries) {
                if (!first) out.append(',')
                first = false
                writeString(key, out)
                out.append(':')
                write(item, out)
            }
            out.append('}')
        }
    }
}

private fun writeString(text: String, out: StringBuilder) {
    out.append('"')
    for (c in text) {
        when {
            c == '"' -> out.append("\\\"")
            c == '\\' -> out.append("\\\\")
            c == '\n' -> out.append("\\n")
            c == '\r' -> out.append("\\r")
            c == '\t' -> out.append("\\t")
            c < ' ' -> out.append("\\u").append(c.code.toString(16).padStart(4, '0'))
            else -> out.append(c)
        }
    }
    out.append('"')
}

// ---------------------------------------------------------------------------
// Building request bodies
// ---------------------------------------------------------------------------

/**
 * Builds a JSON object from Kotlin values.
 *
 * A `null` value is **omitted**, not written as JSON null. That distinction is
 * load-bearing against a PATCH endpoint: leaving a field out means "don't
 * change it", while sending null means "clear it". Use [jsonNull] when clearing
 * is what you actually mean.
 */
fun jsonOf(vararg pairs: Pair<String, Any?>): JsonValue.Obj =
    JsonValue.Obj(
        pairs.mapNotNull { (key, value) -> value?.let { key to it.toJson() } }.toMap(),
    )

/** An explicit JSON null, for when clearing a field is the intent. */
val jsonNull: JsonValue = JsonValue.Null

@Suppress("UNCHECKED_CAST")
private fun Any.toJson(): JsonValue = when (this) {
    is JsonValue -> this
    is String -> JsonValue.Str(this)
    is Boolean -> JsonValue.Bool(this)
    is Int -> JsonValue.Num(toDouble())
    is Long -> JsonValue.Num(toDouble())
    is Double -> JsonValue.Num(this)
    is List<*> -> JsonValue.Arr(mapNotNull { it?.toJson() })
    is Map<*, *> -> JsonValue.Obj((this as Map<String, Any?>).mapNotNull { (k, v) -> v?.let { k to it.toJson() } }.toMap())
    else -> JsonValue.Str(toString())
}
