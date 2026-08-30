package com.vrbo.shared.repo

import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.asArray
import com.vrbo.shared.json.get
import com.vrbo.shared.json.int
import com.vrbo.shared.json.jsonOf
import com.vrbo.shared.json.str
import com.vrbo.shared.json.list
import com.vrbo.shared.model.Booking
import com.vrbo.shared.model.CalendarNight
import com.vrbo.shared.model.ChannelLink
import com.vrbo.shared.model.Earnings
import com.vrbo.shared.model.HostCalendar
import com.vrbo.shared.model.HostDashboard
import com.vrbo.shared.model.HostListing
import com.vrbo.shared.model.HostReservation
import com.vrbo.shared.model.HousekeepingBoard
import com.vrbo.shared.model.LosDiscount
import com.vrbo.shared.model.OnboardingProgress
import com.vrbo.shared.model.Payout
import com.vrbo.shared.model.PayoutMethod
import com.vrbo.shared.model.PropertyDetail
import com.vrbo.shared.model.RateRule
import com.vrbo.shared.model.Review
import com.vrbo.shared.model.Staff
import com.vrbo.shared.model.StaffWorkload
import com.vrbo.shared.model.Task
import com.vrbo.shared.model.TaskDetail
import com.vrbo.shared.model.TaskTemplate
import com.vrbo.shared.model.TaskWithContext
import com.vrbo.shared.model.TeamMember
import com.vrbo.shared.net.ApiClient

/**
 * The PMS.
 *
 * Every call here is scoped by the server to the caller's account **and** their
 * property scope. The client never sends an account id — it cannot pick one it
 * does not belong to, because it never picks at all.
 */

data class ReservationPage(
    val items: List<HostReservation>,
    val total: Int,
    val page: Int,
    val pageSize: Int,
) {
    val hasMore: Boolean get() = page * pageSize < total
}

class HostRepository(private val api: ApiClient) {

    // --- Home --------------------------------------------------------------

    fun dashboard(from: String? = null, to: String? = null): HostDashboard =
        HostDashboard.from(api.get("/api/partner/dashboard", mapOf("from" to from, "to" to to)))

    fun account(): JsonValue = api.get("/api/partner/account")

    fun updateAccount(
        displayName: String? = null,
        supportEmail: String? = null,
        supportPhone: String? = null,
        currency: String? = null,
    ): JsonValue = api.patch(
        "/api/partner/account",
        jsonOf(
            "displayName" to displayName,
            "supportEmail" to supportEmail,
            "supportPhone" to supportPhone,
            "currency" to currency,
        ),
    )

    // --- Calendar ----------------------------------------------------------

    fun calendar(from: String? = null, to: String? = null, propertyIds: List<String> = emptyList()): HostCalendar =
        HostCalendar.from(
            api.get("/api/partner/calendar", mapOf("from" to from, "to" to to, "propertyId" to propertyIds)),
        )

    fun propertyCalendar(propertyId: String, from: String, to: String): List<CalendarNight> =
        api.get("/api/partner/properties/$propertyId/calendar", mapOf("from" to from, "to" to to))
            .list("nights") { CalendarNight.from(it) }

    /**
     * Edits a date range on one listing.
     *
     * One endpoint for price, availability and minimum stay because that is how
     * the edit sheet works: select a range, change whichever of the three you
     * meant, apply. Splitting it into three calls would let two of them
     * succeed and one fail, leaving the calendar in a state nobody asked for.
     */
    fun updateCalendar(
        propertyId: String,
        from: String,
        to: String,
        rate: Int? = null,
        status: String? = null,
        minNights: Int? = null,
        note: String? = null,
    ): List<CalendarNight> = api.patch(
        "/api/partner/properties/$propertyId/calendar",
        jsonOf("from" to from, "to" to to, "rate" to rate, "status" to status, "minNights" to minNights, "note" to note),
    ).list("nights") { CalendarNight.from(it) }

    // --- Reservations ------------------------------------------------------

    fun reservations(
        status: List<String> = emptyList(),
        propertyIds: List<String> = emptyList(),
        from: String? = null,
        to: String? = null,
        search: String? = null,
        page: Int = 1,
        pageSize: Int = 20,
    ): ReservationPage {
        val json = api.get(
            "/api/partner/reservations",
            mapOf(
                "status" to status,
                "propertyId" to propertyIds,
                "from" to from,
                "to" to to,
                "q" to search,
                "page" to page,
                "pageSize" to pageSize,
            ),
        )
        return ReservationPage(
            items = json.list("items") { HostReservation.from(it) },
            total = json.int("total"),
            page = json.int("page", 1),
            pageSize = json.int("pageSize", pageSize),
        )
    }

    fun reservation(bookingId: String): JsonValue = api.get("/api/partner/reservations/$bookingId")

    fun confirm(bookingId: String): Booking =
        Booking.from(api.post("/api/partner/reservations/$bookingId/confirm").unwrapBooking())

    fun decline(bookingId: String, reason: String): Booking =
        Booking.from(api.post("/api/partner/reservations/$bookingId/decline", jsonOf("reason" to reason)).unwrapBooking())

    fun cancelReservation(bookingId: String, reason: String): JsonValue =
        api.post("/api/partner/reservations/$bookingId/cancel", jsonOf("reason" to reason))

    /** Moves a stay. The server re-checks availability for the new nights. */
    fun changeDates(bookingId: String, checkIn: String, checkOut: String): Booking =
        Booking.from(
            api.post(
                "/api/partner/reservations/$bookingId/dates",
                jsonOf("checkIn" to checkIn, "checkOut" to checkOut),
            ).unwrapBooking(),
        )

    /** Charges an outstanding instalment now rather than waiting for its due date. */
    fun charge(bookingId: String, paymentId: String? = null): JsonValue =
        api.post("/api/partner/reservations/$bookingId/charge", jsonOf("paymentId" to paymentId))

    /** A booking entered by the host — a phone call, a returning guest. */
    fun createReservation(
        propertyId: String,
        checkIn: String,
        checkOut: String,
        guestFirstName: String,
        guestLastName: String,
        guestEmail: String?,
        adults: Int,
        children: Int = 0,
        overrideTotal: Int? = null,
    ): Booking = Booking.from(
        api.post(
            "/api/partner/reservations",
            jsonOf(
                "propertyId" to propertyId,
                "checkIn" to checkIn,
                "checkOut" to checkOut,
                "guest" to mapOf(
                    "firstName" to guestFirstName,
                    "lastName" to guestLastName,
                    "email" to guestEmail,
                ),
                "guests" to mapOf("adults" to adults, "children" to children),
                "overrideTotal" to overrideTotal,
            ),
        ).unwrapBooking(),
    )

    // --- Listings ----------------------------------------------------------

    fun properties(): List<HostListing> =
        api.get("/api/partner/properties").asArray().map { HostListing.from(it) }

    fun property(propertyId: String): PropertyDetail =
        PropertyDetail.from(api.get("/api/partner/properties/$propertyId"))

    fun createProperty(title: String, propertyType: String, city: String, region: String, country: String): String {
        val response = api.post(
            "/api/partner/properties",
            jsonOf(
                "title" to title,
                "propertyType" to propertyType,
                "city" to city,
                "region" to region,
                "country" to country,
            ),
        )
        // The endpoint wraps the new listing; fall back to the bare object.
        val property = (response["property"] as? JsonValue.Obj) ?: response
        return property.str("id")
    }

    fun updateProperty(propertyId: String, fields: Map<String, Any?>): JsonValue =
        api.patch("/api/partner/properties/$propertyId", jsonOf(*fields.toList().toTypedArray()))

    fun publish(propertyId: String): JsonValue = api.post("/api/partner/properties/$propertyId/publish")

    fun unpublish(propertyId: String): JsonValue = api.post("/api/partner/properties/$propertyId/unpublish")

    fun setAmenities(propertyId: String, codes: List<String>): JsonValue =
        api.put("/api/partner/properties/$propertyId/amenities", jsonOf("codes" to codes))

    fun updateHouseRules(propertyId: String, fields: Map<String, Any?>): JsonValue =
        api.patch("/api/partner/properties/$propertyId/house-rules", jsonOf(*fields.toList().toTypedArray()))

    fun updateStayRules(propertyId: String, fields: Map<String, Any?>): JsonValue =
        api.patch("/api/partner/properties/$propertyId/stay-rules", jsonOf(*fields.toList().toTypedArray()))

    fun addPhoto(propertyId: String, url: String, caption: String?, room: String?): JsonValue =
        api.post(
            "/api/partner/properties/$propertyId/photos",
            jsonOf("url" to url, "caption" to caption, "room" to room),
        )

    fun deletePhoto(propertyId: String, photoId: String) {
        api.delete("/api/partner/properties/$propertyId/photos/$photoId")
    }

    /** Reordering is one call with the whole order, so it cannot half-apply. */
    fun reorderPhotos(propertyId: String, photoIds: List<String>): JsonValue =
        api.put("/api/partner/properties/$propertyId/photos/order", jsonOf("photoIds" to photoIds))

    // --- Rates -------------------------------------------------------------

    fun rateRules(propertyId: String): List<RateRule> =
        api.get("/api/partner/properties/$propertyId/rate-rules").asArray().map { RateRule.from(it) }

    fun createRateRule(propertyId: String, fields: Map<String, Any?>): RateRule =
        RateRule.from(api.post("/api/partner/properties/$propertyId/rate-rules", jsonOf(*fields.toList().toTypedArray())))

    fun updateRateRule(propertyId: String, ruleId: String, fields: Map<String, Any?>): RateRule =
        RateRule.from(
            api.patch("/api/partner/properties/$propertyId/rate-rules/$ruleId", jsonOf(*fields.toList().toTypedArray())),
        )

    fun deleteRateRule(propertyId: String, ruleId: String) {
        api.delete("/api/partner/properties/$propertyId/rate-rules/$ruleId")
    }

    fun setLosDiscounts(propertyId: String, discounts: List<LosDiscount>): JsonValue =
        api.put(
            "/api/partner/properties/$propertyId/los-discounts",
            jsonOf("discounts" to discounts.map { mapOf("nights" to it.nights, "percent" to it.percent) }),
        )

    fun setFee(propertyId: String, code: String, fields: Map<String, Any?>): JsonValue =
        api.put("/api/partner/properties/$propertyId/fees/$code", jsonOf(*fields.toList().toTypedArray()))

    fun setTax(propertyId: String, code: String, fields: Map<String, Any?>): JsonValue =
        api.put("/api/partner/properties/$propertyId/taxes/$code", jsonOf(*fields.toList().toTypedArray()))

    // --- Channels ----------------------------------------------------------

    fun channels(propertyId: String): List<ChannelLink> =
        api.get("/api/partner/properties/$propertyId/channels").asArray().map { ChannelLink.from(it) }

    fun addChannel(propertyId: String, channel: String, url: String, direction: String): ChannelLink =
        ChannelLink.from(
            api.post(
                "/api/partner/properties/$propertyId/channels",
                jsonOf("channel" to channel, "url" to url, "direction" to direction),
            ),
        )

    fun syncChannel(propertyId: String, channelId: String): ChannelLink =
        ChannelLink.from(api.post("/api/partner/properties/$propertyId/channels/$channelId/sync"))

    fun deleteChannel(propertyId: String, channelId: String) {
        api.delete("/api/partner/properties/$propertyId/channels/$channelId")
    }

    // --- Earnings ----------------------------------------------------------

    fun earnings(): Earnings = Earnings.from(api.get("/api/partner/earnings"))

    fun payouts(): List<Payout> = api.get("/api/partner/payouts").asArray().map { Payout.from(it) }

    fun runPayout(): Payout = Payout.from(api.post("/api/partner/payouts/run"))

    fun payoutMethods(): List<PayoutMethod> =
        api.get("/api/partner/payout-methods").asArray().map { PayoutMethod.from(it) }

    fun addPayoutMethod(kind: String, label: String, last4: String?, currency: String): PayoutMethod =
        PayoutMethod.from(
            api.post(
                "/api/partner/payout-methods",
                jsonOf("kind" to kind, "label" to label, "last4" to last4, "currency" to currency),
            ),
        )

    fun deletePayoutMethod(id: String) {
        api.delete("/api/partner/payout-methods/$id")
    }

    // --- Reviews -----------------------------------------------------------

    fun reviews(): List<Review> = api.get("/api/partner/reviews").asArray().map { Review.from(it) }

    fun respondToReview(reviewId: String, body: String): Review =
        Review.from(api.post("/api/partner/reviews/$reviewId/respond", jsonOf("body" to body)))

    // --- Team --------------------------------------------------------------

    fun team(): List<TeamMember> = api.get("/api/partner/team").asArray().map { TeamMember.from(it) }

    fun inviteTeamMember(email: String, role: String, propertyIds: List<String>): TeamMember =
        TeamMember.from(
            api.post("/api/partner/team", jsonOf("email" to email, "role" to role, "propertyIds" to propertyIds)),
        )

    fun updateTeamMember(id: String, role: String?, propertyIds: List<String>?): TeamMember =
        TeamMember.from(api.patch("/api/partner/team/$id", jsonOf("role" to role, "propertyIds" to propertyIds)))

    fun removeTeamMember(id: String) {
        api.delete("/api/partner/team/$id")
    }

    // --- Onboarding --------------------------------------------------------

    fun onboarding(): OnboardingProgress = OnboardingProgress.from(api.get("/api/partner/onboarding"))

    fun startOnboarding(accountName: String, accountType: String): OnboardingProgress =
        OnboardingProgress.from(
            api.post("/api/partner/onboarding/start", jsonOf("displayName" to accountName, "type" to accountType)),
        )

    fun completeStep(step: String, data: Map<String, Any?>): OnboardingProgress =
        OnboardingProgress.from(
            api.post("/api/partner/onboarding/step", jsonOf("step" to step, "data" to data)),
        )
}

/**
 * Housekeeping.
 *
 * Split from [HostRepository] because it has a genuinely different audience:
 * a cleaner using [myJobs] is not a host, may have no login at all, and needs
 * none of the rest of the PMS.
 */
class HousekeepingRepository(private val api: ApiClient) {

    fun board(
        from: String? = null,
        to: String? = null,
        staffId: String? = null,
        statuses: List<String> = emptyList(),
    ): HousekeepingBoard = HousekeepingBoard.from(
        api.get(
            "/api/partner/housekeeping",
            mapOf("from" to from, "to" to to, "staffId" to staffId, "status" to statuses),
        ),
    )

    /** One cleaner's own list — the phone-first screen. */
    fun myJobs(staffId: String? = null, from: String? = null): List<TaskWithContext> =
        api.get("/api/partner/housekeeping/my-jobs", mapOf("staffId" to staffId, "from" to from))
            .asArray().map { TaskWithContext.from(it) }

    fun workload(from: String? = null, to: String? = null): List<StaffWorkload> =
        api.get("/api/partner/housekeeping/workload", mapOf("from" to from, "to" to to))
            .asArray().map { StaffWorkload.from(it) }

    /** Idempotent — safe to offer as a button and safe to press repeatedly. */
    fun generate(from: String? = null, to: String? = null): Int =
        api.post("/api/partner/housekeeping/generate", jsonOf("from" to from, "to" to to)).int("created")

    fun task(taskId: String): TaskDetail = TaskDetail.from(api.get("/api/partner/tasks/$taskId"))

    fun createTask(
        propertyId: String,
        title: String,
        dueDate: String,
        kind: String = "custom",
        staffId: String? = null,
        priority: String = "normal",
        durationMin: Int = 60,
        notes: String? = null,
        checklist: List<String> = emptyList(),
    ): Task = Task.from(
        api.post(
            "/api/partner/tasks",
            jsonOf(
                "propertyId" to propertyId,
                "title" to title,
                "dueDate" to dueDate,
                "kind" to kind,
                "staffId" to staffId,
                "priority" to priority,
                "durationMin" to durationMin,
                "notes" to notes,
                "checklist" to checklist.map { mapOf("label" to it) },
            ),
        ),
    )

    fun updateTask(taskId: String, fields: Map<String, Any?>): Task =
        Task.from(api.patch("/api/partner/tasks/$taskId", jsonOf(*fields.toList().toTypedArray())))

    fun deleteTask(taskId: String) {
        api.delete("/api/partner/tasks/$taskId")
    }

    /** Passing null unassigns — the same call in both directions. */
    fun assign(taskId: String, staffId: String?): Task =
        Task.from(api.post("/api/partner/tasks/$taskId/assign", jsonOf("staffId" to staffId)))

    fun start(taskId: String): Task = Task.from(api.post("/api/partner/tasks/$taskId/start"))

    fun toggleItem(taskId: String, itemId: String, done: Boolean): Task =
        Task.from(api.post("/api/partner/tasks/$taskId/items/$itemId", jsonOf("done" to done)))

    /**
     * Finishes the job.
     *
     * Throws a 422 if a required item is still outstanding — check
     * [Task.canComplete] first so the button can be disabled with the reason
     * shown, rather than the tap producing an error.
     */
    fun complete(taskId: String, notes: String? = null, photos: List<Pair<String, String?>> = emptyList()): Task =
        Task.from(
            api.post(
                "/api/partner/tasks/$taskId/complete",
                jsonOf(
                    "notes" to notes,
                    "photos" to photos.map { mapOf("url" to it.first, "caption" to it.second) },
                ),
            ),
        )

    fun verify(taskId: String): Task = Task.from(api.post("/api/partner/tasks/$taskId/verify"))

    fun block(taskId: String, reason: String): Task =
        Task.from(api.post("/api/partner/tasks/$taskId/block", jsonOf("reason" to reason)))

    fun cancelTask(taskId: String): Task = Task.from(api.post("/api/partner/tasks/$taskId/cancel"))

    // --- Staff -------------------------------------------------------------

    fun staff(): List<Staff> = api.get("/api/partner/staff").asArray().map { Staff.from(it) }

    fun createStaff(
        name: String,
        role: String = "cleaner",
        phone: String? = null,
        email: String? = null,
        propertyIds: List<String> = emptyList(),
        defaultRate: Int = 0,
        color: String? = null,
    ): Staff = Staff.from(
        api.post(
            "/api/partner/staff",
            jsonOf(
                "name" to name,
                "role" to role,
                "phone" to phone,
                "email" to email,
                "propertyIds" to propertyIds,
                "defaultRate" to defaultRate,
                "color" to color,
            ),
        ),
    )

    fun updateStaff(id: String, fields: Map<String, Any?>): Staff =
        Staff.from(api.patch("/api/partner/staff/$id", jsonOf(*fields.toList().toTypedArray())))

    /** Deactivates rather than deletes — history has to survive a departure. */
    fun deactivateStaff(id: String) {
        api.delete("/api/partner/staff/$id")
    }

    // --- Templates ---------------------------------------------------------

    fun templates(): List<TaskTemplate> =
        api.get("/api/partner/task-templates").asArray().map { TaskTemplate.from(it) }

    fun createTemplate(
        name: String,
        items: List<Triple<String, String?, Boolean>>,
        kind: String = "turnover",
        propertyId: String? = null,
        durationMin: Int = 120,
    ): TaskTemplate = TaskTemplate.from(
        api.post(
            "/api/partner/task-templates",
            jsonOf(
                "name" to name,
                "kind" to kind,
                "propertyId" to propertyId,
                "durationMin" to durationMin,
                "items" to items.map { mapOf("label" to it.first, "room" to it.second, "required" to it.third) },
            ),
        ),
    )

    fun updateTemplate(id: String, fields: Map<String, Any?>): TaskTemplate =
        TaskTemplate.from(api.patch("/api/partner/task-templates/$id", jsonOf(*fields.toList().toTypedArray())))

    fun deleteTemplate(id: String) {
        api.delete("/api/partner/task-templates/$id")
    }
}

/** Some endpoints wrap the booking, some return it bare. Accept either. */
private fun JsonValue.unwrapBooking(): JsonValue =
    (this["booking"] as? JsonValue.Obj) ?: this
