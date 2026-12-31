plugins { id("com.android.application") }

// The web app is built by `npm run build:hosted` in webui/ and packed into the APK as it is.
val web = rootProject.file("../webui/dist-hosted")

android {
    namespace = "io.github.goochbeater.reddrowse"
    compileSdk = 37

    defaultConfig {
        applicationId = "io.github.goochbeater.reddrowse"
        minSdk = 29
        targetSdk = 37
        versionCode = 3
        versionName = "0.3.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        // LiteRT-LM's native libraries for the phones this is for. (A universal APK would carry the emulator's as well.)
        // (`-Pabi=x86_64` builds for an emulator.)
        ndk { abiFilters += providers.gradleProperty("abi").getOrElse("arm64-v8a") }
    }

    buildTypes {
        // Signed with the debug key so that it can be sideloaded; not debuggable, so that nothing is held back.
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets["main"].assets.srcDir(web)

    lint { abortOnError = true; checkReleaseBuilds = true }
}

val webIsBuilt = tasks.register("webIsBuilt") {
    doLast {
        require(web.resolve("app-shell.html").isFile) { "Build the web app first: (cd webui && npm run build:hosted)" }
    }
}
tasks.named("preBuild") { dependsOn(webIsBuilt) }

dependencies {
    implementation("com.google.ai.edge.litertlm:litertlm-android:0.21.0")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.core:core-ktx:1.20.0")
    implementation("androidx.activity:activity-ktx:1.13.1")
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
}
