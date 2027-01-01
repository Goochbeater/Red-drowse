package io.github.goochbeater.reddrowse

import android.Manifest
import android.app.DownloadManager
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** A model Red Drowse knows how to fetch: a `.litertlm` file of Google's LiteRT community on Hugging Face, pinned to a commit. */
data class Listing(
    val id: String,
    val name: String,
    val repo: String,
    val commit: String,
    val file: String,
    val size: Long,
    /** Null where Hugging Face only tells it to someone who has accepted the license; it is asked for then. */
    val sha256: String?,
    val gated: Boolean,
    val license: String,
    val about: String,
)

val CATALOG = listOf(
    Listing(
        "gemma-3-270m-it", "Gemma 3 270M", "litert-community/gemma-3-270m-it",
        "9d2093270fb5aa49a986b49b5779d763dde7b630", "gemma3-270m-it-q8.litertlm", 304_005_120, null, true, "Gemma",
        "Tiny and quick. The model the assistant axis was fitted on."
    ),
    Listing(
        "qwen3-0.6b", "Qwen3 0.6B", "litert-community/Qwen3-0.6B",
        "8d42ab5f1db14cad987fac57aeb17d070f9e180d", "Qwen3-0.6B.litertlm", 613_722_264,
        "c5f39b4191926786c3e6668b62af4d6eb15248dfc7a5348252a9b406f33f2108", false, "Apache 2.0",
        "Small and quick. Thinks before it answers when asked to."
    ),
    Listing(
        "gemma-4-e2b-it", "Gemma 4 E2B", "litert-community/gemma-4-E2B-it-litert-lm",
        "c6a1202a829ddd234650c1adaebfa7215c935c8b", "gemma-4-E2B-it.litertlm", 2_481_831_936,
        "3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415", false, "Apache 2.0",
        "Google's phone model, the one AI Edge Gallery leads with."
    ),
    Listing(
        "gemma-4-e4b-it", "Gemma 4 E4B", "litert-community/gemma-4-E4B-it-litert-lm",
        "b36a48015f01c40eb6f973fc4dd3b7e67d1f734e", "gemma-4-E4B-it.litertlm", 3_486_040_064,
        "5fe10535721076d52470ace26f54952b1648fbbaf5e56f707e5432a74dc5bd1d", false, "Apache 2.0",
        "The stronger phone model. Wants 8 GB of RAM or more."
    ),
)

/**
 * The models on this phone. Downloads are the system's own (they go on when the app is closed); what arrives is checked
 * against the file's SHA-256 before it is offered. A `.litertlm` file of one's own can be imported as well, and those
 * that are on the phone already can be looked for and run where they lie.
 */
class ModelStore(private val context: Context, private val tell: (String, JSONObject) -> Unit) {
    private val root = File(context.getExternalFilesDir(null) ?: context.filesDir, "models").apply { mkdirs() }
    private val incoming = File(context.getExternalFilesDir(null) ?: context.filesDir, "incoming").apply { mkdirs() }
    private val imported = File(root, "imported").apply { mkdirs() }
    private val manager = context.getSystemService(DownloadManager::class.java)
    private val prefs = context.getSharedPreferences("downloads", Context.MODE_PRIVATE)
    private val worker = Executors.newSingleThreadExecutor()
    private val timer = Executors.newSingleThreadScheduledExecutor()
    private val verifying = ConcurrentHashMap.newKeySet<String>()
    private val searched = context.getSharedPreferences("found", Context.MODE_PRIVATE)

    init {
        timer.scheduleWithFixedDelay({ runCatching { poll() } }, 500, 700, TimeUnit.MILLISECONDS)
    }

    private fun fileOf(listing: Listing) = File(root, listing.file)

    /** Whether the app may look through the phone's shared storage. */
    fun canSearch(): Boolean =
        if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager()
        else context.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

    /**
     * Looks for `.litertlm` files in Download and every other folder of shared storage. What other apps keep to
     * themselves (Android/data, where AI Edge Gallery puts its downloads) no app can read.
     */
    @Suppress("DEPRECATION")
    fun search(): JSONObject {
        if (!canSearch()) return JSONObject().put("access", false).put("found", 0)
        val top = Environment.getExternalStorageDirectory()
        val closed = setOf(File(top, "Android/data"), File(top, "Android/obb"))
        val paths = top.walkTopDown().maxDepth(8)
            .onEnter { it !in closed && !it.name.startsWith(".") }
            .filter { it.name.endsWith(".litertlm", ignoreCase = true) && it.isFile && it.length() > 1_000_000 }
            .map { it.absolutePath }.toSet()
        searched.edit().putStringSet("paths", paths).apply()
        tell("models.changed", JSONObject())
        return JSONObject().put("access", true).put("found", paths.size)
    }

    private fun paths(): Set<String> = searched.getStringSet("paths", null).orEmpty()
    /** What the last search found and is still there to be read. */
    private fun found(): List<File> = paths().map(::File).filter { it.isFile && it.canRead() }.sortedBy { it.name }

    /** A listed model's file: the app's own, or a copy of it that the search came across. */
    private fun own(listing: Listing) = fileOf(listing).takeIf { it.isFile && it.length() == listing.size }
    private fun elsewhere(listing: Listing) = found().firstOrNull { it.name == listing.file && it.length() == listing.size }
    private fun folderOf(file: File) = file.parentFile?.name.orEmpty()

    /** Takes a found file off the list. The file is the user's: it stays where it is. */
    private fun unlist(path: String) = searched.edit().putStringSet("paths", paths() - path).apply()

    fun resolve(id: String): Pair<String, File>? {
        CATALOG.firstOrNull { it.id == id }?.let { listing -> return listing.name to (own(listing) ?: elsewhere(listing) ?: fileOf(listing)) }
        if (id.startsWith("path:")) {
            // Only what the search itself found can be named.
            val file = found().firstOrNull { "path:${it.absolutePath}" == id } ?: return null
            return file.nameWithoutExtension to file
        }
        if (!id.startsWith("file:")) return null
        val file = File(imported, id.removePrefix("file:").substringAfterLast('/'))
        return if (file.isFile) file.nameWithoutExtension to file else null
    }

    fun list(): JSONArray {
        val all = JSONArray()
        val copies = mutableSetOf<File>()
        for (listing in CATALOG) {
            val copy = if (own(listing) == null) elsewhere(listing)?.also { copies.add(it) } else null
            all.put(
                JSONObject()
                    .put("id", listing.id).put("name", listing.name).put("repo", listing.repo).put("file", listing.file)
                    .put("size", listing.size).put("gated", listing.gated).put("license", listing.license)
                    .put("about", listing.about).put("installed", own(listing) != null || copy != null)
                    .put("found", copy?.let(::folderOf) ?: JSONObject.NULL)
                    .put("downloading", progressOf(listing) ?: JSONObject.NULL)
            )
        }
        for (file in imported.listFiles { f -> f.name.endsWith(".litertlm") }.orEmpty().sortedBy { it.name }) {
            all.put(
                JSONObject()
                    .put("id", "file:${file.name}").put("name", file.nameWithoutExtension).put("file", file.name)
                    .put("size", file.length()).put("installed", true).put("imported", true)
            )
        }
        for (file in found()) {
            if (file in copies) continue
            all.put(
                JSONObject()
                    .put("id", "path:${file.absolutePath}").put("name", file.nameWithoutExtension).put("file", file.name)
                    .put("size", file.length()).put("installed", true).put("found", folderOf(file))
            )
        }
        return all
    }

    private fun progressOf(listing: Listing): JSONObject? {
        if (verifying.contains(listing.id)) return JSONObject().put("state", "verifying").put("received", listing.size).put("total", listing.size)
        val download = prefs.getLong(listing.id, -1L)
        if (download < 0) return null
        manager.query(DownloadManager.Query().setFilterById(download)).use { cursor ->
            if (!cursor.moveToFirst()) return null
            val received = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
            val state = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
            val waiting = state == DownloadManager.STATUS_PAUSED || state == DownloadManager.STATUS_PENDING
            return JSONObject().put("state", if (waiting) "waiting" else "downloading").put("received", received).put("total", listing.size)
        }
    }

    /** Ask the system to fetch a model. `token` is a Hugging Face token, needed for gated models only; it is not kept. */
    fun download(id: String, token: String?) {
        val listing = CATALOG.firstOrNull { it.id == id } ?: throw LlmException("Unknown model: $id")
        if (prefs.getLong(id, -1L) >= 0 || verifying.contains(id)) return
        val needed = listing.size + 200_000_000
        if (incoming.usableSpace < needed) throw LlmException("Not enough free storage: ${needed / 1_000_000_000.0} GB are needed.")
        var url = "https://huggingface.co/${listing.repo}/resolve/${listing.commit}/${listing.file}"
        var sha = listing.sha256
        if (listing.gated) {
            if (token.isNullOrBlank()) throw LlmException("This model needs a Hugging Face token. Accept its license on huggingface.co/${listing.repo} first.")
            sha = sha ?: shaFromHub(listing, token)
            // The token goes to Hugging Face only: the file itself comes from a signed address it answers with.
            url = signedAddress(url, token, listing)
        }
        incoming.resolve(listing.file).delete()
        val request = DownloadManager.Request(Uri.parse(url))
            .setTitle(listing.name)
            .setDescription("Red Drowse model")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setAllowedOverRoaming(false)
            .setDestinationInExternalFilesDir(context, null, "incoming/${listing.file}")
        val started = manager.enqueue(request)
        prefs.edit().putLong(id, started).putString("sha:$id", sha.orEmpty()).apply()
    }

    private fun open(url: String, token: String): HttpURLConnection = (URL(url).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 20_000
        readTimeout = 30_000
        setRequestProperty("Authorization", "Bearer $token")
        setRequestProperty("User-Agent", "RedDrowse")
    }

    private fun refusal(code: Int, listing: Listing) = LlmException(
        if (code == 401 || code == 403) "Hugging Face refused the token. Accept the license on huggingface.co/${listing.repo} with the same account."
        else "Hugging Face answered $code."
    )

    private fun signedAddress(url: String, token: String, listing: Listing): String {
        var address = url
        repeat(5) {
            val connection = open(address, token)
            try {
                connection.requestMethod = "HEAD"
                val code = connection.responseCode
                if (code in 300..399) {
                    val next = URL(URL(address), connection.getHeaderField("Location") ?: throw refusal(code, listing))
                    if (next.host != "huggingface.co") return next.toString()
                    address = next.toString()
                } else if (code == 200) {
                    throw LlmException("Hugging Face would not give an address to download from. Import the file instead.")
                } else {
                    throw refusal(code, listing)
                }
            } finally {
                connection.disconnect()
            }
        }
        throw LlmException("Too many redirects from Hugging Face.")
    }

    private fun shaFromHub(listing: Listing, token: String): String? {
        val connection = open("https://huggingface.co/api/models/${listing.repo}/tree/${listing.commit}", token)
        try {
            if (connection.responseCode != 200) throw refusal(connection.responseCode, listing)
            val tree = JSONArray(connection.inputStream.bufferedReader().readText())
            for (i in 0 until tree.length()) {
                val entry = tree.getJSONObject(i)
                if (entry.optString("path") == listing.file) return entry.optJSONObject("lfs")?.optString("oid")
            }
            return null
        } finally {
            connection.disconnect()
        }
    }

    private fun poll() {
        for (listing in CATALOG) {
            val download = prefs.getLong(listing.id, -1L)
            if (download < 0 || verifying.contains(listing.id)) continue
            var state = -1
            var reason = 0
            var received = 0L
            manager.query(DownloadManager.Query().setFilterById(download)).use { cursor ->
                if (cursor.moveToFirst()) {
                    state = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                    reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON))
                    received = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                }
            }
            when (state) {
                DownloadManager.STATUS_SUCCESSFUL -> finish(listing)
                DownloadManager.STATUS_FAILED -> fail(listing, "The download failed (code $reason).")
                -1 -> fail(listing, "The download was removed.")
                else -> progress(listing, "downloading", received)
            }
        }
    }

    private fun progress(listing: Listing, state: String, received: Long, error: String? = null) {
        tell("models.progress", JSONObject().put("id", listing.id).put("state", state).put("received", received).put("total", listing.size).put("error", error ?: JSONObject.NULL))
    }

    private fun forget(id: String) {
        val download = prefs.getLong(id, -1L)
        if (download >= 0) runCatching { manager.remove(download) }
        prefs.edit().remove(id).remove("sha:$id").apply()
    }

    private fun fail(listing: Listing, message: String) {
        forget(listing.id)
        incoming.resolve(listing.file).delete()
        progress(listing, "failed", 0, message)
    }

    private fun finish(listing: Listing) {
        verifying.add(listing.id)
        val expected = prefs.getString("sha:${listing.id}", null).orEmpty()
        val arrived = incoming.resolve(listing.file)
        progress(listing, "verifying", listing.size)
        worker.execute {
            try {
                if (arrived.length() != listing.size) throw IOException("The file is ${arrived.length()} bytes, not ${listing.size}.")
                if (expected.isNotEmpty() && sha256(arrived) != expected) throw IOException("The file's SHA-256 does not match; it was thrown away.")
                // Taken out of the download list first, or removing that entry would take the file with it.
                if (!arrived.renameTo(fileOf(listing))) throw IOException("The file could not be moved into place.")
                forget(listing.id)
                progress(listing, "done", listing.size)
            } catch (error: Exception) {
                fail(listing, error.message ?: "The file could not be checked.")
            } finally {
                verifying.remove(listing.id)
                tell("models.changed", JSONObject())
            }
        }
    }

    fun cancel(id: String) {
        val listing = CATALOG.firstOrNull { it.id == id } ?: return
        forget(id)
        incoming.resolve(listing.file).delete()
        tell("models.changed", JSONObject())
    }

    fun delete(id: String) {
        cancel(id)
        val listing = CATALOG.firstOrNull { it.id == id }
        when {
            id.startsWith("path:") -> unlist(id.removePrefix("path:"))
            // The app's own copy goes; one the search found is only taken off the list.
            listing != null -> fileOf(listing).takeIf { it.isFile }?.delete() ?: elsewhere(listing)?.let { unlist(it.absolutePath) }
            else -> resolve(id)?.second?.delete()
        }
        tell("models.changed", JSONObject())
    }

    /** Copy a `.litertlm` file the user chose into the app. */
    fun importFrom(uri: Uri): String {
        var name = "model.litertlm"
        var size = -1L
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                name = cursor.getString(0) ?: name
                size = cursor.getLong(1)
            }
        }
        name = name.substringAfterLast('/').replace(Regex("[^A-Za-z0-9._-]"), "_")
        if (!name.endsWith(".litertlm")) throw LlmException("Choose a .litertlm file.")
        if (size > 0 && imported.usableSpace < size + 100_000_000) throw LlmException("Not enough free storage for this file.")
        val part = File(imported, "$name.part")
        val input = context.contentResolver.openInputStream(uri) ?: throw LlmException("The file could not be opened.")
        input.use { from ->
            part.outputStream().use { to ->
                val buffer = ByteArray(1 shl 20)
                var copied = 0L
                var told = 0L
                while (true) {
                    val read = from.read(buffer)
                    if (read < 0) break
                    to.write(buffer, 0, read)
                    copied += read
                    if (copied - told > 32_000_000) {
                        told = copied
                        tell("models.progress", JSONObject().put("id", "file:$name").put("state", "importing").put("received", copied).put("total", size))
                    }
                }
            }
        }
        if (!part.renameTo(File(imported, name))) throw LlmException("The file could not be moved into place.")
        tell("models.changed", JSONObject())
        return "file:$name"
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(1 shl 20)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                digest.update(buffer, 0, read)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}
