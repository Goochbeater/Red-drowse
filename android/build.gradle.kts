buildscript {
    repositories {
        google()
        mavenCentral()
    }
    // LiteRT-LM is built with a newer Kotlin than the Android plugin brings.
    dependencies { classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.4.20") }
}
plugins { id("com.android.application") version "9.5.3" apply false }
