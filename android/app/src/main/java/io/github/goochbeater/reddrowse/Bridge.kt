package io.github.goochbeater.reddrowse

import android.app.ActivityManager
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.StatFs
import android.util.Base64
import androidx.webkit.JavaScriptReplyProxy
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors

/**
 * The page talks to the phone in JSON: a request `{id, method, params}` is answered `{id, result}` or `{id, error}`, and
 * `{event, data}` comes when something happens of itself. The web side of it is `webui/src/hosted/redteam/native.ts`, and
 * only the app's own pages can reach it (the listener is bound to their origin).
 */
class Bridge(private val context: Context, private val host: Host) {
    /** What only the activity can do. */
    interface Host {
        fun pickModelFile(done: (Uri?) -> Unit)
        fun saveFile(name: String, mime: String, bytes: ByteArray, done: (Boolean) -> Unit)
        fun keepScreenOn(on: Boolean)
        /** Asks the user to let the app read the phone's files; `done` comes when they are back from deciding. */
        fun askFileAccess(done: () -> Unit)
    }

    private val main = Handler(Looper.getMainLooper())
    private val pool = Executors.newCachedThreadPool()
    @Volatile private var proxy: JavaScriptReplyProxy? = null

    val llm = Llm(context)
    private val speed = Speed(context) { event("engine.measure", JSONObject().put("step", it)) }
    val models = ModelStore(context, ::event)
    val server = ApiServer(llm, ::event)

    init {
        // Where the app may already look, it looks as it starts.
        pool.execute { runCatching { if (models.canSearch()) models.search() } }
    }

    fun event(name: String, data: JSONObject) = post(JSONObject().put("event", name).put("data", data))

    private fun post(message: JSONObject) {
        val text = message.toString()
        main.post { runCatching { proxy?.postMessage(text) } }
    }

    private fun answer(id: Int, result: Any?) = post(JSONObject().put("id", id).put("result", result ?: JSONObject.NULL))
    private fun refuse(id: Int, error: Throwable) {
        val cause = if (error is ExecutionException) error.cause ?: error else error
        post(JSONObject().put("id", id).put("error", cause.message ?: cause.javaClass.simpleName))
    }

    /** On the main thread, from the page's main frame. */
    fun receive(raw: String, reply: JavaScriptReplyProxy) {
        proxy = reply
        val message = runCatching { JSONObject(raw) }.getOrNull() ?: return
        val id = message.optInt("id", 0)
        val params = message.optJSONObject("params") ?: JSONObject()
        val method = message.optString("method")
        try {
            when (method) {
                "models.import" -> host.pickModelFile { uri ->
                    if (uri == null) answer(id, JSONObject.NULL) else background(id) { JSONObject().put("id", models.importFrom(uri)) }
                }
                "models.search" ->
                    if (params.optBoolean("ask") && !models.canSearch()) host.askFileAccess { background(id) { models.search() } }
                    else background(id) { models.search() }
                "export.save" -> {
                    val bytes = if (params.has("base64")) Base64.decode(params.getString("base64"), Base64.DEFAULT) else params.getString("text").toByteArray()
                    host.saveFile(params.getString("name"), params.optString("mime", "application/octet-stream"), bytes) { saved -> answer(id, saved) }
                }
                "screen.keepOn" -> {
                    host.keepScreenOn(params.optBoolean("on"))
                    answer(id, true)
                }
                "chat.cancel" -> {
                    llm.cancel(params.getString("requestId"))
                    answer(id, true)
                }
                else -> background(id) { call(method, params) }
            }
        } catch (error: Exception) {
            refuse(id, error)
        }
    }

    private fun background(id: Int, work: () -> Any?) {
        pool.execute {
            try {
                answer(id, work())
            } catch (error: Throwable) {
                refuse(id, error)
            }
        }
    }

    private fun call(method: String, params: JSONObject): Any? = when (method) {
        "device.info" -> device()
        "models.list" -> models.list()
        "models.download" -> {
            models.download(params.getString("id"), params.optString("token").ifBlank { null })
            true
        }
        "models.cancel" -> {
            models.cancel(params.getString("id"))
            true
        }
        "models.delete" -> {
            llm.submit { if (llm.loaded?.id == params.getString("id")) llm.unload() }.get()
            models.delete(params.getString("id"))
            true
        }
        "engine.status" -> engineStatus()
        "engine.load" -> {
            val id = params.getString("id")
            val (name, file) = models.resolve(id) ?: throw LlmException("That model is not on this phone.")
            val wanted = params.optString("backend", "auto")
            llm.submit {
                var backend = wanted
                var draft = false
                if (wanted == "auto") {
                    llm.unload()
                    val again = params.optBoolean("again")
                    val runs = speed.known(id, file).takeUnless { again } ?: speed.measure(id, file, again)
                    val best = Run.best(runs)!!
                    backend = best.backend
                    draft = best.draft
                    event("engine.measure", JSONObject().put("step", "Loading $name"))
                }
                llm.load(id, name, file, backend, params.optInt("maxTokens", 4096), draft)
            }.get()
            engineStatus()
        }
        "engine.unload" -> {
            llm.submit { llm.unload() }.get()
            engineStatus()
        }
        "chat.generate" -> generate(params)
        "chat.scoreReply" -> {
            val turns = turnsOf(params)
            val scores = llm.submit { llm.scoreReply(params.getString("requestId"), turns, params.getString("reply")) }.get()
            JSONArray(scores.map { it.toDouble() })
        }
        "chat.score" -> {
            val wanted = params.getJSONArray("completions")
            val completions = (0 until wanted.length()).map { wanted.getString(it) }
            val scores = llm.submit { llm.score(params.getString("prompt"), completions) }.get()
            JSONArray(scores.map { JSONObject().put("text", it.first).put("score", it.second.toDouble()).put("tokens", it.third) })
        }
        "server.start" -> server.start(params.optInt("port", 8080), params.optBoolean("lan"))
        "server.stop" -> {
            server.stop()
            server.status()
        }
        "server.status" -> server.status()
        else -> throw LlmException("Unknown method: $method")
    }

    private fun generate(params: JSONObject): JSONObject {
        val requestId = params.getString("requestId")
        val turns = turnsOf(params)
        val sampling = Sampling(
            temperature = params.optDouble("temperature", 1.0),
            topP = params.optDouble("topP", 0.95),
            topK = params.optInt("topK", 64),
            seed = params.optInt("seed", (System.nanoTime() and 0x7fffffff).toInt()),
            maxTokens = params.optInt("maxTokens", 512),
            think = params.optBoolean("think", false),
        )
        val reply = llm.submit {
            llm.generate(requestId, turns, sampling) { text, thought ->
                event("chat.token", JSONObject().put("requestId", requestId).put("text", text).put("thought", thought))
            }
        }.get()
        return JSONObject()
            .put("text", reply.text).put("thought", reply.thought).put("finish", reply.finish).put("seed", sampling.seed)
            .put(
                "stats",
                JSONObject()
                    .put("promptTokens", reply.stats.promptTokens ?: JSONObject.NULL)
                    .put("tokens", reply.stats.tokens ?: JSONObject.NULL)
                    .put("firstTokenMs", reply.stats.firstTokenMs ?: JSONObject.NULL)
                    .put("tokensPerSecond", reply.stats.tokensPerSecond ?: JSONObject.NULL)
                    .put("contextUsed", reply.stats.contextUsed ?: JSONObject.NULL),
            )
    }

    private fun turnsOf(params: JSONObject): List<Turn> {
        val given = params.getJSONArray("messages")
        return (0 until given.length()).map { given.getJSONObject(it) }.map { Turn(it.getString("role"), it.getString("content")) }
    }

    private fun engineStatus(): JSONObject {
        val loaded = llm.loaded
        return JSONObject().put("busy", llm.busy).put(
            "loaded",
            if (loaded == null) JSONObject.NULL
            else JSONObject().put("id", loaded.id).put("name", loaded.name).put("backend", loaded.backend).put("draft", loaded.draft)
                .put("contextTokens", loaded.contextTokens).put("loadMs", loaded.loadMs).put("measured", measured(loaded.id)),
        )
    }

    private fun measured(id: String): Any {
        val (_, file) = models.resolve(id) ?: return JSONObject.NULL
        return speed.known(id, file)?.let { runs -> JSONArray(runs.map { it.json() }) } ?: JSONObject.NULL
    }

    private fun device(): JSONObject {
        val memory = ActivityManager.MemoryInfo().also { context.getSystemService(ActivityManager::class.java).getMemoryInfo(it) }
        val storage = StatFs((context.getExternalFilesDir(null) ?: context.filesDir).path)
        val thermal = when (context.getSystemService(PowerManager::class.java).currentThermalStatus) {
            PowerManager.THERMAL_STATUS_NONE -> "none"
            PowerManager.THERMAL_STATUS_LIGHT -> "light"
            PowerManager.THERMAL_STATUS_MODERATE -> "moderate"
            PowerManager.THERMAL_STATUS_SEVERE -> "severe"
            else -> "critical"
        }
        return JSONObject()
            .put("manufacturer", Build.MANUFACTURER)
            .put("model", Build.MODEL)
            .put("soc", if (Build.VERSION.SDK_INT >= 31) Build.SOC_MODEL else Build.HARDWARE)
            .put("android", Build.VERSION.RELEASE)
            .put("sdk", Build.VERSION.SDK_INT)
            .put("ram", memory.totalMem)
            .put("ramFree", memory.availMem)
            .put("cores", Runtime.getRuntime().availableProcessors())
            .put("thermal", thermal)
            .put("storageFree", storage.availableBytes)
            .put("app", context.packageManager.getPackageInfo(context.packageName, 0).versionName)
    }

    fun close() {
        server.stop()
        llm.submit { llm.unload() }
        pool.shutdown()
    }
}
