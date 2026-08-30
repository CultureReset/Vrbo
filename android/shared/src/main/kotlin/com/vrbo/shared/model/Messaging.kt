package com.vrbo.shared.model

import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.get
import com.vrbo.shared.json.int
import com.vrbo.shared.json.list
import com.vrbo.shared.json.str
import com.vrbo.shared.json.strOrNull

/**
 * Messaging and reviews.
 *
 * A conversation is always **about** something — a reservation, or an enquiry
 * about a listing. There is no free-floating chat, which is what lets the
 * thread header show the stay and the message screen offer "Approve request"
 * inline instead of sending the host off to another tab.
 */

data class Conversation(
    val id: String,
    val propertyId: String?,
    val accountId: String,
    val travelerId: String,
    val bookingId: String?,
    val subject: String,
    val lastMessageAt: String,
    val lastMessagePreview: String,
    val travelerUnread: Int,
    val hostUnread: Int,
    val status: String,
) {
    companion object {
        fun from(json: JsonValue) = Conversation(
            id = json.str("id"),
            propertyId = json.strOrNull("propertyId"),
            accountId = json.str("accountId"),
            travelerId = json.str("travelerId"),
            bookingId = json.strOrNull("bookingId"),
            subject = json.str("subject"),
            lastMessageAt = json.str("lastMessageAt"),
            lastMessagePreview = json.str("lastMessagePreview"),
            travelerUnread = json.int("travelerUnread"),
            hostUnread = json.int("hostUnread"),
            status = json.str("status"),
        )
    }
}

/**
 * An inbox row.
 *
 * The server resolves `title`, `subtitle` and `photo` per audience: a traveler
 * sees the host's name, a host sees the guest's. The client renders one row
 * type either way, which is why the traveler and host inboxes are the same
 * composable with a different endpoint behind it.
 */
data class InboxEntry(
    val conversation: Conversation,
    val title: String,
    val subtitle: String,
    val photo: String?,
    val unread: Int,
) {
    val hasUnread: Boolean get() = unread > 0

    companion object {
        fun from(json: JsonValue) = InboxEntry(
            conversation = Conversation.from(json["conversation"]),
            title = json.str("title"),
            subtitle = json.str("subtitle"),
            photo = json.strOrNull("photo"),
            unread = json.int("unread"),
        )
    }
}

data class Message(
    val id: String,
    val conversationId: String,
    val senderId: String?,
    val senderName: String,
    val senderAvatarUrl: String?,
    /** `traveler`, `host` or `system`. System notes render centred and muted. */
    val audience: String,
    val body: String,
    val createdAt: String,
    val readAt: String?,
) {
    val isSystem: Boolean get() = audience == "system"

    companion object {
        fun from(json: JsonValue) = Message(
            id = json.str("id"),
            conversationId = json.str("conversationId"),
            senderId = json.strOrNull("senderId"),
            senderName = json.str("senderName"),
            senderAvatarUrl = json.strOrNull("senderAvatarUrl"),
            audience = json.str("audience"),
            body = json.str("body"),
            createdAt = json.str("createdAt"),
            readAt = json.strOrNull("readAt"),
        )
    }
}

/** A thread, with everything the header needs. */
data class Thread(
    val conversation: Conversation,
    val messages: List<Message>,
    val title: String,
    val subtitle: String,
    val photo: String?,
    val booking: Booking?,
    val property: BookingProperty?,
) {
    companion object {
        fun from(json: JsonValue) = Thread(
            conversation = Conversation.from(json["conversation"]),
            messages = json.list("messages") { Message.from(it) },
            title = json.str("title"),
            subtitle = json.str("subtitle"),
            photo = json.strOrNull("photo"),
            booking = json["booking"].takeIf { it is JsonValue.Obj }?.let { Booking.from(it) },
            property = json["property"].takeIf { it is JsonValue.Obj }?.let { BookingProperty.from(it) },
        )
    }
}

// --- Reviews ---------------------------------------------------------------

data class ReviewAuthor(
    val id: String,
    val firstName: String,
    val lastInitial: String,
    val avatarUrl: String?,
    val memberSince: String,
    val identityVerified: Boolean,
) {
    val name: String get() = "$firstName $lastInitial".trim()

    companion object {
        fun from(json: JsonValue) = ReviewAuthor(
            id = json.str("id"),
            firstName = json.str("firstName"),
            lastInitial = json.str("lastInitial"),
            avatarUrl = json.strOrNull("avatarUrl"),
            memberSince = json.str("memberSince"),
            identityVerified = json.str("identityVerified") == "true" || json["identityVerified"] == JsonValue.Bool(true),
        )
    }
}

data class Review(
    val id: String,
    val overall: Int,
    val categories: Map<String, Double>,
    val title: String,
    val body: String,
    val createdAt: String,
    val publishedAt: String?,
    val author: ReviewAuthor?,
    /** "5 nights · May 1, 2026" — resolved by the server. */
    val stayLabel: String,
    val response: String?,
    val respondedAt: String?,
    /** Set on the host's review list. */
    val propertyId: String?,
    val propertyTitle: String?,
) {
    val hasResponse: Boolean get() = !response.isNullOrBlank()

    companion object {
        fun from(json: JsonValue) = Review(
            id = json.str("id"),
            overall = json.int("overall"),
            categories = ratingMap(json["categories"]),
            title = json.str("title"),
            body = json.str("body"),
            createdAt = json.str("createdAt"),
            publishedAt = json.strOrNull("publishedAt"),
            author = json["author"].takeIf { it is JsonValue.Obj }?.let { ReviewAuthor.from(it) },
            stayLabel = json.str("stayLabel"),
            response = json.strOrNull("response"),
            respondedAt = json.strOrNull("respondedAt"),
            propertyId = json.strOrNull("propertyId"),
            propertyTitle = json.strOrNull("propertyTitle"),
        )
    }
}

/** The six category scores plus the histogram, as the listing page shows them. */
data class ReviewSummary(
    val average: Double,
    val count: Int,
    val categories: Map<String, Double>,
    /** Stars 1–5 → how many. Drives the distribution bars. */
    val distribution: Map<Int, Int>,
    val recent: List<Review>,
) {
    val hasReviews: Boolean get() = count > 0

    /** The share of reviews at each star, for the bar widths. */
    fun share(star: Int): Float =
        if (count == 0) 0f else (distribution[star] ?: 0).toFloat() / count

    companion object {
        val categoryOrder = listOf("cleanliness", "accuracy", "checkIn", "communication", "location", "value")

        fun categoryLabel(key: String): String = when (key) {
            "checkIn" -> "Check-in"
            else -> key.replaceFirstChar { it.uppercase() }
        }

        fun from(json: JsonValue) = ReviewSummary(
            average = (json["average"] as? JsonValue.Num)?.value ?: 0.0,
            count = json.int("count"),
            categories = ratingMap(json["categories"]),
            distribution = (json["distribution"] as? JsonValue.Obj)?.entries
                ?.mapNotNull { (k, v) -> k.toIntOrNull()?.let { star -> star to ((v as? JsonValue.Num)?.value?.toInt() ?: 0) } }
                ?.toMap()
                .orEmpty(),
            recent = json.list("recent") { Review.from(it) },
        )
    }
}

/** A stay awaiting a review, on the traveler's account screen. */
data class PendingReview(
    val bookingId: String,
    val propertyId: String,
    val propertyTitle: String,
    val photo: String?,
    val checkOut: String,
    val daysLeft: Int,
) {
    companion object {
        fun from(json: JsonValue) = PendingReview(
            bookingId = json.str("bookingId"),
            propertyId = json.str("propertyId"),
            propertyTitle = json.str("propertyTitle"),
            photo = json.strOrNull("photo"),
            checkOut = json.str("checkOut"),
            daysLeft = json.int("daysLeft"),
        )
    }
}

private fun ratingMap(json: JsonValue): Map<String, Double> =
    (json as? JsonValue.Obj)?.entries
        ?.mapNotNull { (k, v) -> (v as? JsonValue.Num)?.value?.let { k to it } }
        ?.toMap()
        .orEmpty()
