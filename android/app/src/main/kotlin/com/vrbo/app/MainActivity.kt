package com.vrbo.app

import android.app.Application
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.lifecycle.lifecycleScope
import androidx.navigation.NavHostController
import androidx.navigation.compose.rememberNavController
import com.vrbo.app.data.Services
import com.vrbo.app.nav.Routes
import com.vrbo.app.nav.VrboApp
import com.vrbo.app.ui.theme.VrboTheme
import com.vrbo.shared.model.Session
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Wires the object graph before the first Activity exists.
 *
 * The stored token is read here, synchronously, because the alternative is a
 * frame where the app has not yet learned it is signed in and flashes the
 * sign-in screen at someone who is.
 */
class VrboApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        Services.init(this, kotlinx.coroutines.MainScope())
    }
}

/**
 * The single Activity.
 *
 * Everything after the splash frame is Compose, so this file only does three
 * things: hold the splash until the session is known, resolve a deep link into
 * a start destination, and hand off to [VrboApp].
 */
class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        var session by mutableStateOf<Session?>(null)

        // Holds the splash until we know whether the user is signed in, which
        // is what stops the bottom bar from changing shape a frame after launch.
        splash.setKeepOnScreenCondition { session == null }

        lifecycleScope.launchWhenCreated {
            session = runCatching {
                withContext(Dispatchers.IO) { Services.auth.session() }
            }.getOrDefault(Session.signedOut)
        }

        setContent {
            VrboTheme {
                val nav = rememberNavController()
                val current = session ?: Session.signedOut

                // A 401 anywhere clears the token; this puts the user back on
                // the home tab rather than leaving them on a screen that will
                // never load.
                LaunchedEffect(Unit) {
                    Services.onSignedOut = {
                        nav.navigate(Routes.HOME) { popUpTo(Routes.HOME) { inclusive = true } }
                    }
                }

                // A deep link decides where the app opens.
                LaunchedEffect(intent) {
                    resolveDeepLink(intent)?.let { route ->
                        nav.navigate(route)
                    }
                }

                VrboApp(
                    startDestination = Routes.HOME,
                    isHost = current.isHost,
                    travelerUnread = current.travelerUnread,
                    hostUnread = current.hostUnread,
                    navController = nav,
                )
            }
        }
    }

    /** A link that arrives while the app is already open. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
    }
}

/**
 * Turns an inbound URL into a route.
 *
 * Handles both `https://vrbo-replica.example/…` App Links and the app's own
 * `vrbo://` scheme. Anything unrecognised returns null and the app opens
 * normally — a deep link that fails should never be a dead end.
 */
private fun resolveDeepLink(intent: Intent?): String? {
    val uri = intent?.data ?: return null
    val segments = uri.pathSegments ?: return null
    if (segments.isEmpty()) return null

    return when (segments[0]) {
        "stays", "listing" -> segments.getOrNull(1)?.let { id ->
            Routes.listing(
                propertyId = id,
                checkIn = uri.getQueryParameter("checkIn"),
                checkOut = uri.getQueryParameter("checkOut"),
                adults = uri.getQueryParameter("adults")?.toIntOrNull() ?: 2,
            )
        }
        "trips", "trip" -> segments.getOrNull(1)?.let { Routes.trip(it) } ?: Routes.TRIPS
        "search" -> Routes.SEARCH + "?q=" + (uri.getQueryParameter("destination") ?: "")
        "inbox" -> segments.getOrNull(1)?.let { Routes.thread(it) } ?: Routes.INBOX
        "host" -> when (segments.getOrNull(1)) {
            null -> Routes.HOST_DASHBOARD
            "calendar" -> Routes.HOST_CALENDAR
            "reservations" -> Routes.HOST_RESERVATIONS
            "housekeeping" -> Routes.HOUSEKEEPING
            else -> Routes.HOST_DASHBOARD
        }
        "task" -> segments.getOrNull(1)?.let { Routes.task(it) }
        "jobs" -> Routes.MY_JOBS
        else -> null
    }
}
