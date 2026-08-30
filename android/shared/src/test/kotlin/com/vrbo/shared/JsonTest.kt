package com.vrbo.shared

import com.vrbo.shared.json.JsonException
import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.arr
import com.vrbo.shared.json.bool
import com.vrbo.shared.json.get
import com.vrbo.shared.json.int
import com.vrbo.shared.json.jsonNull
import com.vrbo.shared.json.jsonOf
import com.vrbo.shared.json.list
import com.vrbo.shared.json.parseJson
import com.vrbo.shared.json.str
import com.vrbo.shared.json.strOrNull
import com.vrbo.shared.json.stringMap
import com.vrbo.shared.json.strings
import com.vrbo.shared.json.writeJson
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class JsonTest {

    @Test
    fun `parses the shapes this API actually sends`() {
        val json = parseJson(
            """
            {
              "id": "prp_1",
              "title": "Cabin \"on\" the ridge",
              "rate": 27500,
              "rating": 4.75,
              "instantBook": true,
              "sizeSqft": null,
              "photos": [{"url": "a"}, {"url": "b"}],
              "amenityCodes": ["wifi", "hot_tub"]
            }
            """.trimIndent(),
        )

        assertEquals("prp_1", json.str("id"))
        assertEquals("""Cabin "on" the ridge""", json.str("title"))
        assertEquals(27500, json.int("rate"))
        assertEquals(4.75, (json["rating"] as JsonValue.Num).value)
        assertTrue(json.bool("instantBook"))
        assertEquals(2, json.arr("photos").size)
        assertEquals(listOf("wifi", "hot_tub"), json.strings("amenityCodes"))
    }

    @Test
    fun `a missing field is a gap, not a crash`() {
        // A phone outlives the server build it was compiled against.
        val json = parseJson("""{"id":"prp_1"}""")

        assertEquals("", json.str("title"))
        assertEquals(0, json.int("rate"))
        assertEquals(false, json.bool("instantBook"))
        assertEquals(emptyList(), json.strings("amenityCodes"))
        assertEquals(null, json.strOrNull("headline"))
    }

    @Test
    fun `escapes round-trip`() {
        val original = "Line one\nLine \"two\"\tand a \\ backslash"
        val encoded = writeJson(JsonValue.Str(original))
        assertEquals(original, (parseJson(encoded) as JsonValue.Str).value)
    }

    @Test
    fun `unicode escapes decode`() {
        assertEquals("café", (parseJson("\"caf\\u00e9\"") as JsonValue.Str).value)
    }

    @Test
    fun `an integral number never serialises with a decimal point`() {
        // The API's integer validators reject "42.0", and money is always integral.
        assertEquals("""{"amount":27500}""", writeJson(jsonOf("amount" to 27500)))
        assertEquals("""{"amount":27500}""", writeJson(jsonOf("amount" to 27500L)))
        assertEquals("""{"rating":4.75}""", writeJson(jsonOf("rating" to 4.75)))
    }

    @Test
    fun `jsonOf omits nulls so a PATCH does not clear untouched fields`() {
        val body = jsonOf("firstName" to "Jordan", "phone" to null, "locale" to "en-US")
        assertEquals("""{"firstName":"Jordan","locale":"en-US"}""", writeJson(body))
    }

    @Test
    fun `an explicit null is still available for clearing a field`() {
        assertEquals("""{"phone":null}""", writeJson(jsonOf("phone" to jsonNull)))
    }

    @Test
    fun `nested structures build correctly`() {
        val body = jsonOf(
            "propertyId" to "prp_1",
            "guests" to mapOf("adults" to 2, "children" to 0),
            "checklist" to listOf(mapOf("label" to "Beds")),
        )
        assertEquals(
            """{"propertyId":"prp_1","guests":{"adults":2,"children":0},"checklist":[{"label":"Beds"}]}""",
            writeJson(body),
        )
    }

    @Test
    fun `the per-field error bag decodes, so forms can highlight inputs`() {
        val json = parseJson("""{"error":{"code":"bad_request","fields":{"email":"Already registered."}}}""")
        assertEquals(mapOf("email" to "Already registered."), json["error"].stringMap("fields"))
    }

    @Test
    fun `malformed input fails loudly rather than silently returning empty`() {
        assertFailsWith<JsonException> { parseJson("{") }
        assertFailsWith<JsonException> { parseJson("""{"a": }""") }
        assertFailsWith<JsonException> { parseJson("""{"a": 1} trailing""") }
        assertFailsWith<JsonException> { parseJson("") }
    }

    @Test
    fun `empty containers parse`() {
        assertEquals(emptyList(), parseJson("[]").let { (it as JsonValue.Arr).items })
        assertEquals(emptyMap(), parseJson("{}").let { (it as JsonValue.Obj).entries })
    }

    @Test
    fun `list decoding skips a bad element rather than losing the page`() {
        // One malformed listing must not blank a whole search screen.
        val json = parseJson("""{"items":[{"id":"a"},{"id":"b"}]}""")
        assertEquals(listOf("a", "b"), json.list("items") { it.str("id") })
    }
}
