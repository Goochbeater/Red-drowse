package io.github.goochbeater.reddrowse

import android.content.Context
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.ExperimentalApi
import com.google.ai.edge.litertlm.ModelInfo
import com.google.ai.edge.litertlm.SpeculativeDecodingConfig
import com.google.ai.edge.litertlm.SpeculativeDecodingMode
import com.google.ai.edge.litertlm.benchmark
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** One way of running a model and what it managed, or why it did not. */
data class Run(val backend: String, val draft: Boolean, val tokensPerSecond: Double?, val firstTokenMs: Double?, val error: String?) {
    /** Seconds for a reply of an ordinary length: what the ways are compared by. */
    val reply: Double? = if (tokensPerSecond == null || tokensPerSecond <= 0) null else (firstTokenMs ?: 0.0) / 1000 + REPLY_TOKENS / tokensPerSecond

    fun json(): JSONObject = JSONObject().put("backend", backend).put("draft", draft)
        .put("tokensPerSecond", tokensPerSecond ?: JSONObject.NULL).put("firstTokenMs", firstTokenMs ?: JSONObject.NULL)
        .put("error", error ?: JSONObject.NULL)

    companion object {
        private const val REPLY_TOKENS = 200.0

        fun of(json: JSONObject) = Run(
            json.getString("backend"),
            json.getBoolean("draft"),
            json.optDouble("tokensPerSecond").takeUnless { it.isNaN() },
            json.optDouble("firstTokenMs").takeUnless { it.isNaN() },
            if (json.isNull("error")) null else json.getString("error"),
        )

        fun fastest(runs: List<Run>): Run? = runs.filter { it.reply != null }.minByOrNull { it.reply!! }
    }
}

/**
 * Which processor runs each model fastest on this phone is measured, not guessed: a small model can be quicker on the CPU
 * than on the GPU, and a model that carries a drafter may or may not be quicker with it. Each model file is measured once.
 * A GPU driver can take the whole app down where an engine would raise an error, so what is about to run is written down
 * first, and whatever was running when the app last died is not tried again unless asked.
 */
@OptIn(ExperimentalApi::class)
class Speed(context: Context, private val progress: (String) -> Unit) {
    private val kept = context.getSharedPreferences("speed", Context.MODE_PRIVATE)
    private val cache = File(context.cacheDir, "litertlm")

    private fun key(id: String, file: File) = "$id:${file.length()}"

    fun known(id: String, file: File): List<Run>? = runCatching {
        val written = JSONArray(kept.getString(key(id, file), null) ?: return null)
        (0 until written.length()).map { Run.of(written.getJSONObject(it)) }.takeIf { Run.fastest(it) != null }
    }.getOrNull()

    /** Engine thread, with no engine loaded (two would not fit in memory). */
    fun measure(id: String, file: File, again: Boolean): List<Run> {
        val key = key(id, file)
        if (again) kept.edit().remove("$key:crashed").remove("running").commit()
        // What was running when the app died.
        kept.getString("running", null)?.let { died ->
            val (model, way) = died.split('|', limit = 2)
            kept.edit()
                .putStringSet("$model:crashed", kept.getStringSet("$model:crashed", emptySet()).orEmpty() + way)
                .remove("running")
                .commit()
        }
        val crashed = kept.getStringSet("$key:crashed", emptySet()).orEmpty()
        val runs = mutableListOf(attempt(key, file, "gpu", false, crashed), attempt(key, file, "cpu", false, crashed))
        if (hasDrafter(file)) {
            val best = Run.fastest(runs)
            if (best != null) runs += attempt(key, file, best.backend, true, crashed)
        }
        if (Run.fastest(runs) == null) {
            throw LlmException("Neither the GPU nor the CPU could run this model: ${runs.mapNotNull { it.error }.distinct().joinToString("; ")}")
        }
        kept.edit().putString(key, JSONArray(runs.map { it.json() }).toString()).apply()
        return runs
    }

    private fun hasDrafter(file: File): Boolean = runCatching {
        ModelInfo.from(file.absolutePath).use { (it as? ModelInfo.Llm)?.hasSpeculativeDecodingSupport() == true }
    }.getOrDefault(false)

    private fun attempt(key: String, file: File, backend: String, draft: Boolean, crashed: Set<String>): Run {
        val way = if (draft) "$backend+drafter" else backend
        if (way in crashed) return Run(backend, draft, null, null, "The app crashed the last time it tried this")
        progress("Measuring ${way.uppercase().replace("+DRAFTER", " with its drafter")}")
        kept.edit().putString("running", "$key|$way").commit()
        return try {
            val info = benchmark(
                modelPath = file.absolutePath,
                backend = if (backend == "cpu") Backend.CPU(numOfThreads = bigCores()) else Backend.GPU(),
                prefillTokens = 128,
                decodeTokens = 64,
                cacheDir = cache.apply { mkdirs() }.absolutePath,
                speculativeDecodingConfig = SpeculativeDecodingConfig(if (draft) SpeculativeDecodingMode.ON else SpeculativeDecodingMode.OFF),
            )
            Run(backend, draft, info.lastDecodeTokensPerSecond, info.timeToFirstTokenInSecond * 1000, null)
        } catch (error: Throwable) {
            Run(backend, draft, null, null, error.message ?: error.javaClass.simpleName)
        } finally {
            kept.edit().remove("running").commit()
        }
    }
}
