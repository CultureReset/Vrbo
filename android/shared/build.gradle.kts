plugins {
    alias(libs.plugins.kotlin.jvm)
}

/**
 * The data layer, and deliberately a plain Kotlin/JVM module rather than an
 * Android library.
 *
 * Two things follow from that, both of them the point:
 *
 *  1. It builds and tests with nothing but a JDK. No SDK, no emulator, no
 *     device — so the models, the JSON codec, the API client and every piece
 *     of screen logic are verifiable in CI in a couple of seconds, and can be
 *     contract-tested against a running API server.
 *
 *  2. It cannot accidentally reach for an Android API. `android.util.Log`,
 *     `Context`, `SharedPreferences` — none of them are on the classpath, so
 *     the compiler enforces the separation instead of a code review doing it.
 *
 * It also has **no third-party dependencies**. JSON is parsed by hand
 * (`json/Json.kt`) and HTTP goes through an interface the platform supplies,
 * which keeps the module's transitive graph empty and its behaviour ours.
 */

java {
    // 17 because that is what the Android Gradle Plugin compiles `:app`
    // against, and a module `:app` depends on cannot emit newer bytecode than
    // `:app` itself. Set as source/target rather than as a `jvmToolchain` so
    // the build works on any JDK ≥ 17 without downloading a second one.
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        // Restricts the *API surface* to 17, not just the bytecode version —
        // without it, a JDK 21 build happily links against a JDK 21 method
        // that is absent at runtime on 17.
        freeCompilerArgs.add("-Xjdk-release=17")
        // Warnings are the early form of the bugs found later.
        allWarningsAsErrors.set(true)
    }
}

dependencies {
    testImplementation(kotlin("test"))
    // For `Assumptions.assumeTrue`, which is how the contract tests skip
    // themselves when no API server is pointed at.
    testImplementation("org.junit.jupiter:junit-jupiter-api:5.11.4")
}

tasks.test {
    useJUnitPlatform()
    testLogging { events("passed", "skipped", "failed") }

    // Contract tests hit a real API server and are skipped unless one is
    // pointed at, so `gradle test` stays green offline.
    systemProperty("vrbo.api", System.getProperty("vrbo.api") ?: "")
}
