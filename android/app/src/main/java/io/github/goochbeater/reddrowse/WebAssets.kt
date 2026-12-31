package io.github.goochbeater.reddrowse

import android.content.res.AssetManager
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import java.io.FileNotFoundException
import java.io.InputStream

/**
 * The built web app, served out of the APK at its own https origin, as drowse.ai serves it: the page's address for a route,
 * and the headers that isolate it. Nothing of the app comes from the network.
 */
class WebAssets(private val assets: AssetManager) : WebViewAssetLoader.PathHandler {
    /** The pages the app's own router draws. */
    private val shell = setOf("", "app", "redteam")

    override fun handle(path: String): WebResourceResponse {
        val clean = path.trim('/')
        val wanted = when {
            clean in shell -> "app-shell.html"
            '.' !in clean.substringAfterLast('/') -> "$clean.html"
            else -> clean
        }
        if (wanted.split('/').any { it == ".." }) return missing()
        val stream = open(wanted) ?: return missing()
        val type = mime(wanted)
        val text = type.startsWith("text/") || type.endsWith("json") || type.endsWith("javascript") || type == "image/svg+xml"
        return WebResourceResponse(
            type, if (text) "utf-8" else null, 200, "OK",
            mapOf(
                "Cross-Origin-Opener-Policy" to "same-origin",
                "Cross-Origin-Embedder-Policy" to "require-corp",
                "Cross-Origin-Resource-Policy" to "same-origin",
                "X-Content-Type-Options" to "nosniff",
                "Cache-Control" to "no-cache",
            ),
            stream,
        )
    }

    private fun open(path: String): InputStream? = try {
        assets.open(path)
    } catch (_: FileNotFoundException) {
        null
    }

    private fun missing() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "Not found".byteInputStream())

    private fun mime(path: String): String = when (path.substringAfterLast('.').lowercase()) {
        "html" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "webmanifest" -> "application/manifest+json"
        "wasm" -> "application/wasm"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "ico" -> "image/x-icon"
        "woff2" -> "font/woff2"
        "txt", "md" -> "text/plain"
        else -> "application/octet-stream"
    }
}
