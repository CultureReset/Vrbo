package com.vrbo.shared.model

import com.vrbo.shared.format.Dates
import com.vrbo.shared.format.Money
import com.vrbo.shared.json.JsonValue
import com.vrbo.shared.json.bool
import com.vrbo.shared.json.get
import com.vrbo.shared.json.int
import com.vrbo.shared.json.list
import com.vrbo.shared.json.nested
import com.vrbo.shared.json.str
import com.vrbo.shared.json.strOrNull
import com.vrbo.shared.json.strings
import java.time.LocalDate

/**
 * Housekeeping.
 *
 * This is the part of the app most likely to be used one-handed, outdoors, on
 * a cracked screen, by someone wearing gloves. So the models carry everything
 * a job card needs — the property, the assignee, the departing guest, the next
 * arrival — rather than making the screen assemble it from four requests.
 */

object TaskStatus {
    const val UNASSIGNED = "unassigned"
    const val ASSIGNED = "assigned"
    const val IN_PROGRESS = "in_progress"
    const val BLOCKED = "blocked"
    const val DONE = "done"
    const val VERIFIED = "verified"
    const val CANCELLED = "cancelled"

    /** Still someone's problem. */
    val open = setOf(UNASSIGNED, ASSIGNED, IN_PROGRESS, BLOCKED)

    fun label(status: String): String = when (status) {
        UNASSIGNED -> "Unassigned"
        ASSIGNED -> "Assigned"
        IN_PROGRESS -> "In progress"
        BLOCKED -> "Blocked"
        DONE -> "Done"
        VERIFIED -> "Verified"
        CANCELLED -> "Cancelled"
        else -> status
    }

    fun tone(status: String): String = when (status) {
        DONE, VERIFIED -> "success"
        IN_PROGRESS -> "info"
        BLOCKED -> "danger"
        UNASSIGNED -> "warning"
        else -> "neutral"
    }

    /**
     * The same transition table the server enforces, mirrored so a button can
     * be disabled rather than a tap producing a 422.
     *
     * The client asking first is a convenience. The server refusing is the
     * rule — this table is never the only thing standing between a task and an
     * illegal state.
     */
    private val transitions: Map<String, Set<String>> = mapOf(
        UNASSIGNED to setOf(ASSIGNED, IN_PROGRESS, CANCELLED),
        ASSIGNED to setOf(IN_PROGRESS, BLOCKED, UNASSIGNED, CANCELLED),
        IN_PROGRESS to setOf(DONE, BLOCKED, CANCELLED),
        BLOCKED to setOf(ASSIGNED, IN_PROGRESS, CANCELLED),
        DONE to setOf(VERIFIED, IN_PROGRESS),
        VERIFIED to emptySet(),
        CANCELLED to setOf(UNASSIGNED),
    )

    fun canTransition(from: String, to: String): Boolean = transitions[from]?.contains(to) == true
}

data class ChecklistItem(
    val id: String,
    val label: String,
    val room: String?,
    val required: Boolean,
    val done: Boolean,
    val doneAt: String?,
) {
    companion object {
        fun from(json: JsonValue) = ChecklistItem(
            id = json.str("id"),
            label = json.str("label"),
            room = json.strOrNull("room"),
            required = json.bool("required", true),
            done = json.bool("done"),
            doneAt = json.strOrNull("doneAt"),
        )
    }
}

data class TaskPhoto(val url: String, val caption: String?) {
    companion object {
        fun from(json: JsonValue) = TaskPhoto(json.str("url"), json.strOrNull("caption"))
    }
}

data class Task(
    val id: String,
    val accountId: String,
    val propertyId: String,
    val bookingId: String?,
    val staffId: String?,
    val kind: String,
    val title: String,
    val status: String,
    val priority: String,
    val dueDate: String,
    val windowFrom: String?,
    val windowTo: String?,
    val durationMin: Int,
    val checklist: List<ChecklistItem>,
    val photos: List<TaskPhoto>,
    val notes: String?,
    val cost: Int,
    val isSameDay: Boolean,
    val startedAt: String?,
    val completedAt: String?,
    val verifiedAt: String?,
    val blockedReason: String?,
) {
    val isOpen: Boolean get() = status in TaskStatus.open

    val requiredOutstanding: List<ChecklistItem> get() = checklist.filter { it.required && !it.done }

    /**
     * Whether **the server** will accept a completion right now.
     *
     * Mirrors the rule in `housekeeping/service.ts`, so the Complete button can
     * be disabled with the reason shown rather than the tap producing a 422.
     */
    val canComplete: Boolean
        get() = TaskStatus.canTransition(status, TaskStatus.DONE) && requiredOutstanding.isEmpty()

    val doneCount: Int get() = checklist.count { it.done }

    /** 0f–1f for the progress bar. A job with no checklist reads as complete. */
    val progress: Float get() = if (checklist.isEmpty()) 1f else doneCount.toFloat() / checklist.size

    /** "3/10 done" */
    val progressLabel: String get() = "$doneCount/${checklist.size} done"

    /** "10:00–18:00 · 150 min" */
    val windowLabel: String
        get() = buildString {
            if (windowFrom != null && windowTo != null) append("$windowFrom–$windowTo · ")
            append("$durationMin min")
        }

    fun isOverdue(today: LocalDate = Dates.today()): Boolean {
        val due = Dates.parse(dueDate) ?: return false
        return isOpen && due.isBefore(today)
    }

    fun formatCost(currency: String = "USD"): String = Money.format(cost, currency, cents = false)

    companion object {
        fun from(json: JsonValue) = Task(
            id = json.str("id"),
            accountId = json.str("accountId"),
            propertyId = json.str("propertyId"),
            bookingId = json.strOrNull("bookingId"),
            staffId = json.strOrNull("staffId"),
            kind = json.str("kind"),
            title = json.str("title"),
            status = json.str("status"),
            priority = json.str("priority").ifBlank { "normal" },
            dueDate = json.str("dueDate"),
            windowFrom = json.strOrNull("windowFrom"),
            windowTo = json.strOrNull("windowTo"),
            durationMin = json.int("durationMin", 60),
            checklist = json.list("checklist") { ChecklistItem.from(it) },
            photos = json.list("photos") { TaskPhoto.from(it) },
            notes = json.strOrNull("notes"),
            cost = json.int("cost"),
            isSameDay = json.bool("isSameDay"),
            startedAt = json.strOrNull("startedAt"),
            completedAt = json.strOrNull("completedAt"),
            verifiedAt = json.strOrNull("verifiedAt"),
            blockedReason = json.strOrNull("blockedReason"),
        )
    }
}

data class Staff(
    val id: String,
    val accountId: String,
    val userId: String?,
    val name: String,
    val email: String?,
    val phone: String?,
    val role: String,
    val propertyIds: List<String>,
    val defaultRate: Int,
    val color: String,
    val active: Boolean,
    val notes: String?,
) {
    /** An empty property list means every property — a floater. */
    val coversEverything: Boolean get() = propertyIds.isEmpty()

    fun covers(propertyId: String): Boolean = coversEverything || propertyIds.contains(propertyId)

    val initials: String
        get() = name.split(' ').mapNotNull { it.firstOrNull()?.uppercase() }.take(2).joinToString("").ifBlank { "?" }

    companion object {
        fun from(json: JsonValue) = Staff(
            id = json.str("id"),
            accountId = json.str("accountId"),
            userId = json.strOrNull("userId"),
            name = json.str("name"),
            email = json.strOrNull("email"),
            phone = json.strOrNull("phone"),
            role = json.str("role").ifBlank { "cleaner" },
            propertyIds = json.strings("propertyIds"),
            defaultRate = json.int("defaultRate"),
            color = json.str("color").ifBlank { "#4a6fa5" },
            active = json.bool("active", true),
            notes = json.strOrNull("notes"),
        )
    }
}

/** Enough of the assignee to draw a chip, without loading the whole record. */
data class TaskStaffRef(val id: String, val name: String, val color: String, val phone: String?) {
    companion object {
        fun from(json: JsonValue) = TaskStaffRef(
            id = json.str("id"),
            name = json.str("name"),
            color = json.str("color").ifBlank { "#4a6fa5" },
            phone = json.strOrNull("phone"),
        )
    }
}

data class TaskPropertyRef(
    val id: String,
    val title: String,
    val reference: String,
    val city: String,
    val region: String,
) {
    companion object {
        fun from(json: JsonValue) = TaskPropertyRef(
            id = json.str("id"),
            title = json.str("title"),
            reference = json.str("reference"),
            city = json.str("city"),
            region = json.str("region"),
        )
    }
}

data class TaskBookingRef(
    val id: String,
    val reference: String,
    val checkOut: String,
    val guestName: String?,
) {
    companion object {
        fun from(json: JsonValue) = TaskBookingRef(
            id = json.str("id"),
            reference = json.str("reference"),
            checkOut = json.str("checkOut"),
            guestName = json.strOrNull("guestName"),
        )
    }
}

data class NextArrivalRef(val id: String, val reference: String, val checkIn: String) {
    companion object {
        fun from(json: JsonValue) = NextArrivalRef(
            id = json.str("id"),
            reference = json.str("reference"),
            checkIn = json.str("checkIn"),
        )
    }
}

/** A job card: the task and everything around it, resolved server-side. */
data class TaskWithContext(
    val task: Task,
    val property: TaskPropertyRef?,
    val staff: TaskStaffRef?,
    val booking: TaskBookingRef?,
    val nextArrival: NextArrivalRef?,
) {
    /** "Next arrival Sep 29" — or the urgent form when it is today. */
    val arrivalLabel: String?
        get() = nextArrival?.let {
            if (task.isSameDay) "Guest arrives today" else "Next arrival ${Dates.medium(it.checkIn)}"
        }

    companion object {
        fun from(json: JsonValue) = TaskWithContext(
            task = Task.from(json["task"]),
            property = json.nested("property") { TaskPropertyRef.from(it) },
            staff = json.nested("staff") { TaskStaffRef.from(it) },
            booking = json.nested("booking") { TaskBookingRef.from(it) },
            nextArrival = json.nested("nextArrival") { NextArrivalRef.from(it) },
        )
    }
}

/**
 * The board.
 *
 * `unassigned`, `sameDay` and `overdue` are surfaced above the schedule because
 * they are the three ways housekeeping fails. Everything else is just work.
 */
data class HousekeepingBoard(
    val from: String,
    val to: String,
    val tasks: List<TaskWithContext>,
    val staff: List<Staff>,
    val counts: Map<String, Int>,
    val overdue: Int,
    val sameDay: Int,
    val unassigned: Int,
) {
    val hasExceptions: Boolean get() = overdue > 0 || sameDay > 0 || unassigned > 0

    val activeStaff: List<Staff> get() = staff.filter { it.active }

    /** Grouped by day, ascending — the way a schedule is actually read. */
    fun byDay(): List<Pair<String, List<TaskWithContext>>> =
        tasks.groupBy { it.task.dueDate }.toList().sortedBy { it.first }

    companion object {
        fun from(json: JsonValue) = HousekeepingBoard(
            from = json.str("from"),
            to = json.str("to"),
            tasks = json.list("tasks") { TaskWithContext.from(it) },
            staff = json.list("staff") { Staff.from(it) },
            counts = (json["counts"] as? JsonValue.Obj)?.entries
                ?.mapNotNull { (k, v) -> (v as? JsonValue.Num)?.value?.toInt()?.let { k to it } }
                ?.toMap()
                .orEmpty(),
            overdue = json.int("overdue"),
            sameDay = json.int("sameDay"),
            unassigned = json.int("unassigned"),
        )
    }
}

data class StaffWorkload(
    val staff: Staff,
    val assigned: Int,
    val completed: Int,
    val minutes: Int,
    val cost: Int,
) {
    /** "6h 30m" */
    val hoursLabel: String
        get() = if (minutes < 60) "${minutes}m" else "${minutes / 60}h ${minutes % 60}m".removeSuffix(" 0m")

    companion object {
        fun from(json: JsonValue) = StaffWorkload(
            staff = Staff.from(json["staff"]),
            assigned = json.int("assigned"),
            completed = json.int("completed"),
            minutes = json.int("minutes"),
            cost = json.int("cost"),
        )
    }
}

data class TaskTemplate(
    val id: String,
    val accountId: String,
    val propertyId: String?,
    val name: String,
    val kind: String,
    val items: List<ChecklistItem>,
    val durationMin: Int,
    val active: Boolean,
) {
    /** Null propertyId means it applies account-wide. */
    val scopeLabel: String get() = if (propertyId == null) "All listings" else "This listing"

    companion object {
        fun from(json: JsonValue) = TaskTemplate(
            id = json.str("id"),
            accountId = json.str("accountId"),
            propertyId = json.strOrNull("propertyId"),
            name = json.str("name"),
            kind = json.str("kind"),
            items = json.list("items") { ChecklistItem.from(it) },
            durationMin = json.int("durationMin", 120),
            active = json.bool("active", true),
        )
    }
}

/** One line of the audit trail on a task. */
data class TaskEvent(
    val id: String,
    val at: String,
    val actorName: String?,
    val action: String,
    val detail: String?,
) {
    /** "Tom Hargreaves ticked Strip and remake all beds" */
    val sentence: String
        get() {
            val who = actorName ?: "Someone"
            val verb = when (action) {
                "assigned" -> "assigned this to"
                "unassigned" -> "unassigned this"
                "started" -> "started"
                "item_checked" -> "ticked"
                "item_unchecked" -> "un-ticked"
                "completed" -> "completed"
                "verified" -> "signed this off"
                "blocked" -> "blocked this"
                "cancelled" -> "cancelled this"
                "created" -> "created this"
                else -> action.replace('_', ' ')
            }
            return listOfNotNull(who, verb, detail).joinToString(" ")
        }

    companion object {
        fun from(json: JsonValue) = TaskEvent(
            id = json.str("id"),
            at = json.str("at"),
            actorName = json.strOrNull("actorName"),
            action = json.str("action"),
            detail = json.strOrNull("detail"),
        )
    }
}

/** `GET /tasks/:id` — the task, its context and its history. */
data class TaskDetail(
    val context: TaskWithContext,
    val events: List<TaskEvent>,
) {
    val task: Task get() = context.task

    companion object {
        fun from(json: JsonValue) = TaskDetail(
            context = TaskWithContext.from(json),
            events = json.list("events") { TaskEvent.from(it) },
        )
    }
}
