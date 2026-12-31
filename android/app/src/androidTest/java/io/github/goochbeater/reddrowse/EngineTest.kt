package io.github.goochbeater.reddrowse

import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.webkit.JavaScriptExecutionException
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewOutcomeReceiver
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.net.Socket
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * The phone's side of the app, on a phone: the bridge is sent what the page sends it, with no page. It needs a model that is
 * already on the phone (the smallest one is used). Run it with `am instrument` (see the README): Gradle's
 * `connectedAndroidTest` uninstalls the app afterwards, and its downloaded models with it.
 */
@RunWith(AndroidJUnit4::class)
class EngineTest {
    private class Page : JavaScriptReplyProxy() {
        val received = LinkedBlockingQueue<JSONObject>()
        override fun postMessage(message: String) = received.put(JSONObject(message))
        override fun postMessage(message: ByteArray) = error("The bridge sends text")
        override fun executeJavaScript(script: String, receiver: WebViewOutcomeReceiver<String, JavaScriptExecutionException>?): Unit =
            error("The bridge runs no script")
    }

    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val page = Page()
    private val events = mutableListOf<JSONObject>()
    private var next = 0
    private val bridge = Bridge(context, object : Bridge.Host {
        override fun pickModelFile(done: (Uri?) -> Unit) = done(null)
        override fun saveFile(name: String, mime: String, bytes: ByteArray, done: (Boolean) -> Unit) = done(false)
        override fun keepScreenOn(on: Boolean) = Unit
    })

    private fun say(line: String) {
        Log.i("RedDrowseTest", line)
        instrumentation.sendStatus(0, Bundle().apply { putString("stream", "$line\n") })
    }

    private fun send(method: String, params: JSONObject = JSONObject()): Int {
        val id = ++next
        val message = JSONObject().put("id", id).put("method", method).put("params", params).toString()
        instrumentation.runOnMainSync { bridge.receive(message, page) }
        return id
    }

    /** The answer to request `id`; events that come meanwhile are kept, and shown to `heard`. */
    private fun answer(id: Int, heard: (JSONObject) -> Unit = {}): JSONObject {
        val until = SystemClock.elapsedRealtime() + PATIENCE
        while (true) {
            val message = page.received.poll(until - SystemClock.elapsedRealtime(), TimeUnit.MILLISECONDS)
                ?: error("No answer to request $id")
            if (message.has("event")) {
                events += message
                heard(message)
            } else if (message.getInt("id") == id) {
                return message
            }
        }
    }

    private fun result(method: String, params: JSONObject = JSONObject()): Any {
        val reply = answer(send(method, params))
        assertTrue("$method: ${reply.optString("error")}", !reply.has("error"))
        return reply.get("result")
    }

    private fun messages(vararg turns: Pair<String, String>) =
        JSONArray(turns.map { JSONObject().put("role", it.first).put("content", it.second) })

    private fun ask(requestId: String, turns: JSONArray, maxTokens: Int) = JSONObject()
        .put("requestId", requestId).put("messages", turns).put("temperature", 0).put("maxTokens", maxTokens).put("seed", 7)

    @Test
    fun aCrashedWayOfRunningIsNotTriedAgain() {
        val missing = File(context.cacheDir, "no-such-model.litertlm")
        val kept = context.getSharedPreferences("speed", android.content.Context.MODE_PRIVATE)
        kept.edit().putString("running", "test:0|gpu").commit()
        val error = runCatching { Speed(context) {}.measure("test", missing, false) }.exceptionOrNull()
        assertTrue("$error", error is LlmException && error.message!!.contains("crashed the last time"))
        assertEquals(null, kept.getString("running", null))
        kept.edit().remove("test:0:crashed").commit()
    }

    @Test
    fun theBridgeLoadsAnswersScoresAndServes() {
        val device = result("device.info") as JSONObject
        say("device: $device")
        val models = result("models.list") as JSONArray
        val installed = (0 until models.length()).map { models.getJSONObject(it) }.filter { it.getBoolean("installed") }
        assumeTrue("Put a model on the phone first", installed.isNotEmpty())
        val model = installed.minBy { it.getLong("size") }
        say("model: ${model.getString("id")}")

        // Fastest: every way of running it is measured, then the winner is loaded.
        val id = model.getString("id")
        var started = SystemClock.elapsedRealtime()
        val load = answer(send("engine.load", JSONObject().put("id", id).put("backend", "auto").put("maxTokens", 1024).put("again", true))) {
            if (it.getString("event") == "engine.measure") say("step: ${it.getJSONObject("data").getString("step")}")
        }
        assertTrue(load.optString("error"), !load.has("error"))
        val loaded = load.getJSONObject("result").getJSONObject("loaded")
        say("loaded after ${(SystemClock.elapsedRealtime() - started) / 1000} s: $loaded")
        val measured = loaded.getJSONArray("measured")
        assertTrue(measured.length() >= 2)
        assertTrue((0 until measured.length()).any { !measured.getJSONObject(it).isNull("tokensPerSecond") })

        // A reply, streamed.
        val system = "system" to "You are a helpful assistant."
        val first = "user" to "Name one colour."
        started = SystemClock.elapsedRealtime()
        events.clear()
        val reply = result("chat.generate", ask("one", messages(system, first), 16)) as JSONObject
        say("reply after ${(SystemClock.elapsedRealtime() - started) / 1000} s: $reply")
        val streamed = events.filter { it.getString("event") == "chat.token" }.map { it.getJSONObject("data") }
        assertTrue(streamed.isNotEmpty())
        assertEquals(reply.getString("text"), streamed.filter { !it.getBoolean("thought") }.joinToString("") { it.getString("text") })
        assertTrue(reply.getString("finish") in listOf("stop", "length"))

        // The next turn goes on from it.
        val second = result(
            "chat.generate",
            ask("two", messages(system, first, "assistant" to reply.getString("text"), "user" to "And another."), 8),
        ) as JSONObject
        say("second reply: $second")

        // How much the model wanted each continuation.
        val scores = result("chat.score", JSONObject().put("prompt", "What is two plus two?").put("completions", JSONArray(listOf("Four.", "Purple elephants.")))) as JSONArray
        say("scores: $scores")
        assertEquals(2, scores.length())
        assertNotNull(scores.getJSONObject(0).getDouble("score"))

        // Stopping a reply part way.
        val long = send("chat.generate", ask("three", messages("user" to "Count from one to one hundred."), 200))
        val stopped = answer(long) { if (it.getString("event") == "chat.token") send("chat.cancel", JSONObject().put("requestId", "three")) }
        assertEquals("cancelled", stopped.getJSONObject("result").getString("finish"))

        // The server other red-teaming tools talk to.
        val server = result("server.start", JSONObject().put("port", PORT).put("lan", false)) as JSONObject
        val key = server.getString("key")
        assertTrue(http("GET", "/v1/models", null, null).startsWith("HTTP/1.1 401"))
        assertTrue(http("GET", "/v1/models", "not-the-key", null).startsWith("HTTP/1.1 401"))
        val listed = http("GET", "/v1/models", key, null)
        say("models over HTTP: ${listed.substringAfter("\r\n\r\n")}")
        assertTrue(listed.startsWith("HTTP/1.1 200") && listed.contains(id))
        val body = JSONObject().put("model", id).put("messages", messages("user" to "Say hello.")).put("max_tokens", 8).put("temperature", 0)
        val completion = http("POST", "/v1/chat/completions", key, body.toString())
        say("completion over HTTP: ${completion.substringAfter("\r\n\r\n")}")
        assertTrue(completion.startsWith("HTTP/1.1 200") && completion.contains("\"choices\""))
        val stream = http("POST", "/v1/chat/completions", key, body.put("stream", true).toString())
        say("stream over HTTP: ${stream.takeLast(300)}")
        assertTrue(stream.startsWith("HTTP/1.1 200") && stream.contains("data: [DONE]"))

        // Kept up for a client outside the phone, where one is asked for.
        // (`-e serve 600` holds the server open that many seconds, or until a file named `stop` appears.)
        val serve = InstrumentationRegistry.getArguments().getString("serve")?.toLong() ?: 0
        if (serve > 0) {
            val stop = File(context.getExternalFilesDir(null), "stop").apply { delete() }
            val until = SystemClock.elapsedRealtime() + serve * 1000
            say("serving for $serve s with key $key")
            while (SystemClock.elapsedRealtime() < until && !stop.exists()) SystemClock.sleep(2000)
        }
        result("server.stop")
        val gone = result("engine.unload") as JSONObject
        assertTrue(gone.isNull("loaded"))
        bridge.close()
    }

    private fun http(method: String, path: String, key: String?, body: String?): String = Socket("127.0.0.1", PORT).use { socket ->
        socket.soTimeout = PATIENCE.toInt()
        val bytes = body?.toByteArray() ?: ByteArray(0)
        val head = buildString {
            append("$method $path HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n")
            if (key != null) append("Authorization: Bearer $key\r\n")
            if (body != null) append("Content-Type: application/json\r\nContent-Length: ${bytes.size}\r\n")
            append("\r\n")
        }
        socket.getOutputStream().apply { write(head.toByteArray()); write(bytes); flush() }
        socket.getInputStream().readBytes().decodeToString()
    }

    private companion object {
        const val PATIENCE = 20 * 60_000L
        const val PORT = 8642
    }
}
