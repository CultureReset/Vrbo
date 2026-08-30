package com.vrbo.app.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import com.vrbo.shared.state.UiState
import com.vrbo.shared.state.toFailure
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Loading, without a ViewModel per screen.
 *
 * Every screen in this app does the same thing: call one repository function on
 * a background thread, hold the result as a [UiState], and offer a way to run
 * it again. That is three lines of real logic and about thirty of ceremony, so
 * the ceremony lives here once.
 *
 * The repositories are synchronous on purpose — they are a thin decode layer,
 * and making them `suspend` would push the threading decision into a place
 * that has no business making it. This is where the decision belongs, and
 * `Dispatchers.IO` is the whole of it.
 *
 * What this is **not** is a general state-management framework. When a screen
 * needs more than "load, show, retry" — the booking flow, the search filters —
 * it holds its own state explicitly instead.
 */
class Loader<T>(
    private val scope: CoroutineScope,
    private val emptyWhen: (T) -> Boolean,
    private val emptyTitle: String,
    private val emptyBody: String?,
    private val block: suspend () -> T,
) {
    private val _state = mutableStateOf<UiState<T>>(UiState.Loading)
    val state: State<UiState<T>> get() = _state

    val value: T? get() = _state.value.dataOrNull

    /** Loads from scratch — the spinner replaces the content. */
    fun load() {
        _state.value = UiState.Loading
        run()
    }

    /**
     * Reloads **under** the current content.
     *
     * Used by pull-to-refresh and after a mutation. Replacing a loaded list
     * with a spinner because someone tapped a heart is how a screen loses its
     * scroll position for no reason.
     */
    fun refresh() {
        val current = _state.value
        if (current is UiState.Content) _state.value = current.copy(refreshing = true)
        run()
    }

    /**
     * Replaces the held value without a request.
     *
     * The mutation endpoints return the updated object, so a screen that just
     * assigned a cleaner can show the result immediately instead of round-
     * tripping the whole board.
     */
    fun set(value: T) {
        _state.value = if (emptyWhen(value)) UiState.Empty(emptyTitle, emptyBody) else UiState.Content(value)
    }

    fun update(transform: (T) -> T) {
        _state.value.dataOrNull?.let { set(transform(it)) }
    }

    private fun run() {
        scope.launch {
            _state.value = try {
                val result = withContext(Dispatchers.IO) { block() }
                if (emptyWhen(result)) UiState.Empty(emptyTitle, emptyBody) else UiState.Content(result)
            } catch (e: Throwable) {
                e.toFailure()
            }
        }
    }
}

/**
 * Creates a [Loader] and runs it.
 *
 * [key] behaves like a `LaunchedEffect` key: change it and the screen reloads.
 * That is how a filter change or a date change re-runs a search without any
 * explicit "invalidate" call.
 */
@Composable
fun <T> rememberLoader(
    vararg keys: Any?,
    emptyWhen: (T) -> Boolean = { false },
    emptyTitle: String = "Nothing here yet",
    emptyBody: String? = null,
    block: suspend () -> T,
): Loader<T> {
    val scope = rememberCoroutineScope()
    val loader = remember(*keys) { Loader(scope, emptyWhen, emptyTitle, emptyBody, block) }
    LaunchedEffect(loader) { loader.load() }
    return loader
}

/**
 * Runs a one-off mutation — a tap on Confirm, Assign, Save.
 *
 * Tracks `busy` so the button can show a spinner and refuse a second tap, and
 * holds the error so it can be shown next to the control that caused it rather
 * than as a toast the user has to connect back to what they did.
 */
class Action(private val scope: CoroutineScope) {
    private val _busy = mutableStateOf(false)
    private val _error = mutableStateOf<String?>(null)
    private val _fields = mutableStateOf<Map<String, String>>(emptyMap())

    val busy: Boolean get() = _busy.value
    val error: String? get() = _error.value
    val fields: Map<String, String> get() = _fields.value

    fun clearError() {
        _error.value = null
        _fields.value = emptyMap()
    }

    /** Ignores a second tap while the first is in flight — no double bookings. */
    fun run(onDone: (() -> Unit)? = null, block: suspend () -> Unit) {
        if (_busy.value) return
        _busy.value = true
        clearError()

        scope.launch {
            try {
                withContext(Dispatchers.IO) { block() }
                onDone?.invoke()
            } catch (e: Throwable) {
                val failure = e.toFailure()
                _error.value = failure.message
                _fields.value = failure.fields
            } finally {
                _busy.value = false
            }
        }
    }
}

@Composable
fun rememberAction(): Action {
    val scope = rememberCoroutineScope()
    return remember { Action(scope) }
}

/** A counter used to force a reload — bumped after a mutation elsewhere. */
@Composable
fun rememberReloadKey(): MutableState<Int> = remember { mutableIntStateOf(0) }
