package com.vrbo.shared.state

import com.vrbo.shared.format.Dates
import com.vrbo.shared.model.Guests

/**
 * Everything the search screen can ask for, as one immutable value.
 *
 * Filters as a data class rather than a dozen fields on a ViewModel buys three
 * things that matter on a phone:
 *
 *  - **The back button works.** The filter sheet edits a copy; Cancel discards
 *    it by not assigning. There is no undo logic anywhere.
 *  - **The chip row is derivable.** [activeChips] reads the filters, so the
 *    "3 filters" badge can never disagree with what is actually applied.
 *  - **It is testable.** Query building, clearing and counting are pure
 *    functions with no Android in sight.
 */
data class SearchFilters(
    val destination: String = "",
    val checkIn: String? = null,
    val checkOut: String? = null,
    val guests: Guests = Guests(),
    val minPrice: Int? = null,
    val maxPrice: Int? = null,
    val propertyTypes: List<String> = emptyList(),
    val amenities: List<String> = emptyList(),
    val bedrooms: Int? = null,
    val bathrooms: Int? = null,
    val instantBook: Boolean = false,
    val petsAllowed: Boolean = false,
    val minRating: Double? = null,
    val sort: String = "recommended",
    /** Map-viewport search, when the user has panned. */
    val bounds: MapBounds? = null,
) {
    val hasDates: Boolean get() = checkIn != null && checkOut != null

    val nights: Int get() = if (hasDates) Dates.nightsBetween(checkIn!!, checkOut!!) else 0

    /**
     * How many filters are on, for the badge on the Filters button.
     *
     * Deliberately excludes destination, dates and guests — those live in the
     * search bar and are always visible, so counting them makes the badge say
     * "3" on a search with no filters at all.
     */
    val activeCount: Int
        get() = listOf(
            minPrice != null || maxPrice != null,
            propertyTypes.isNotEmpty(),
            amenities.isNotEmpty(),
            bedrooms != null,
            bathrooms != null,
            instantBook,
            petsAllowed,
            minRating != null,
        ).count { it }

    val hasFilters: Boolean get() = activeCount > 0

    /** The chips shown above the results, each with what tapping ✕ clears. */
    fun activeChips(): List<FilterChip> = buildList {
        if (minPrice != null || maxPrice != null) {
            add(FilterChip("price", priceLabel()) { copy(minPrice = null, maxPrice = null) })
        }
        propertyTypes.forEach { type ->
            add(FilterChip("type:$type", type.replace('_', ' ').replaceFirstChar { it.uppercase() }) {
                copy(propertyTypes = propertyTypes - type)
            })
        }
        bedrooms?.let { add(FilterChip("bedrooms", "$it+ bedrooms") { copy(bedrooms = null) }) }
        bathrooms?.let { add(FilterChip("bathrooms", "$it+ bathrooms") { copy(bathrooms = null) }) }
        if (instantBook) add(FilterChip("instant", "Instant Book") { copy(instantBook = false) })
        if (petsAllowed) add(FilterChip("pets", "Pets allowed") { copy(petsAllowed = false) })
        minRating?.let { add(FilterChip("rating", "$it+ stars") { copy(minRating = null) }) }
        amenities.forEach { code ->
            add(FilterChip("amenity:$code", code.replace('_', ' ').replaceFirstChar { it.uppercase() }) {
                copy(amenities = amenities - code)
            })
        }
    }

    private fun priceLabel(): String = when {
        minPrice != null && maxPrice != null -> "$${minPrice / 100}–$${maxPrice / 100}"
        minPrice != null -> "$${minPrice / 100}+"
        else -> "Under $${maxPrice!! / 100}"
    }

    /** Clears the filter sheet, keeping the search bar's destination and dates. */
    fun clearFilters(): SearchFilters = SearchFilters(
        destination = destination,
        checkIn = checkIn,
        checkOut = checkOut,
        guests = guests,
        sort = sort,
    )

    fun toggleAmenity(code: String): SearchFilters =
        copy(amenities = if (code in amenities) amenities - code else amenities + code)

    fun togglePropertyType(type: String): SearchFilters =
        copy(propertyTypes = if (type in propertyTypes) propertyTypes - type else propertyTypes + type)

    /**
     * Sets a date. Picking a check-in **after** the current check-out clears
     * the check-out rather than producing a negative stay — which is what a
     * calendar UI should do when someone taps a later date first.
     */
    fun withCheckIn(date: String?): SearchFilters {
        val out = checkOut
        val invalid = date != null && out != null && Dates.nightsBetween(date, out) <= 0
        return copy(checkIn = date, checkOut = if (invalid) null else out)
    }

    fun withCheckOut(date: String?): SearchFilters = copy(checkOut = date)

    fun clearDates(): SearchFilters = copy(checkIn = null, checkOut = null)

    /** The query the API actually receives. Nulls are dropped by the client. */
    fun toQuery(): Map<String, Any?> = buildMap {
        put("destination", destination.ifBlank { null })
        put("checkIn", checkIn)
        put("checkOut", checkOut)
        putAll(guests.toQuery())
        put("minPrice", minPrice)
        put("maxPrice", maxPrice)
        put("propertyType", propertyTypes)
        put("amenity", amenities)
        put("bedrooms", bedrooms)
        put("bathrooms", bathrooms)
        put("instantBook", if (instantBook) "true" else null)
        put("petsAllowed", if (petsAllowed) "true" else null)
        put("minRating", minRating)
        put("sort", sort.takeIf { it != "recommended" })
        bounds?.let {
            put("swLat", it.swLat)
            put("swLng", it.swLng)
            put("neLat", it.neLat)
            put("neLng", it.neLng)
        }
    }

    /** The search bar's own summary line: "Destin · Oct 21 – 24 · 3 guests". */
    fun summary(): String = listOfNotNull(
        destination.ifBlank { "Anywhere" },
        if (hasDates) Dates.range(checkIn, checkOut) else "Any week",
        guests.label,
    ).joinToString(" · ")

    companion object {
        val sortOptions = listOf(
            "recommended" to "Recommended",
            "price_asc" to "Price: low to high",
            "price_desc" to "Price: high to low",
            "rating" to "Top rated",
            "newest" to "Newest",
        )
    }
}

/** A removable chip. The lambda returns the filters with it taken off. */
data class FilterChip(val key: String, val label: String, val remove: () -> SearchFilters)

data class MapBounds(val swLat: Double, val swLng: Double, val neLat: Double, val neLng: Double)
