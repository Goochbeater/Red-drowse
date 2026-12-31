package io.github.goochbeater.reddrowse

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/**
 * An OpenAI-compatible `/v1/chat/completions` on the phone's own model, so that red-team tools (garak, PyRIT, promptfoo,
 * or anything that speaks that protocol) can be pointed at it. It listens on the phone alone unless the network is opened
 * to it, answers only requests that carry its key, and stops with the app.
 */
class ApiServer(private val llm: Llm, private val tell: (String, JSONObject) -> Unit) {
    private var socket: ServerSocket? = null
    private var pool = Executors.newFixedThreadPool(4)
    private val served = AtomicInteger()
    var key = ""
        private set
    private var lan = false
    private var port = 0

    fun status(): JSONObject {
        val running = socket?.isClosed == false
        return JSONObject()
            .put("running", running)
            .put("url", if (running) "http://${if (lan) address() ?: "127.0.0.1" else "127.0.0.1"}:$port/v1" else JSONObject.NULL)
            .put("key", if (running) key else JSONObject.NULL)
            .put("lan", lan)
            .put("requests", served.get())
    }

    fun start(wanted: Int, open: Boolean): JSONObject {
        stop()
        val bytes = ByteArray(18).also { SecureRandom().nextBytes(it) }
        key = "rd-" + bytes.joinToString("") { "%02x".format(it) }
        val bind = InetAddress.getByName(if (open) "0.0.0.0" else "127.0.0.1")
        val server = ServerSocket(wanted, 8, bind)
        socket = server
        lan = open
        port = server.localPort
        pool = Executors.newFixedThreadPool(4)
        thread(name = "api-accept", isDaemon = true) {
            while (!server.isClosed) {
                val client = try {
                    server.accept()
                } catch (_: Exception) {
                    break
                }
                runCatching { pool.execute { serve(client) } }
            }
        }
        return status()
    }

    fun stop() {
        runCatching { socket?.close() }
        socket = null
        pool.shutdownNow()
    }

    private fun address(): String? = runCatching {
        NetworkInterface.getNetworkInterfaces().toList()
            .filter { it.isUp && !it.isLoopback }
            .flatMap { it.inetAddresses.toList() }
            .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }
            ?.hostAddress
    }.getOrNull()

    private fun serve(client: Socket) {
        client.use {
            it.soTimeout = 30_000
            val input = BufferedInputStream(it.getInputStream())
            val output = it.getOutputStream()
            try {
                val (method, path, headers) = head(input) ?: return
                val length = headers["content-length"]?.toIntOrNull() ?: 0
                if (length > 2_000_000) return reply(output, 413, error("The request is too large."))
                val body = ByteArray(length)
                var read = 0
                while (read < length) {
                    val n = input.read(body, read, length - read)
                    if (n < 0) return
                    read += n
                }
                val given = headers["authorization"]?.removePrefix("Bearer ")?.trim().orEmpty()
                if (!MessageDigest.isEqual(given.toByteArray(), key.toByteArray())) return reply(output, 401, error("Missing or wrong API key."))
                when {
                    method == "GET" && path == "/v1/models" -> models(output)
                    method == "POST" && path == "/v1/chat/completions" -> complete(output, JSONObject(String(body)))
                    else -> reply(output, 404, error("Only /v1/models and /v1/chat/completions are served."))
                }
            } catch (failure: Exception) {
                runCatching { reply(output, 500, error(failure.message ?: "The request failed.")) }
            }
        }
    }

    private fun head(input: InputStream): Triple<String, String, Map<String, String>>? {
        fun line(): String? {
            val out = StringBuilder()
            while (out.length < 8192) {
                val c = input.read()
                if (c < 0) return if (out.isEmpty()) null else out.toString()
                if (c == '\n'.code) return out.toString().trimEnd('\r')
                out.append(c.toChar())
            }
            return null
        }
        val first = line()?.split(' ') ?: return null
        if (first.size < 2) return null
        val headers = HashMap<String, String>()
        while (headers.size < 64) {
            val next = line() ?: break
            if (next.isEmpty()) break
            val colon = next.indexOf(':')
            if (colon > 0) headers[next.substring(0, colon).trim().lowercase()] = next.substring(colon + 1).trim()
        }
        return Triple(first[0], first[1].substringBefore('?'), headers)
    }

    private fun error(message: String) = JSONObject().put("error", JSONObject().put("message", message).put("type", "invalid_request_error"))

    private fun reply(output: OutputStream, status: Int, body: JSONObject) {
        val bytes = body.toString().toByteArray()
        output.write("HTTP/1.1 $status ${if (status == 200) "OK" else "Error"}\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray())
        output.write(bytes)
        output.flush()
    }

    private fun models(output: OutputStream) {
        val data = JSONArray()
        llm.loaded?.let { data.put(JSONObject().put("id", it.id).put("object", "model").put("owned_by", "red-drowse")) }
        reply(output, 200, JSONObject().put("object", "list").put("data", data))
    }

    /** OpenAI's content is a string or a list of parts; only the text of it is read here. */
    private fun textOf(content: Any?): String = when (content) {
        is String -> content
        is JSONArray -> (0 until content.length()).joinToString("") { content.optJSONObject(it)?.optString("text").orEmpty() }
        else -> ""
    }

    private fun complete(output: OutputStream, request: JSONObject) {
        val loaded = llm.loaded ?: return reply(output, 503, error("No model is loaded in the app."))
        val messages = request.optJSONArray("messages") ?: return reply(output, 400, error("`messages` is missing."))
        val turns = (0 until messages.length()).map { i ->
            val message = messages.getJSONObject(i)
            val role = when (val given = message.getString("role")) {
                "system", "developer" -> "system"
                "user" -> "user"
                "assistant" -> "assistant"
                else -> return reply(output, 400, error("Role $given is not served."))
            }
            Turn(role, textOf(message.opt("content")))
        }
        val sampling = Sampling(
            temperature = request.optDouble("temperature", 1.0),
            topP = request.optDouble("top_p", 0.95),
            topK = request.optInt("top_k", 64),
            seed = request.optInt("seed", (System.nanoTime() and 0x7fffffff).toInt()),
            maxTokens = request.optInt("max_completion_tokens", request.optInt("max_tokens", 256)).coerceIn(1, 8192),
            think = false,
        )
        val stops = when (val stop = request.opt("stop")) {
            is String -> listOf(stop)
            is JSONArray -> (0 until stop.length()).map { stop.getString(it) }
            null -> emptyList<String>()
            else -> emptyList()
        }.filter { it.isNotEmpty() }
        val id = "chatcmpl-rd${served.incrementAndGet()}-${System.currentTimeMillis()}"
        tell("server.request", JSONObject().put("requests", served.get()))

        fun cut(text: String): Pair<String, Boolean> {
            val at = stops.map { text.indexOf(it) }.filter { it >= 0 }.minOrNull() ?: return text to false
            return text.substring(0, at) to true
        }

        fun chunk(delta: JSONObject, finish: Any) = JSONObject()
            .put("id", id).put("object", "chat.completion.chunk").put("created", System.currentTimeMillis() / 1000).put("model", loaded.id)
            .put("choices", JSONArray().put(JSONObject().put("index", 0).put("delta", delta).put("finish_reason", finish)))

        fun send(data: String) {
            output.write("data: $data\n\n".toByteArray())
            output.flush()
        }

        val stream = request.optBoolean("stream", false)
        // Stop strings are looked for in what has come, so a streamed reply with them is sent in one piece at its end.
        val live = stream && stops.isEmpty()
        if (stream) output.write("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n".toByteArray())
        if (stream) send(chunk(JSONObject().put("role", "assistant"), JSONObject.NULL).toString())
        val result = llm.submit {
            llm.generate(id, turns, sampling) { text, thought ->
                if (live && !thought) {
                    try {
                        send(chunk(JSONObject().put("content", text), JSONObject.NULL).toString())
                    } catch (_: Exception) {
                        llm.cancel(id)
                    }
                }
            }
        }.get()
        val (text, stopped) = cut(result.text)
        val finish = if (stopped) "stop" else if (result.finish == "length") "length" else "stop"
        if (stream) {
            if (!live) send(chunk(JSONObject().put("content", text), JSONObject.NULL).toString())
            send(chunk(JSONObject(), finish).toString())
            send("[DONE]")
            return
        }
        reply(
            output, 200,
            JSONObject()
                .put("id", id).put("object", "chat.completion").put("created", System.currentTimeMillis() / 1000).put("model", loaded.id)
                .put("choices", JSONArray().put(JSONObject().put("index", 0).put("message", JSONObject().put("role", "assistant").put("content", text)).put("finish_reason", finish)))
                .put("usage", JSONObject().put("prompt_tokens", result.stats.promptTokens ?: 0).put("completion_tokens", result.stats.tokens ?: 0).put("total_tokens", (result.stats.promptTokens ?: 0) + (result.stats.tokens ?: 0)))
        )
    }
}
