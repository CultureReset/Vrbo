package com.vrbo.app.ui.theme

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat

/**
 * The design system.
 *
 * Same palette, scale and spacing as the web app, so a traveler who books on
 * their laptop and checks in on their phone is looking at one product. The
 * values are duplicated rather than shared because there is no sane way to
 * share a CSS custom property with a Compose theme, and drift is caught by
 * looking at the two side by side.
 *
 * Deliberately **not** using Material You dynamic colour. A booking app's
 * brand is not a suggestion, and a listing photo next to a wallpaper-derived
 * accent looks like a bug rather than personalisation.
 */

// --- Palette ---------------------------------------------------------------

private val Ink900 = Color(0xFF12181F)
private val Ink700 = Color(0xFF3D4A57)
private val Ink600 = Color(0xFF5A6875)
private val Ink500 = Color(0xFF7A8794)
private val Ink300 = Color(0xFFC2CAD2)
private val Ink200 = Color(0xFFDDE3E8)
private val Ink100 = Color(0xFFEDF1F4)
private val Ink050 = Color(0xFFF5F7F9)
private val Paper = Color(0xFFFBFAF8)
private val White = Color(0xFFFFFFFF)

private val Brand = Color(0xFF0B4A6F)
private val BrandDark = Color(0xFF073650)
private val BrandLight = Color(0xFFE3EFF6)
private val Accent = Color(0xFFC4551F)

private val Success = Color(0xFF1F7A4D)
private val SuccessBg = Color(0xFFE6F4EC)
private val Warning = Color(0xFFB07203)
private val WarningBg = Color(0xFFFDF3E0)
private val Danger = Color(0xFFC0392B)
private val DangerBg = Color(0xFFFBEBE9)
private val Info = Color(0xFF1B6AA5)
private val InfoBg = Color(0xFFE7F0F8)

private val LightColors = lightColorScheme(
    primary = Brand,
    onPrimary = White,
    primaryContainer = BrandLight,
    onPrimaryContainer = BrandDark,
    secondary = Accent,
    onSecondary = White,
    background = Paper,
    onBackground = Ink900,
    surface = White,
    onSurface = Ink900,
    surfaceVariant = Ink050,
    onSurfaceVariant = Ink600,
    outline = Ink200,
    outlineVariant = Ink100,
    error = Danger,
    onError = White,
    errorContainer = DangerBg,
    onErrorContainer = Danger,
)

/**
 * Dark mode, tuned rather than inverted.
 *
 * The surfaces sit a little lighter than pure black on purpose: a screen full
 * of listing photography against #000 makes every image look like it is
 * floating, and OLED smearing on scroll is worse than the battery saving.
 */
private val DarkColors = darkColorScheme(
    primary = Color(0xFF7FB6DA),
    onPrimary = Color(0xFF06263A),
    primaryContainer = Color(0xFF0E3B57),
    onPrimaryContainer = Color(0xFFD3E7F3),
    secondary = Color(0xFFE0956B),
    onSecondary = Color(0xFF3A1A08),
    background = Color(0xFF12161A),
    onBackground = Color(0xFFE8EDF1),
    surface = Color(0xFF1A2026),
    onSurface = Color(0xFFE8EDF1),
    surfaceVariant = Color(0xFF232B33),
    onSurfaceVariant = Color(0xFFA9B6C2),
    outline = Color(0xFF39434D),
    outlineVariant = Color(0xFF2A333B),
    error = Color(0xFFE98B80),
    onError = Color(0xFF3E0B06),
    errorContainer = Color(0xFF4A1712),
    onErrorContainer = Color(0xFFF7D6D2),
)

/**
 * Semantic colours Material3 has no slot for.
 *
 * A "confirmed" chip is not `primary` and a "same-day turnover" warning is not
 * `error` — they are their own meanings, used identically across a dozen
 * screens, so they get names rather than being spelled out at each call site.
 */
data class VrboColors(
    val success: Color,
    val successContainer: Color,
    val warning: Color,
    val warningContainer: Color,
    val danger: Color,
    val dangerContainer: Color,
    val info: Color,
    val infoContainer: Color,
    val muted: Color,
    val subtle: Color,
    val divider: Color,
    /** Behind a photo, so white text on it stays legible. */
    val scrim: Color,
    val star: Color,
)

private val LightExtras = VrboColors(
    success = Success, successContainer = SuccessBg,
    warning = Warning, warningContainer = WarningBg,
    danger = Danger, dangerContainer = DangerBg,
    info = Info, infoContainer = InfoBg,
    muted = Ink600, subtle = Ink500, divider = Ink200,
    scrim = Color(0x66000000), star = Color(0xFF12181F),
)

private val DarkExtras = VrboColors(
    success = Color(0xFF6FC79A), successContainer = Color(0xFF12351F),
    warning = Color(0xFFE0B95F), warningContainer = Color(0xFF3B2E10),
    danger = Color(0xFFE98B80), dangerContainer = Color(0xFF4A1712),
    info = Color(0xFF7FB6DA), infoContainer = Color(0xFF12303F),
    muted = Color(0xFFA9B6C2), subtle = Color(0xFF8494A1), divider = Color(0xFF39434D),
    scrim = Color(0x80000000), star = Color(0xFFE8EDF1),
)

val LocalVrboColors = staticCompositionLocalOf { LightExtras }

/** Spacing scale. Four points, not fifteen — consistency beats expressiveness. */
object Spacing {
    val xs = 4.dp
    val sm = 8.dp
    val md = 12.dp
    val lg = 16.dp
    val xl = 24.dp
    val xxl = 32.dp
    val xxxl = 48.dp

    /** The horizontal page gutter. Every screen uses this and nothing else. */
    val gutter = 16.dp

    /**
     * The floor for anything a thumb has to hit.
     *
     * 48dp rather than the 44 the web app uses: Android's own guidance, and a
     * touchscreen is the only input here, so there is no mouse case to keep
     * dense.
     */
    val touchTarget = 48.dp
}

object Radius {
    val sm = 8.dp
    val md = 12.dp
    val lg = 16.dp
    val xl = 24.dp
    val pill = 999.dp
}

// --- Typography ------------------------------------------------------------

private val Type = Typography(
    displayLarge = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.Bold,
        fontSize = 32.sp, lineHeight = 38.sp, letterSpacing = (-0.5).sp,
    ),
    displayMedium = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.Bold,
        fontSize = 26.sp, lineHeight = 32.sp, letterSpacing = (-0.3).sp,
    ),
    headlineMedium = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.SemiBold,
        fontSize = 22.sp, lineHeight = 28.sp,
    ),
    headlineSmall = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.SemiBold,
        fontSize = 18.sp, lineHeight = 24.sp,
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp, lineHeight = 22.sp,
    ),
    titleSmall = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.SemiBold,
        fontSize = 14.sp, lineHeight = 20.sp,
    ),
    bodyLarge = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.Normal,
        fontSize = 16.sp, lineHeight = 24.sp,
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.Normal,
        fontSize = 14.sp, lineHeight = 20.sp,
    ),
    bodySmall = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.Normal,
        fontSize = 12.sp, lineHeight = 16.sp,
    ),
    labelLarge = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.SemiBold,
        fontSize = 15.sp, lineHeight = 20.sp,
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.SemiBold,
        fontSize = 13.sp, lineHeight = 18.sp,
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.Default, fontWeight = FontWeight.Medium,
        fontSize = 11.sp, lineHeight = 15.sp, letterSpacing = 0.4.sp,
    ),
)

// ---------------------------------------------------------------------------

@Composable
fun VrboTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val colors = if (darkTheme) DarkColors else LightColors
    val extras = if (darkTheme) DarkExtras else LightExtras

    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as Activity).window
            // Edge-to-edge: the app draws behind the system bars and handles
            // its own insets, which is what lets a photo gallery run under the
            // status bar the way it should.
            WindowCompat.setDecorFitsSystemWindows(window, false)
            WindowCompat.getInsetsController(window, view).apply {
                isAppearanceLightStatusBars = !darkTheme
                isAppearanceLightNavigationBars = !darkTheme
            }
        }
    }

    CompositionLocalProvider(LocalVrboColors provides extras) {
        MaterialTheme(colorScheme = colors, typography = Type, content = content)
    }
}

/** `VrboTheme.colors.success` — shorter than the CompositionLocal at call sites. */
object VrboTheme {
    val colors: VrboColors
        @Composable get() = LocalVrboColors.current
}

/** Maps the shared module's tone strings onto real colours. */
@Composable
fun toneColor(tone: String): Pair<Color, Color> {
    val c = VrboTheme.colors
    return when (tone) {
        "success" -> c.success to c.successContainer
        "warning" -> c.warning to c.warningContainer
        "danger" -> c.danger to c.dangerContainer
        "info" -> c.info to c.infoContainer
        else -> MaterialTheme.colorScheme.onSurfaceVariant to MaterialTheme.colorScheme.surfaceVariant
    }
}

/** Parses a `#rrggbb` from the API — staff colours arrive as hex strings. */
fun parseHexColor(hex: String, fallback: Color = Brand): Color =
    runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(fallback)
