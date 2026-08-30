package com.vrbo.shared.model

import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.arr
import com.vrbo.shared.json.bool
import com.vrbo.shared.json.double
import com.vrbo.shared.json.doubleOrNull
import com.vrbo.shared.json.get
import com.vrbo.shared.json.int
import com.vrbo.shared.json.intOrNull
import com.vrbo.shared.json.list
import com.vrbo.shared.json.nested
import com.vrbo.shared.json.str
import com.vrbo.shared.json.strOrNull
import com.vrbo.shared.json.strings

/**
 * Listings.
 *
 * Two shapes, because the API returns two and conflating them is how a search
 * screen ends up making 40 detail requests:
 *
 *   [PropertySummary] — what a search card needs. Comes back inside search
 *                       results, wishlists and related-listing rails.
 *   [PropertyDetail]  — the listing page. One request, everything on it.
 *
 * `bathrooms` is a Double because half-baths are real and 2.5 is a number the
 * server sends. `lat`/`lng` are nullable because a listing can be saved before
 * it is geocoded.
 */

data class Photo(
    val id: String,
    val url: String,
    val caption: String?,
    val room: String?,
    val position: Int,
    val width: Int,
    val height: Int,
) {
    /** Aspect ratio for a placeholder, so the grid does not reflow on load. */
    val aspect: Float get() = if (height > 0) width.toFloat() / height else 3f / 2f

    companion object {
        fun from(json: JsonValue) = Photo(
            id = json.str("id"),
            url = json.str("url"),
            caption = json.strOrNull("caption"),
            room = json.strOrNull("room"),
            position = json.int("position"),
            width = json.int("width", 1600),
            height = json.int("height", 1067),
        )
    }
}

data class Amenity(
    val id: String,
    val code: String,
    val label: String,
    val category: String,
    val filterable: Boolean,
    val icon: String?,
    val note: String?,
) {
    companion object {
        fun from(json: JsonValue) = Amenity(
            id = json.str("id"),
            code = json.str("code"),
            label = json.str("label"),
            category = json.str("category"),
            filterable = json.bool("filterable"),
            icon = json.strOrNull("icon"),
            note = json.strOrNull("note"),
        )
    }
}

data class Bed(val type: String, val count: Int) {
    companion object {
        fun from(json: JsonValue) = Bed(json.str("type"), json.int("count", 1))
    }
}

data class BedroomConfig(
    val id: String,
    val name: String,
    val position: Int,
    val beds: List<Bed>,
) {
    /** "1 king · 1 sofa bed" */
    val summary: String
        get() = beds.joinToString(" · ") { "${it.count} ${it.type.replace('_', ' ')}" }

    companion object {
        fun from(json: JsonValue) = BedroomConfig(
            id = json.str("id"),
            name = json.str("name"),
            position = json.int("position"),
            beds = json.list("beds") { Bed.from(it) },
        )
    }
}

data class HouseRules(
    val checkInFrom: String,
    val checkInTo: String,
    val checkOutBy: String,
    val petsAllowed: Boolean,
    val petFee: Int,
    val maxPets: Int,
    val smokingAllowed: Boolean,
    val eventsAllowed: Boolean,
    val childrenWelcome: Boolean,
    val quietHoursFrom: String?,
    val quietHoursTo: String?,
    val additionalRules: String?,
) {
    companion object {
        fun from(json: JsonValue) = HouseRules(
            checkInFrom = json.str("checkInFrom"),
            checkInTo = json.str("checkInTo"),
            checkOutBy = json.str("checkOutBy"),
            petsAllowed = json.bool("petsAllowed"),
            petFee = json.int("petFee"),
            maxPets = json.int("maxPets"),
            smokingAllowed = json.bool("smokingAllowed"),
            eventsAllowed = json.bool("eventsAllowed"),
            childrenWelcome = json.bool("childrenWelcome", true),
            quietHoursFrom = json.strOrNull("quietHoursFrom"),
            quietHoursTo = json.strOrNull("quietHoursTo"),
            additionalRules = json.strOrNull("additionalRules"),
        )
    }
}

data class StayRule(
    val minNights: Int,
    val maxNights: Int,
    val advanceNoticeDays: Int,
    val bookingWindowDays: Int,
    /** Empty means any day. Values are 0=Sunday…6=Saturday. */
    val checkInDays: List<Int>,
    val checkOutDays: List<Int>,
    val turnoverDays: Int,
) {
    companion object {
        fun from(json: JsonValue) = StayRule(
            minNights = json.int("minNights", 1),
            maxNights = json.int("maxNights", 365),
            advanceNoticeDays = json.int("advanceNoticeDays"),
            bookingWindowDays = json.int("bookingWindowDays", 365),
            checkInDays = json.arr("checkInDays").mapNotNull { it.asDoubleOrNull()?.toInt() },
            checkOutDays = json.arr("checkOutDays").mapNotNull { it.asDoubleOrNull()?.toInt() },
            turnoverDays = json.int("turnoverDays"),
        )
    }
}

private fun JsonValue.asDoubleOrNull(): Double? = (this as? JsonValue.Num)?.value

data class Fee(
    val id: String,
    val code: String,
    val label: String,
    val calculation: String,
    val value: Int,
    val taxable: Boolean,
    val appliesAboveGuests: Int?,
    val refundable: Boolean,
    val enabled: Boolean,
) {
    companion object {
        fun from(json: JsonValue) = Fee(
            id = json.str("id"),
            code = json.str("code"),
            label = json.str("label"),
            calculation = json.str("calculation"),
            value = json.int("value"),
            taxable = json.bool("taxable"),
            appliesAboveGuests = json.intOrNull("appliesAboveGuests"),
            refundable = json.bool("refundable"),
            enabled = json.bool("enabled", true),
        )
    }
}

data class Tax(
    val id: String,
    val code: String,
    val label: String,
    val calculation: String,
    val value: Int,
    val appliesTo: List<String>,
    val enabled: Boolean,
) {
    companion object {
        fun from(json: JsonValue) = Tax(
            id = json.str("id"),
            code = json.str("code"),
            label = json.str("label"),
            calculation = json.str("calculation"),
            value = json.int("value"),
            appliesTo = json.strings("appliesTo"),
            enabled = json.bool("enabled", true),
        )
    }
}

data class Promotion(
    val id: String,
    val kind: String,
    val label: String,
    val value: Int,
    val startsOn: String?,
    val endsOn: String?,
    val active: Boolean,
) {
    companion object {
        fun from(json: JsonValue) = Promotion(
            id = json.str("id"),
            kind = json.str("kind"),
            label = json.str("label"),
            value = json.int("value"),
            startsOn = json.strOrNull("startsOn"),
            endsOn = json.strOrNull("endsOn"),
            active = json.bool("active", true),
        )
    }
}

data class CancellationTier(
    val daysBeforeCheckIn: Int,
    val refundPct: Int,
    val label: String,
) {
    companion object {
        fun from(json: JsonValue) = CancellationTier(
            daysBeforeCheckIn = json.int("daysBeforeCheckIn"),
            refundPct = json.int("refundPct"),
            label = json.str("label"),
        )
    }
}

data class CancellationPolicy(
    val id: String,
    val code: String,
    val label: String,
    val description: String,
    val tiers: List<CancellationTier>,
) {
    companion object {
        fun from(json: JsonValue) = CancellationPolicy(
            id = json.str("id"),
            code = json.str("code"),
            label = json.str("label"),
            description = json.str("description"),
            tiers = json.list("tiers") { CancellationTier.from(it) },
        )
    }
}

data class HostProfile(
    val accountId: String,
    val displayName: String,
    val type: String,
    val memberSince: String,
    val supportEmail: String?,
    val supportPhone: String?,
    val listingCount: Int,
    val ownerFirstName: String,
    val ownerLastInitial: String,
    val ownerAvatarUrl: String?,
    val responseRate: Int?,
    val responseTimeLabel: String?,
) {
    val ownerName: String get() = "$ownerFirstName $ownerLastInitial".trim()

    companion object {
        fun from(json: JsonValue): HostProfile {
            val owner = json["owner"]
            return HostProfile(
                accountId = json.str("accountId"),
                displayName = json.str("displayName"),
                type = json.str("type"),
                memberSince = json.str("memberSince"),
                supportEmail = json.strOrNull("supportEmail"),
                supportPhone = json.strOrNull("supportPhone"),
                listingCount = json.int("listingCount"),
                ownerFirstName = owner.str("firstName"),
                ownerLastInitial = owner.str("lastInitial"),
                ownerAvatarUrl = owner.strOrNull("avatarUrl"),
                responseRate = json.intOrNull("responseRate"),
                responseTimeLabel = json.strOrNull("responseTimeLabel"),
            )
        }
    }
}

// ---------------------------------------------------------------------------

/** What a search card needs, and nothing more. */
data class PropertySummary(
    val id: String,
    val title: String,
    val propertyType: String,
    val city: String,
    val region: String,
    val country: String,
    val lat: Double?,
    val lng: Double?,
    val maxGuests: Int,
    val bedrooms: Int,
    val bathrooms: Double,
    val ratingAvg: Double,
    val ratingCount: Int,
    val instantBook: Boolean,
    val photos: List<String>,
    val photoCaptions: List<String>,
    val amenityCodes: List<String>,
    val baseNightlyRate: Int,
    val currency: String,
) {
    /** "Gatlinburg, Tennessee" */
    val location: String get() = listOf(city, region).filter { it.isNotBlank() }.joinToString(", ")

    /** "3 bed · 2.5 bath · sleeps 8" */
    val sleepsLine: String
        get() {
            val baths = if (bathrooms % 1.0 == 0.0) bathrooms.toInt().toString() else bathrooms.toString()
            return "$bedrooms bed · $baths bath · sleeps $maxGuests"
        }

    val hasRating: Boolean get() = ratingCount > 0

    companion object {
        fun from(json: JsonValue) = PropertySummary(
            id = json.str("id"),
            title = json.str("title"),
            propertyType = json.str("propertyType"),
            city = json.str("city"),
            region = json.str("region"),
            country = json.str("country"),
            lat = json.doubleOrNull("lat"),
            lng = json.doubleOrNull("lng"),
            maxGuests = json.int("maxGuests"),
            bedrooms = json.int("bedrooms"),
            bathrooms = json.double("bathrooms"),
            ratingAvg = json.double("ratingAvg"),
            ratingCount = json.int("ratingCount"),
            instantBook = json.bool("instantBook"),
            photos = json.arr("photos").mapNotNull { it["url"].asStringOrNull() },
            photoCaptions = json.arr("photos").map { it.str("caption") },
            amenityCodes = json.strings("amenityCodes"),
            baseNightlyRate = json.int("baseNightlyRate"),
            currency = json.str("currency").ifBlank { "USD" },
        )
    }
}

private fun JsonValue.asStringOrNull(): String? = (this as? JsonValue.Str)?.value

/** The full listing page — one request, everything on it. */
data class PropertyDetail(
    val id: String,
    val accountId: String,
    val reference: String,
    val title: String,
    val headline: String,
    val description: String,
    val propertyType: String,
    val spaceType: String,
    val status: String,
    val ratingAvg: Double,
    val ratingCount: Int,
    val maxGuests: Int,
    val bedrooms: Int,
    val beds: Int,
    val bathrooms: Double,
    val sizeSqft: Int?,
    val city: String,
    val region: String,
    val country: String,
    val lat: Double?,
    val lng: Double?,
    val locationPrecision: String,
    val timezone: String,
    val currency: String,
    val baseNightlyRate: Int,
    val cleaningFee: Int,
    val securityDeposit: Int,
    val instantBook: Boolean,
    val photos: List<Photo>,
    val amenities: List<Amenity>,
    val bedroomConfig: List<BedroomConfig>,
    val houseRules: HouseRules?,
    val stayRule: StayRule?,
    val fees: List<Fee>,
    val taxes: List<Tax>,
    val promotions: List<Promotion>,
    val cancellationPolicy: CancellationPolicy?,
    val host: HostProfile?,
    val reviews: ReviewSummary?,
    /** Present when the request carried dates. */
    val quote: Quote?,
    /** Wishlist ids this listing is already saved in. */
    val savedIn: List<String>,
) {
    val location: String get() = listOf(city, region).filter { it.isNotBlank() }.joinToString(", ")

    val isSaved: Boolean get() = savedIn.isNotEmpty()

    /** Grouped for the "What this place offers" sheet. */
    val amenitiesByCategory: Map<String, List<Amenity>>
        get() = amenities.groupBy { it.category }

    companion object {
        fun from(json: JsonValue): PropertyDetail {
            val p = json["property"]
            return PropertyDetail(
                id = p.str("id"),
                accountId = p.str("accountId"),
                reference = p.str("reference"),
                title = p.str("title"),
                headline = p.str("headline"),
                description = p.str("description"),
                propertyType = p.str("propertyType"),
                spaceType = p.str("spaceType"),
                status = p.str("status"),
                ratingAvg = p.double("ratingAvg"),
                ratingCount = p.int("ratingCount"),
                maxGuests = p.int("maxGuests"),
                bedrooms = p.int("bedrooms"),
                beds = p.int("beds"),
                bathrooms = p.double("bathrooms"),
                sizeSqft = p.intOrNull("sizeSqft"),
                city = p.str("city"),
                region = p.str("region"),
                country = p.str("country"),
                lat = p.doubleOrNull("lat"),
                lng = p.doubleOrNull("lng"),
                locationPrecision = p.str("locationPrecision"),
                timezone = p.str("timezone"),
                currency = p.str("currency").ifBlank { "USD" },
                baseNightlyRate = p.int("baseNightlyRate"),
                cleaningFee = p.int("cleaningFee"),
                securityDeposit = p.int("securityDeposit"),
                instantBook = p.bool("instantBook"),
                photos = json.list("photos") { Photo.from(it) },
                amenities = json.list("amenities") { Amenity.from(it) },
                bedroomConfig = json.list("bedroomConfig") { BedroomConfig.from(it) },
                houseRules = json.nested("houseRules") { HouseRules.from(it) },
                stayRule = json.nested("stayRule") { StayRule.from(it) },
                fees = json.list("fees") { Fee.from(it) },
                taxes = json.list("taxes") { Tax.from(it) },
                promotions = json.list("promotions") { Promotion.from(it) },
                cancellationPolicy = json.nested("cancellationPolicy") { CancellationPolicy.from(it) },
                host = json.nested("host") { HostProfile.from(it) },
                reviews = json.nested("reviews") { ReviewSummary.from(it) },
                quote = json.nested("quote") { Quote.from(it) },
                savedIn = json.strings("savedIn"),
            )
        }
    }
}

/** One search hit: the listing, plus a quote when the search carried dates. */
data class SearchResult(
    val property: PropertySummary,
    val quote: Quote?,
    val score: Double,
) {
    companion object {
        fun from(json: JsonValue) = SearchResult(
            property = PropertySummary.from(json["property"]),
            quote = json.nested("quote") { Quote.from(it) },
            score = json.double("score"),
        )
    }
}

data class SearchPage(
    val results: List<SearchResult>,
    val total: Int,
    val offset: Int,
    val limit: Int,
) {
    val hasMore: Boolean get() = offset + results.size < total

    companion object {
        fun from(json: JsonValue) = SearchPage(
            results = json.list("results") { SearchResult.from(it) },
            total = json.int("total"),
            offset = json.int("offset"),
            limit = json.int("limit", 20),
        )
    }
}
