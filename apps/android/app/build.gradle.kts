plugins {
    id("com.android.application") version "8.7.2"
    id("org.jetbrains.kotlin.android") version "2.0.21"
}

android {
    namespace = "com.dtc.printbridge"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.dtc.printbridge"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0-rc1"
        val targetUrl = project.findProperty("PRINTBRIDGE_URL") as String?
            ?: "https://print-bridge-api-staging.yapxyz19.workers.dev"
        buildConfigField("String", "PRINTBRIDGE_URL", "\"$targetUrl\"")
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}
