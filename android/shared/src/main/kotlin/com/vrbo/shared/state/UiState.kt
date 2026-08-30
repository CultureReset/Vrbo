package com.vrbo.shared.state

import com.vrbo.shared.model.Guests
import com.vrbo.shared.model.PropertyDetail
import com.vrbo.shared.model.Quote
import com.vrbo.shared.net.ApiException
import com.vrbo.shared.net.NetworkException

/**
 * The four states any screen can be in, as one type.
 *
 * Every loading screen in this app renders from a `when` over [UiState], which
 * is how the impossible combinations stop existing: there is no way to be
 * loading *and* showing an error, or to have data *and* an empty state, because
 * the type does not allow it. That family of bug — a spinner over stale
 * content, an error toast behind a loaded list — is a state-modelling bug, and
 * this is the fix.
 */
sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>

    /** Content, with a flag for a background refresh under a pull-to-refresh. */
    data class Content<T>(val value: T, val refreshing: Boolean = false) : UiState<T>

    /** Loaded successfully, and there is genuinely nothing — not a failure. */
    data class Empty(val title: String, val body: String? = null) : UiState<Nothing>

    data class Failure(
        val message: String,
        val retryable: Boolean = true,
        val fields: Map<String, String> = emptyMap(),
    ) : UiState<Nothing>

    val dataOrNull: T? get() = (this as? Content)?.value
    val isLoading: Boolean get() = this is Loading
}

fun <T, R> UiState<T>.map(transform: (T) -> R): UiState<R> = when (this) {
    is UiState.Content -> UiState.Content(transform(value), refreshing)
    is UiState.Loading -> UiState.Loading
    is UiState.Empty -> this
    is UiState.Failure -> this
}

/**
 * Turns a thrown exception into something a person can read and act on.
 *
 * The three cases the UI needs to distinguish:
 *
 *  - **Offline.** Retryable, and the message should say so — "You're offline"
 *    is actionable, "Something went wrong" is not.
 *  - **Validation.** Carries the per-field bag, so a form highlights the field
 *    rather than showing a banner the user has to map back to an input.
 *  - **Everything else.** The server's own message, which is written for a
 *    person; falling back to a generic string only when there isn't one.
 */
fun Throwable.toFailure(): UiState.Failure = when (this) {
    is NetworkException -> UiState.Failure(
        message = "You're offline. Check your connection and try again.",
        retryable = true,
    )
    is ApiException -> UiState.Failure(
        message = message,
        retryable = isRetryable,
        fields = fields,
    )
    else -> UiState.Failure(
        message = message ?: "Something went wrong.",
        retryable = true,
    )
}

/** Wraps a call so a screen never has to write the same try/catch. */
inline fun <T> loadState(
    emptyWhen: (T) -> Boolean = { false },
    emptyTitle: String = "Nothing here yet",
    emptyBody: String? = null,
    block: () -> T,
): UiState<T> = try {
    val value = block()
    if (emptyWhen(value)) UiState.Empty(emptyTitle, emptyBody) else UiState.Content(value)
} catch (e: Throwable) {
    e.toFailure()
}

// ---------------------------------------------------------------------------
// The booking flow
// ---------------------------------------------------------------------------

/**
 * Where the user is in checkout, as one value.
 *
 * The flow is a **wizard on a phone** — one decision per screen, back always
 * meaning back a step — so the step is explicit rather than inferred from which
 * fields happen to be filled. Inferring it is how you end up on the payment
 * screen with no dates.
 */
enum class BookingStep {
    DATES,
    GUESTS,
    REVIEW,
    PAY,
    CONFIRMED;

    val progress: Float get() = (ordinal + 1) / entries.size.toFloat()

    val title: String
        get() = when (this) {
            DATES -> "When are you going?"
            GUESTS -> "Who's coming?"
            REVIEW -> "Review your stay"
            PAY -> "Confirm and pay"
            CONFIRMED -> "You're booked"
        }
}

data class BookingFlow(
    val property: PropertyDetail? = null,
    val step: BookingStep = BookingStep.DATES,
    val dates: DateSelection = DateSelection(),
    val guests: Guests = Guests(),
    val message: String = "",
    val quote: Quote? = null,
    val quoting: Boolean = false,
    val submitting: Boolean = false,
    val error: String? = null,
    val bookingId: String? = null,
    val bookingReference: String? = null,
) {
    /**
     * Whether the primary button is enabled.
     *
     * `PAY` is gated on `quote.isBookable`, not just on a quote existing: the
     * server may have returned a quote *with errors* (dates gone, minimum not
     * met), and that must not be payable.
     */
    val canAdvance: Boolean
        get() = when (step) {
            BookingStep.DATES -> dates.isComplete
            BookingStep.GUESTS -> guests.counted >= 1 && (property == null || guests.counted <= property.maxGuests)
            BookingStep.REVIEW -> quote?.isBookable == true
            BookingStep.PAY -> quote?.isBookable == true && !submitting
            BookingStep.CONFIRMED -> true
        }

    /** The label on the primary button, which changes meaningfully per step. */
    val primaryLabel: String
        get() = when (step) {
            BookingStep.DATES -> "Next"
            BookingStep.GUESTS -> "Next"
            BookingStep.REVIEW -> if (property?.instantBook == true) "Continue to payment" else "Continue"
            BookingStep.PAY -> when {
                submitting -> "Confirming…"
                property?.instantBook == false -> "Request to book"
                else -> quote?.let { "Pay ${it.formatDueNow()}" } ?: "Confirm"
            }
            BookingStep.CONFIRMED -> "View your trip"
        }

    /**
     * Why the guest count is refused, if it is.
     *
     * Infants do not count toward occupancy — the server agrees, and a family
     * being told "8 guests maximum" while holding a sleeping baby is exactly
     * the kind of thing that loses a booking.
     */
    val guestError: String?
        get() {
            val max = property?.maxGuests ?: return null
            return if (guests.counted > max) "This place sleeps $max." else null
        }

    val petError: String?
        get() {
            val rules = property?.houseRules ?: return null
            return when {
                guests.pets > 0 && !rules.petsAllowed -> "This place doesn't take pets."
                guests.pets > rules.maxPets && rules.maxPets > 0 -> "Up to ${rules.maxPets} pets here."
                else -> null
            }
        }

    fun next(): BookingFlow = when (step) {
        BookingStep.DATES -> copy(step = BookingStep.GUESTS)
        BookingStep.GUESTS -> copy(step = BookingStep.REVIEW)
        BookingStep.REVIEW -> copy(step = BookingStep.PAY)
        BookingStep.PAY -> copy(step = BookingStep.CONFIRMED)
        BookingStep.CONFIRMED -> this
    }

    /** Back from the first step means leaving the flow — hence the null. */
    fun back(): BookingFlow? = when (step) {
        BookingStep.DATES -> null
        BookingStep.GUESTS -> copy(step = BookingStep.DATES)
        BookingStep.REVIEW -> copy(step = BookingStep.GUESTS)
        BookingStep.PAY -> copy(step = BookingStep.REVIEW)
        // Once booked, back does not un-book.
        BookingStep.CONFIRMED -> null
    }
}
