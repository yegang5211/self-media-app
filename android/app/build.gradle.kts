import groovy.json.JsonSlurper

plugins {
    id("com.android.application")
}

val versionInfo = JsonSlurper().parse(rootProject.file("../version.json")) as Map<*, *>

android {
    namespace = "com.yegan.mediamobile"
    compileSdk = 35
    buildToolsVersion = "35.0.0"

    defaultConfig {
        applicationId = "com.yegan.mediamobile"
        minSdk = 26
        targetSdk = 34
        versionCode = (versionInfo["versionCode"] as Number).toInt()
        versionName = versionInfo["version"] as String
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core:1.13.1")
}
