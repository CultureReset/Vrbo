package com.vrbo.shared.model

import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.bool
import com.vrbo.shared.json.get
import com.vrbo.shared.json.int
import com.vrbo.shared.json.list
import com.vrbo.shared.json.str
import com.vrbo.shared.json.strOrNull
import com.vrbo.shared.json.strings

/**
 * Identity: who is signed in, and what they are allowed to do.
 *
 * A user is not "a traveler" or "a host" — they are a person who may be both,
 * and very often is. The same account books a beach house in March and manages
 * two cabins year-round. So the app never has a "host mode login": it has one
 * session, and a host area that appears when [Session.isHost] is true.
 */

data class User(
    val id: String,
    val email: String,
    val firstName: String,
    val lastName: String,
    val phone: String?,
    val avatarUrl: String?,
    val roles: List<String>,
    val locale: String,
    val currency: String,
    val emailVerified: Boolean,
    val phoneVerified: Boolean,
    val identityVerified: Boolean,
    val status: String,
    val createdAt: String,
) {
    val fullName: String get() = "$firstName $lastName".trim()

    /** Two letters for the avatar fallback. */
    val initials: String
        get() = listOf(firstName, lastName)
            .mapNotNull { it.firstOrNull()?.uppercase() }
            .joinToString("")
            .ifBlank { "?" }

    val isAdmin: Boolean get() = roles.contains("admin")

    companion object {
        fun from(json: JsonValue) = User(
            id = json.str("id"),
            email = json.str("email"),
            firstName = json.str("firstName"),
            lastName = json.str("lastName"),
            phone = json.strOrNull("phone"),
            avatarUrl = json.strOrNull("avatarUrl"),
            roles = json.strings("roles"),
            locale = json.str("locale").ifBlank { "en-US" },
            currency = json.str("currency").ifBlank { "USD" },
            emailVerified = json.strOrNull("emailVerifiedAt") != null,
            phoneVerified = json.strOrNull("phoneVerifiedAt") != null,
            identityVerified = json.strOrNull("identityVerifiedAt") != null,
            status = json.str("status"),
            createdAt = json.str("createdAt"),
        )
    }
}

/**
 * A partner account the signed-in user belongs to.
 *
 * `role` is the membership role, and it gates writes. `propertyIds` is the
 * scope: a coordinator on two of twelve listings sees those two, everywhere —
 * calendar, reservations, inbox, housekeeping. Empty means the whole account.
 */
data class AccountMembership(
    val id: String,
    val displayName: String,
    val type: String,
    val role: String,
    val propertyIds: List<String>,
    val currency: String,
    val status: String,
    val listingCount: Int,
) {
    val canWrite: Boolean get() = role == "owner" || role == "admin" || role == "manager"
    val canManageTeam: Boolean get() = role == "owner" || role == "admin"
    val canPayout: Boolean get() = role == "owner" || role == "admin"

    /** True when this member only sees part of the account. */
    val isScoped: Boolean get() = propertyIds.isNotEmpty()

    companion object {
        fun from(json: JsonValue) = AccountMembership(
            id = json.str("id"),
            displayName = json.str("displayName"),
            type = json.str("type"),
            role = json.str("role").ifBlank { "member" },
            propertyIds = json.strings("propertyIds"),
            currency = json.str("currency").ifBlank { "USD" },
            status = json.str("status"),
            listingCount = json.int("listingCount"),
        )
    }
}

/**
 * The whole answer to "who is this and what should I show them".
 *
 * Fetched once on launch from `/api/auth/me` and after every sign-in. The
 * unread counts come with it, so the bottom bar can draw its badges without a
 * second call on cold start.
 */
data class Session(
    val user: User?,
    val accounts: List<AccountMembership>,
    val travelerUnread: Int,
    val hostUnread: Int,
) {
    val isSignedIn: Boolean get() = user != null

    /** The host area exists for this user only if they belong to an account. */
    val isHost: Boolean get() = accounts.isNotEmpty()

    val isAdmin: Boolean get() = user?.isAdmin == true

    companion object {
        val signedOut = Session(null, emptyList(), 0, 0)

        fun from(json: JsonValue): Session {
            val unread = json["unread"]
            return Session(
                user = json["user"].takeIf { it is JsonValue.Obj }?.let { User.from(it) },
                accounts = json.list("accounts") { AccountMembership.from(it) },
                travelerUnread = unread.int("traveler"),
                hostUnread = unread.int("host"),
            )
        }
    }
}

/** What `/auth/login` and `/auth/signup` return. */
data class AuthResult(val token: String, val session: Session) {
    companion object {
        fun from(json: JsonValue) = AuthResult(
            token = json.str("token"),
            session = Session.from(json),
        )
    }
}

// --- Wishlists -------------------------------------------------------------

data class Wishlist(
    val id: String,
    val name: String,
    val itemCount: Int,
    val coverPhoto: String?,
    val propertyIds: List<String>,
    val isDefault: Boolean,
) {
    companion object {
        fun from(json: JsonValue) = Wishlist(
            id = json.str("id"),
            name = json.str("name"),
            itemCount = json.int("itemCount"),
            coverPhoto = json.strOrNull("coverPhoto"),
            propertyIds = json.strings("propertyIds"),
            isDefault = json.bool("isDefault"),
        )
    }
}

data class SavedSearch(
    val id: String,
    val name: String,
    val destination: String?,
    val checkIn: String?,
    val checkOut: String?,
    val guests: Guests,
    val query: Map<String, String>,
    val alertsEnabled: Boolean,
    val createdAt: String,
) {
    companion object {
        fun from(json: JsonValue) = SavedSearch(
            id = json.str("id"),
            name = json.str("name"),
            destination = json.strOrNull("destination"),
            checkIn = json.strOrNull("checkIn"),
            checkOut = json.strOrNull("checkOut"),
            guests = Guests.from(json["guests"]),
            query = (json["query"] as? JsonValue.Obj)?.entries
                ?.mapNotNull { (k, v) -> (v as? JsonValue.Str)?.value?.let { k to it } }
                ?.toMap()
                .orEmpty(),
            alertsEnabled = json.bool("alertsEnabled"),
            createdAt = json.str("createdAt"),
        )
    }
}

/** A destination card on the home screen. */
data class Destination(
    val city: String,
    val region: String,
    val country: String,
    val listings: Int,
    /** The cheapest base rate in this place, for the "from $215" line. */
    val fromRate: Int,
    val photo: String?,
) {
    /** "Gatlinburg, Tennessee" */
    val name: String get() = listOf(city, region).filter { it.isNotBlank() }.joinToString(", ")

    /** "12 places to stay" */
    val listingsLabel: String get() = if (listings == 1) "1 place to stay" else "$listings places to stay"

    /** The search this card runs when tapped. */
    val searchTerm: String get() = city

    companion object {
        fun from(json: JsonValue) = Destination(
            city = json.str("city"),
            region = json.str("region"),
            country = json.str("country"),
            listings = json.int("listings"),
            fromRate = json.int("fromRate"),
            photo = json.strOrNull("photo"),
        )
    }
}
