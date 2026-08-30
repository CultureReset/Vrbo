pluginManagement {
    repositories {
        google {
            content {
                includeGroupByRegex("com\\.android.*")
                includeGroupByRegex("com\\.google.*")
                includeGroupByRegex("androidx.*")
            }
        }
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "vrbo-android"

// `:shared` is a plain Kotlin/JVM module on purpose — see its build file. It
// builds and tests with nothing but a JDK, which is what lets the data layer
// be verified in CI without an Android SDK anywhere in the picture.
include(":shared")
include(":app")
