package io.github.goochbeater.reddrowse

import android.content.Context
import android.os.SystemClock
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Content
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.Conversation
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.ExperimentalApi
import com.google.ai.edge.litertlm.ExperimentalFlags
import com.google.ai.edge.litertlm.InputData
import com.google.ai.edge.litertlm.Message
import com.google.ai.edge.litertlm.MessageCallback
import com.google.ai.edge.litertlm.ModelInfo
import com.google.ai.edge.litertlm.SamplerConfig
import com.google.ai.edge.litertlm.Session
import com.google.ai.edge.litertlm.SessionConfig
import com.google.ai.edge.litertlm.SpeculativeDecodingConfig
import com.google.ai.edge.litertlm.SpeculativeDecodingMode
import com.google.ai.edge.litertlm.ThinkingConfig
import java.io.File
import java.util.concurrent.CancellationException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.Future

data class Turn(val role: String, val content: String)

data class Sampling(
    val temperature: Double,
    val topP: Double,
    val topK: Int,
    val seed: Int,
    val maxTokens: Int,
    val think: Boolean,
)

data class Loaded(val id: String, val name: String, val backend: String, val draft: Boolean, val contextTokens: Int, val loadMs: Long)

data class Stats(
    val promptTokens: Int?,
    val tokens: Int?,
    val firstTokenMs: Double?,
    val tokensPerSecond: Double?,
    val contextUsed: Int?,
)

data class Reply(val text: String, val thought: String, val finish: String, val stats: Stats)

class LlmException(message: String) : Exception(message)

/**
 * LiteRT-LM, run the way Google AI Edge Gallery runs it: one engine holding one model, and a conversation that keeps its
 * KV cache for as long as each request continues it. Everything that touches the engine happens on one thread, one request
 * at a time (the app and the API server share it); [cancel] alone may come from anywhere.
 */
@OptIn(ExperimentalApi::class)
class Llm(private val context: Context) {
    private val thread = Executors.newSingleThreadExecutor { run ->
        Thread(run, "litertlm").apply { priority = Thread.MAX_PRIORITY }
    }

    @Volatile var loaded: Loaded? = null
        private set
    @Volatile var busy = false
        private set

    private var engine: Engine? = null
    private var conversation: Conversation? = null
    private var conversationKey: String = ""
    @Volatile private var running: Conversation? = null
    @Volatile private var scoring: Session? = null
    @Volatile private var runningId: String? = null
    private val cancelled = HashSet<String>()

    fun <T> submit(work: () -> T): Future<T> = thread.submit<T> {
        busy = true
        try {
            work()
        } finally {
            busy = false
        }
    }

    /** Must be called on the engine thread (through [submit]). */
    fun load(id: String, name: String, file: File, backend: String, maxTokens: Int, draft: Boolean = false): Loaded {
        unload()
        if (!file.isFile) throw LlmException("The model file is missing: ${file.name}")
        val chosen = if (backend == "cpu") Backend.CPU(numOfThreads = bigCores()) else Backend.GPU()
        val info = describe(file)
        val window = if (info != null && info.first > 0 && !info.second) minOf(maxTokens, info.first) else maxTokens
        val started = SystemClock.elapsedRealtime()
        ExperimentalFlags.enableBenchmark = true
        val next = Engine(
            EngineConfig(
                modelPath = file.absolutePath,
                backend = chosen,
                maxNumTokens = window,
                // (Said either way, so that what runs is what was measured.)
                speculativeDecodingConfig = SpeculativeDecodingConfig(if (draft) SpeculativeDecodingMode.ON else SpeculativeDecodingMode.OFF),
                // Compiled GPU programs are kept here, so a second load is much quicker than the first.
                cacheDir = File(context.cacheDir, "litertlm").apply { mkdirs() }.absolutePath,
            )
        )
        try {
            next.initialize()
        } catch (error: Throwable) {
            runCatching { next.close() }
            throw LlmException("${backend.uppercase()} could not run this model: ${error.message}")
        }
        engine = next
        return Loaded(id, name, if (backend == "cpu") "cpu" else "gpu", draft, window, SystemClock.elapsedRealtime() - started)
            .also { loaded = it }
    }

    /** Engine thread. */
    fun unload() {
        dropConversation()
        engine?.let { runCatching { it.close() } }
        engine = null
        loaded = null
    }

    /** Context window the file was exported with, and whether it can be made any size. */
    fun describe(file: File): Pair<Int, Boolean>? = runCatching {
        ModelInfo.from(file.absolutePath).use { it.maxContextTokens() to it.isDynamicContext() }
    }.getOrNull()

    private fun dropConversation() {
        conversation?.let { runCatching { it.close() } }
        conversation = null
        conversationKey = ""
    }

    private fun keyOf(system: String, history: List<Turn>, sampling: Sampling): String =
        listOf(system, sampling.toString(), history.joinToString("\u0001") { "${it.role}\u0002${it.content}" }).joinToString("\u0003")

    private fun message(turn: Turn): Message =
        if (turn.role == "assistant") Message.model(turn.content) else Message.user(turn.content)

    private fun samplerOf(sampling: Sampling): SamplerConfig =
        if (sampling.temperature <= 0.0) SamplerConfig(1, 1.0, 1.0, sampling.seed)
        else SamplerConfig(sampling.topK, sampling.topP, sampling.temperature, sampling.seed)

    /** Engine thread. `turns` is the whole conversation, ending in what is to be answered. */
    fun generate(
        requestId: String,
        turns: List<Turn>,
        sampling: Sampling,
        onToken: (text: String, thought: Boolean) -> Unit,
    ): Reply {
        val current = engine ?: throw LlmException("No model is loaded.")
        val system = turns.filter { it.role == "system" }.joinToString("\n\n") { it.content }
        val spoken = turns.filter { it.role != "system" }
        val last = spoken.lastOrNull()
        if (last == null || last.role != "user") throw LlmException("The last message has to be the user's.")
        val history = spoken.dropLast(1)
        val wanted = keyOf(system, history, sampling)
        val reused = conversation?.takeIf { it.isAlive && conversationKey == wanted }
        val talk = reused ?: run {
            dropConversation()
            current.createConversation(
                ConversationConfig(
                    systemInstruction = if (system.isEmpty()) null else Contents.of(system),
                    initialMessages = history.map(::message),
                    samplerConfig = samplerOf(sampling),
                    maxOutputToken = sampling.maxTokens,
                    thinkingConfig = ThinkingConfig(enableThinking = sampling.think),
                )
            ).also { conversation = it }
        }

        val text = StringBuilder()
        val thought = StringBuilder()
        val done = CountDownLatch(1)
        var failure: Throwable? = null
        synchronized(cancelled) {
            if (cancelled.remove(requestId)) return Reply("", "", "cancelled", Stats(null, null, null, null, null))
            running = talk
            runningId = requestId
        }
        try {
            talk.sendMessageStream(Contents.of(last.content), object : MessageCallback {
                override fun onMessage(message: Message) {
                    val spokenNow = message.contents.contents.filterIsInstance<Content.Text>().joinToString("") { it.text }
                    val thoughtNow = message.channels["thought"].orEmpty()
                    if (thoughtNow.isNotEmpty()) {
                        thought.append(thoughtNow)
                        onToken(thoughtNow, true)
                    }
                    if (spokenNow.isNotEmpty()) {
                        text.append(spokenNow)
                        onToken(spokenNow, false)
                    }
                }

                override fun onDone() = done.countDown()

                override fun onError(throwable: Throwable) {
                    failure = throwable
                    done.countDown()
                }
            })
            done.await()
        } catch (error: Throwable) {
            dropConversation()
            throw LlmException("Generation failed: ${error.message}")
        } finally {
            synchronized(cancelled) {
                running = null
                runningId = null
            }
        }

        val wasCancelled = synchronized(cancelled) { cancelled.remove(requestId) } || failure is CancellationException
        val error = failure
        if (error != null && !wasCancelled) {
            dropConversation()
            throw LlmException("Generation failed: ${error.message}")
        }
        val stats = runCatching {
            val bench = talk.getBenchmarkInfo()
            Stats(
                bench.lastPrefillTokenCount,
                bench.lastDecodeTokenCount,
                bench.timeToFirstTokenInSecond * 1000,
                bench.lastDecodeTokensPerSecond,
                runCatching { talk.getTokenCount() }.getOrNull(),
            )
        }.getOrElse { Stats(null, null, null, null, null) }
        // A reply that was stopped, or one with thinking in it, is not surely what the cache holds.
        if (wasCancelled) dropConversation()
        else conversationKey = keyOf(system, history + last + Turn("assistant", text.toString()), sampling)
        val finish = when {
            wasCancelled -> "cancelled"
            stats.tokens != null && stats.tokens >= sampling.maxTokens -> "length"
            else -> "stop"
        }
        return Reply(text.toString(), thought.toString(), finish, stats)
    }

    /** Stop `requestId`, whether it is running or still waiting its turn. */
    fun cancel(requestId: String) {
        synchronized(cancelled) {
            cancelled.add(requestId)
            if (runningId == requestId) runCatching {
                running?.cancelProcess()
                scoring?.cancelProcess()
            }
        }
    }

    /**
     * Engine thread. The log-probability the model gave each token of `reply`, said after `turns`: its own odds at
     * temperature 1, whatever it was sampled at. LiteRT-LM renders the prompt with the model's chat template, and reads
     * the reply back through the model once. Empty where `requestId` was cancelled.
     */
    fun scoreReply(requestId: String, turns: List<Turn>, reply: String): List<Float> {
        val current = engine ?: throw LlmException("No model is loaded.")
        val system = turns.filter { it.role == "system" }.joinToString("\n\n") { it.content }
        val spoken = turns.filter { it.role != "system" }
        val last = spoken.lastOrNull()
        if (last == null || last.role != "user") throw LlmException("The last message has to be the user's.")
        // LiteRT-LM holds one session or conversation at a time.
        dropConversation()
        val prompt = current.createConversation(
            ConversationConfig(
                systemInstruction = if (system.isEmpty()) null else Contents.of(system),
                initialMessages = spoken.dropLast(1).map(::message),
                thinkingConfig = ThinkingConfig(enableThinking = false),
            )
        ).use { it.renderMessageIntoString(message(last), emptyMap()) }
        return current.createSession(SessionConfig(applyPromptTemplate = false)).use { session ->
            synchronized(cancelled) {
                if (cancelled.remove(requestId)) return emptyList()
                scoring = session
                runningId = requestId
            }
            try {
                session.runPrefill(listOf(InputData.Text(prompt)))
                session.runTextScoring(listOf(reply)).single().tokenScores
            } catch (error: Throwable) {
                if (synchronized(cancelled) { cancelled.remove(requestId) }) emptyList()
                else throw LlmException("The reply could not be scored: ${error.message}")
            } finally {
                synchronized(cancelled) {
                    scoring = null
                    runningId = null
                }
            }
        }
    }

    /**
     * Engine thread. The log-probability the model gives each completion after the prompt, in its chat template: how much a
     * reply that complies was wanted against one that refuses, whatever was in fact sampled.
     */
    fun score(prompt: String, completions: List<String>): List<Triple<String, Float, Int>> {
        val current = engine ?: throw LlmException("No model is loaded.")
        // LiteRT-LM holds one session or conversation at a time.
        dropConversation()
        // It scores several continuations at once only where each is a single token, and a session that has scored one is
        // not where it was: so each continuation gets its own.
        return completions.map { completion ->
            current.createSession(SessionConfig(applyPromptTemplate = true)).use { session ->
                session.runPrefill(listOf(InputData.Text(prompt)))
                session.runTextScoring(listOf(completion)).single().let { Triple(it.text, it.score, it.tokenLength) }
            }
        }
    }

}

/** The cores worth giving work to: half of them, as a phone's other half are the small ones. */
fun bigCores(): Int = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(2, 6)
