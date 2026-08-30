package com.vrbo.app.nav

import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.CleaningServices
import androidx.compose.material.icons.outlined.Explore
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.Luggage
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.QuestionAnswer
import androidx.compose.material.icons.outlined.Today
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.vrbo.app.feature.account.AccountScreen
import com.vrbo.app.feature.account.EditProfileScreen
import com.vrbo.app.feature.account.SettingsScreen
import com.vrbo.app.feature.auth.SignInScreen
import com.vrbo.app.feature.auth.SignUpScreen
import com.vrbo.app.feature.booking.BookingScreen
import com.vrbo.app.feature.home.HomeScreen
import com.vrbo.app.feature.host.HostCalendarScreen
import com.vrbo.app.feature.host.HostDashboardScreen
import com.vrbo.app.feature.host.HostEarningsScreen
import com.vrbo.app.feature.host.HostListingEditorScreen
import com.vrbo.app.feature.host.HostListingsScreen
import com.vrbo.app.feature.host.HostMoreScreen
import com.vrbo.app.feature.host.HostRatesScreen
import com.vrbo.app.feature.host.HostReservationScreen
import com.vrbo.app.feature.host.HostReservationsScreen
import com.vrbo.app.feature.host.HostReviewsScreen
import com.vrbo.app.feature.housekeeping.HousekeepingBoardScreen
import com.vrbo.app.feature.housekeeping.MyJobsScreen
import com.vrbo.app.feature.housekeeping.StaffScreen
import com.vrbo.app.feature.housekeeping.TaskScreen
import com.vrbo.app.feature.inbox.InboxScreen
import com.vrbo.app.feature.inbox.ThreadScreen
import com.vrbo.app.feature.listing.GalleryScreen
import com.vrbo.app.feature.listing.ListingScreen
import com.vrbo.app.feature.listing.ReviewsScreen
import com.vrbo.app.feature.saved.SavedScreen
import com.vrbo.app.feature.saved.WishlistScreen
import com.vrbo.app.feature.search.SearchScreen
import com.vrbo.app.feature.trips.TripDetailScreen
import com.vrbo.app.feature.trips.TripsScreen
import com.vrbo.app.feature.trips.WriteReviewScreen
import com.vrbo.app.ui.components.CountBadge

/**
 * The navigation graph.
 *
 * Three decisions worth stating:
 *
 *  1. **The bottom bar swaps rather than grows.** A traveler sees five
 *     traveler tabs; inside the host area those five become host tabs. Ten
 *     items in one bar is unreadable, and a permanent Host tab is dead weight
 *     for the majority of users who are not hosts.
 *
 *  2. **Tab switches do not stack.** Tapping Trips from Explore pops back to
 *     the graph's start rather than pushing, so Back from a tab always exits
 *     the app rather than walking a history of taps nobody remembers making.
 *     Each tab's own state is saved and restored.
 *
 *  3. **The transition tells you which way you went.** Push slides in from the
 *     right, back slides out to the right. Tab switches cross-fade, because
 *     they are lateral rather than deeper.
 */
@Composable
fun VrboApp(
    startDestination: String = Routes.HOME,
    isHost: Boolean = false,
    travelerUnread: Int = 0,
    hostUnread: Int = 0,
    navController: NavHostController = rememberNavController(),
) {
    val backStackEntry by navController.currentBackStackEntryAsState()
    val route = backStackEntry?.destination?.route
    val inHostArea = isHostRoute(route)

    Scaffold(
        bottomBar = {
            if (showsBottomBar(route)) {
                if (inHostArea) {
                    HostBottomBar(navController, route)
                } else {
                    TravelerBottomBar(navController, route, travelerUnread)
                }
            }
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            VrboNavHost(navController, startDestination, isHost, hostUnread)
        }
    }
}

@Composable
private fun TravelerBottomBar(nav: NavHostController, route: String?, unread: Int) {
    NavigationBar {
        TravelerTab.entries.forEach { tab ->
            val selected = route == tab.route
            NavigationBarItem(
                selected = selected,
                onClick = { nav.switchTab(tab.route) },
                icon = {
                    if (tab == TravelerTab.INBOX && unread > 0) {
                        androidx.compose.material3.BadgedBox(badge = { CountBadge(unread) }) {
                            Icon(tab.icon(), contentDescription = null)
                        }
                    } else {
                        Icon(tab.icon(), contentDescription = null)
                    }
                },
                label = { Text(tab.label) },
                alwaysShowLabel = true,
            )
        }
    }
}

@Composable
private fun HostBottomBar(nav: NavHostController, route: String?) {
    NavigationBar {
        HostTab.entries.forEach { tab ->
            NavigationBarItem(
                selected = route == tab.route,
                onClick = { nav.switchTab(tab.route) },
                icon = { Icon(tab.icon(), contentDescription = null) },
                label = { Text(tab.label) },
                alwaysShowLabel = true,
            )
        }
    }
}

private fun TravelerTab.icon(): ImageVector = when (this) {
    TravelerTab.HOME -> Icons.Outlined.Explore
    TravelerTab.SAVED -> Icons.Outlined.FavoriteBorder
    TravelerTab.TRIPS -> Icons.Outlined.Luggage
    TravelerTab.INBOX -> Icons.Outlined.QuestionAnswer
    TravelerTab.ACCOUNT -> Icons.Outlined.Person
}

private fun HostTab.icon(): ImageVector = when (this) {
    HostTab.DASHBOARD -> Icons.Outlined.Today
    HostTab.CALENDAR -> Icons.Outlined.CalendarMonth
    HostTab.RESERVATIONS -> Icons.Outlined.Luggage
    HostTab.HOUSEKEEPING -> Icons.Outlined.CleaningServices
    HostTab.MORE -> Icons.Outlined.MoreHoriz
}

/**
 * Switching tabs, not pushing.
 *
 * `saveState`/`restoreState` keep each tab's scroll position and loaded data,
 * and `launchSingleTop` stops a double-tap from stacking the same screen twice.
 */
private fun NavHostController.switchTab(route: String) {
    navigate(route) {
        popUpTo(graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}

// ---------------------------------------------------------------------------

private const val SLIDE_MS = 260

@Composable
private fun VrboNavHost(
    nav: NavHostController,
    startDestination: String,
    isHost: Boolean,
    hostUnread: Int,
) {
    NavHost(
        navController = nav,
        startDestination = startDestination,
        enterTransition = { slideInHorizontally(tween(SLIDE_MS)) { it / 4 } + fadeIn(tween(SLIDE_MS)) },
        exitTransition = { fadeOut(tween(SLIDE_MS / 2)) },
        popEnterTransition = { fadeIn(tween(SLIDE_MS)) },
        popExitTransition = { slideOutHorizontally(tween(SLIDE_MS)) { it / 4 } + fadeOut(tween(SLIDE_MS)) },
    ) {
        // --- Traveler tabs -------------------------------------------------

        composable(Routes.HOME) {
            HomeScreen(
                onSearch = { term -> nav.navigate(Routes.SEARCH + "?q=" + term) },
                onOpenListing = { id -> nav.navigate(Routes.listing(id)) },
                onOpenSearch = { nav.navigate(Routes.SEARCH) },
            )
        }

        composable(
            route = Routes.SEARCH + "?q={q}",
            arguments = listOf(navArgument("q") { type = NavType.StringType; defaultValue = "" }),
        ) { entry ->
            SearchScreen(
                initialQuery = entry.arguments?.getString("q").orEmpty(),
                onOpenListing = { id, checkIn, checkOut, adults ->
                    nav.navigate(Routes.listing(id, checkIn, checkOut, adults))
                },
                onBack = { nav.popBackStack() },
            )
        }

        composable(Routes.SAVED) {
            SavedScreen(
                onOpenWishlist = { id -> nav.navigate(Routes.wishlist(id)) },
                onOpenListing = { id -> nav.navigate(Routes.listing(id)) },
                onSignIn = { nav.navigate(Routes.signIn(Routes.SAVED)) },
                onExplore = { nav.switchTab(Routes.HOME) },
            )
        }

        composable(Routes.TRIPS) {
            TripsScreen(
                onOpenTrip = { id -> nav.navigate(Routes.trip(id)) },
                onSignIn = { nav.navigate(Routes.signIn(Routes.TRIPS)) },
                onExplore = { nav.switchTab(Routes.HOME) },
            )
        }

        composable(Routes.INBOX) {
            InboxScreen(
                host = false,
                onOpenThread = { id -> nav.navigate(Routes.thread(id)) },
                onSignIn = { nav.navigate(Routes.signIn(Routes.INBOX)) },
            )
        }

        composable(Routes.ACCOUNT) {
            AccountScreen(
                isHost = isHost,
                onSignIn = { nav.navigate(Routes.signIn(Routes.ACCOUNT)) },
                onSignUp = { nav.navigate(Routes.SIGN_UP) },
                onEditProfile = { nav.navigate(Routes.EDIT_PROFILE) },
                onSettings = { nav.navigate(Routes.SETTINGS) },
                onOpenHost = { nav.navigate(Routes.HOST_DASHBOARD) },
                onStartHosting = { nav.navigate(Routes.HOST_ONBOARDING) },
                onOpenMyJobs = { nav.navigate(Routes.MY_JOBS) },
                onWriteReview = { bookingId -> nav.navigate(Routes.writeReview(bookingId)) },
            )
        }

        // --- Traveler stack ------------------------------------------------

        composable(
            route = Routes.LISTING,
            arguments = listOf(
                navArgument("propertyId") { type = NavType.StringType },
                navArgument("checkIn") { type = NavType.StringType; defaultValue = "" },
                navArgument("checkOut") { type = NavType.StringType; defaultValue = "" },
                navArgument("adults") { type = NavType.IntType; defaultValue = 2 },
            ),
        ) { entry ->
            val args = entry.arguments!!
            val id = args.getString("propertyId")!!
            ListingScreen(
                propertyId = id,
                checkIn = args.getString("checkIn").orEmpty().ifBlank { null },
                checkOut = args.getString("checkOut").orEmpty().ifBlank { null },
                adults = args.getInt("adults"),
                onBack = { nav.popBackStack() },
                onOpenGallery = { nav.navigate(Routes.gallery(id)) },
                onOpenReviews = { nav.navigate(Routes.listingReviews(id)) },
                onBook = { checkIn, checkOut, adults ->
                    nav.navigate(Routes.book(id, checkIn, checkOut, adults))
                },
                onSignIn = { nav.navigate(Routes.signIn(Routes.listing(id))) },
                onOpenThread = { conversationId -> nav.navigate(Routes.thread(conversationId)) },
            )
        }

        composable(
            route = Routes.GALLERY,
            arguments = listOf(navArgument("propertyId") { type = NavType.StringType }),
        ) { entry ->
            GalleryScreen(
                propertyId = entry.arguments!!.getString("propertyId")!!,
                onBack = { nav.popBackStack() },
            )
        }

        composable(
            route = Routes.LISTING_REVIEWS,
            arguments = listOf(navArgument("propertyId") { type = NavType.StringType }),
        ) { entry ->
            ReviewsScreen(
                propertyId = entry.arguments!!.getString("propertyId")!!,
                onBack = { nav.popBackStack() },
            )
        }

        composable(
            route = Routes.BOOK,
            arguments = listOf(
                navArgument("propertyId") { type = NavType.StringType },
                navArgument("checkIn") { type = NavType.StringType; defaultValue = "" },
                navArgument("checkOut") { type = NavType.StringType; defaultValue = "" },
                navArgument("adults") { type = NavType.IntType; defaultValue = 2 },
            ),
        ) { entry ->
            val args = entry.arguments!!
            BookingScreen(
                propertyId = args.getString("propertyId")!!,
                initialCheckIn = args.getString("checkIn").orEmpty().ifBlank { null },
                initialCheckOut = args.getString("checkOut").orEmpty().ifBlank { null },
                initialAdults = args.getInt("adults"),
                onBack = { nav.popBackStack() },
                onSignIn = { nav.navigate(Routes.SIGN_IN) },
                onBooked = { bookingId ->
                    // Pop the whole booking flow: Back from a confirmed trip
                    // must not walk back into a payment screen.
                    nav.navigate(Routes.trip(bookingId)) {
                        popUpTo(Routes.HOME) { inclusive = false }
                    }
                },
            )
        }

        composable(
            route = Routes.TRIP,
            arguments = listOf(navArgument("bookingId") { type = NavType.StringType }),
        ) { entry ->
            val id = entry.arguments!!.getString("bookingId")!!
            TripDetailScreen(
                bookingId = id,
                onBack = { nav.popBackStack() },
                onOpenListing = { propertyId -> nav.navigate(Routes.listing(propertyId)) },
                onOpenThread = { conversationId -> nav.navigate(Routes.thread(conversationId)) },
                onWriteReview = { nav.navigate(Routes.writeReview(id)) },
            )
        }

        composable(
            route = Routes.THREAD,
            arguments = listOf(
                navArgument("conversationId") { type = NavType.StringType },
                navArgument("host") { type = NavType.BoolType; defaultValue = false },
            ),
        ) { entry ->
            val args = entry.arguments!!
            ThreadScreen(
                conversationId = args.getString("conversationId")!!,
                host = args.getBoolean("host"),
                onBack = { nav.popBackStack() },
                onOpenBooking = { bookingId ->
                    if (args.getBoolean("host")) nav.navigate(Routes.hostReservation(bookingId))
                    else nav.navigate(Routes.trip(bookingId))
                },
            )
        }

        composable(
            route = Routes.WISHLIST,
            arguments = listOf(navArgument("wishlistId") { type = NavType.StringType }),
        ) { entry ->
            WishlistScreen(
                wishlistId = entry.arguments!!.getString("wishlistId")!!,
                onBack = { nav.popBackStack() },
                onOpenListing = { id -> nav.navigate(Routes.listing(id)) },
            )
        }

        composable(
            route = Routes.WRITE_REVIEW,
            arguments = listOf(navArgument("bookingId") { type = NavType.StringType }),
        ) { entry ->
            WriteReviewScreen(
                bookingId = entry.arguments!!.getString("bookingId")!!,
                onBack = { nav.popBackStack() },
                onSubmitted = { nav.popBackStack() },
            )
        }

        // --- Auth ----------------------------------------------------------

        composable(
            route = Routes.SIGN_IN,
            arguments = listOf(navArgument("next") { type = NavType.StringType; defaultValue = "" }),
        ) { entry ->
            SignInScreen(
                onBack = { nav.popBackStack() },
                onSignUp = { nav.navigate(Routes.SIGN_UP) },
                onSignedIn = {
                    val next = entry.arguments?.getString("next").orEmpty()
                    // Replace rather than push: Back after signing in should
                    // not return to the sign-in form.
                    if (next.isNotBlank()) {
                        nav.navigate(next) { popUpTo(Routes.SIGN_IN) { inclusive = true } }
                    } else {
                        nav.popBackStack()
                    }
                },
            )
        }

        composable(Routes.SIGN_UP) {
            SignUpScreen(
                onBack = { nav.popBackStack() },
                onSignIn = { nav.navigate(Routes.SIGN_IN) },
                onSignedUp = { nav.popBackStack() },
            )
        }

        composable(Routes.EDIT_PROFILE) { EditProfileScreen(onBack = { nav.popBackStack() }) }

        composable(Routes.SETTINGS) {
            SettingsScreen(onBack = { nav.popBackStack() }, onSignedOut = { nav.switchTab(Routes.HOME) })
        }

        // --- Host ----------------------------------------------------------

        composable(Routes.HOST_DASHBOARD) {
            HostDashboardScreen(
                onOpenReservation = { id -> nav.navigate(Routes.hostReservation(id)) },
                onOpenCalendar = { nav.switchTab(Routes.HOST_CALENDAR) },
                onOpenReservations = { nav.switchTab(Routes.HOST_RESERVATIONS) },
                onOpenInbox = { nav.navigate(Routes.HOST_INBOX) },
                onOpenHousekeeping = { nav.switchTab(Routes.HOUSEKEEPING) },
                onExitHostMode = { nav.switchTab(Routes.HOME) },
            )
        }

        composable(Routes.HOST_CALENDAR) {
            HostCalendarScreen(
                onOpenReservation = { id -> nav.navigate(Routes.hostReservation(id)) },
                onOpenListingCalendar = { id -> nav.navigate(Routes.hostListingCalendar(id)) },
            )
        }

        composable(Routes.HOST_RESERVATIONS) {
            HostReservationsScreen(onOpenReservation = { id -> nav.navigate(Routes.hostReservation(id)) })
        }

        composable(
            route = Routes.HOST_RESERVATION,
            arguments = listOf(navArgument("bookingId") { type = NavType.StringType }),
        ) { entry ->
            HostReservationScreen(
                bookingId = entry.arguments!!.getString("bookingId")!!,
                onBack = { nav.popBackStack() },
                onOpenThread = { id -> nav.navigate(Routes.thread(id, host = true)) },
            )
        }

        composable(Routes.HOST_LISTINGS) {
            HostListingsScreen(onOpenListing = { id -> nav.navigate(Routes.hostListing(id)) })
        }

        composable(
            route = Routes.HOST_LISTING,
            arguments = listOf(navArgument("propertyId") { type = NavType.StringType }),
        ) { entry ->
            val id = entry.arguments!!.getString("propertyId")!!
            HostListingEditorScreen(
                propertyId = id,
                onBack = { nav.popBackStack() },
                onOpenCalendar = { nav.navigate(Routes.hostListingCalendar(id)) },
                onOpenRates = { nav.navigate(Routes.hostListingRates(id)) },
                onPreview = { nav.navigate(Routes.listing(id)) },
            )
        }

        composable(
            route = Routes.HOST_LISTING_CALENDAR,
            arguments = listOf(navArgument("propertyId") { type = NavType.StringType }),
        ) { entry ->
            HostCalendarScreen(
                singlePropertyId = entry.arguments!!.getString("propertyId"),
                onOpenReservation = { id -> nav.navigate(Routes.hostReservation(id)) },
                onOpenListingCalendar = {},
            )
        }

        composable(
            route = Routes.HOST_LISTING_RATES,
            arguments = listOf(navArgument("propertyId") { type = NavType.StringType }),
        ) { entry ->
            HostRatesScreen(
                propertyId = entry.arguments!!.getString("propertyId")!!,
                onBack = { nav.popBackStack() },
            )
        }

        composable(Routes.HOST_INBOX) {
            InboxScreen(
                host = true,
                onOpenThread = { id -> nav.navigate(Routes.thread(id, host = true)) },
                onSignIn = {},
            )
        }

        composable(Routes.HOST_EARNINGS) { HostEarningsScreen(onBack = { nav.popBackStack() }) }

        composable(Routes.HOST_REVIEWS) { HostReviewsScreen(onBack = { nav.popBackStack() }) }

        composable(Routes.HOST_SETTINGS) {
            HostMoreScreen(
                unread = hostUnread,
                onOpenListings = { nav.navigate(Routes.HOST_LISTINGS) },
                onOpenInbox = { nav.navigate(Routes.HOST_INBOX) },
                onOpenEarnings = { nav.navigate(Routes.HOST_EARNINGS) },
                onOpenReviews = { nav.navigate(Routes.HOST_REVIEWS) },
                onOpenStaff = { nav.navigate(Routes.HK_STAFF) },
                onExitHostMode = { nav.switchTab(Routes.HOME) },
            )
        }

        // --- Housekeeping --------------------------------------------------

        composable(Routes.HOUSEKEEPING) {
            HousekeepingBoardScreen(
                onOpenTask = { id -> nav.navigate(Routes.task(id)) },
                onOpenStaff = { nav.navigate(Routes.HK_STAFF) },
            )
        }

        composable(Routes.MY_JOBS) {
            MyJobsScreen(
                onOpenTask = { id -> nav.navigate(Routes.task(id)) },
                onBack = { nav.popBackStack() },
            )
        }

        composable(
            route = Routes.TASK,
            arguments = listOf(navArgument("taskId") { type = NavType.StringType }),
        ) { entry ->
            TaskScreen(
                taskId = entry.arguments!!.getString("taskId")!!,
                onBack = { nav.popBackStack() },
            )
        }

        composable(Routes.HK_STAFF) { StaffScreen(onBack = { nav.popBackStack() }) }
    }
}
