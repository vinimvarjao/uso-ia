plugins {
    id("com.android.application") version "8.13.2"
    id("org.jetbrains.kotlin.android") version "2.3.21"
    id("org.jetbrains.kotlin.plugin.compose") version "2.3.21"
}

val chaves = file(System.getenv("USOIA_KEYDIR") ?: "${System.getProperty("user.home")}/.usoia-keys")

android {
    namespace = "io.github.vinimvarjao.usoia"
    compileSdk = 35
    buildToolsVersion = "36.1.0"
    defaultConfig {
        applicationId = "io.github.vinimvarjao.usoia"
        minSdk = 24
        targetSdk = 35
        versionCode = 5
        versionName = "0.4.0"
    }
    sourceSets {
        getByName("main") {
            manifest.srcFile("AndroidManifest.xml")
            java.srcDirs("src")
            kotlin.srcDirs("src")
            res.srcDirs("res")
        }
        getByName("test") { kotlin.srcDirs("testes") }
    }
    signingConfigs {
        if (chaves.resolve("usoia-release.keystore").exists()) create("usoia") {
            storeFile = chaves.resolve("usoia-release.keystore")
            storePassword = chaves.resolve("senha.txt").readText().trim()
            keyAlias = "usoia"
            keyPassword = storePassword
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("usoia")
        }
    }
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation(platform("androidx.compose:compose-bom:2025.08.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.10.1")
    testImplementation("junit:junit:4.13.2")
}
