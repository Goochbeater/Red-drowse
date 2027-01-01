package io.github.goochbeater.reddrowse

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

private const val ORIGIN = "https://appassets.androidplatform.net"
private const val HOME = "$ORIGIN/app"

/**
 * One window onto the web app in the APK, with the phone behind it (see [Bridge]). Opening or closing a foldable resizes
 * the window and nothing else. Should the page's process die, as it does when the graphics driver gives up or memory runs
 * out, the page is opened again drawing plain lines, and the models stay loaded.
 */
class MainActivity : ComponentActivity(), Bridge.Host {
    private lateinit var frame: FrameLayout
    private lateinit var bridge: Bridge
    private var web: WebView? = null
    private var chosen: ((Uri?) -> Unit)? = null
    private var saved: Pair<ByteArray, (Boolean) -> Unit>? = null
    private var pageChoice: ValueCallback<Array<Uri>>? = null
    private var accessAsked: (() -> Unit)? = null

    private val accessSettings = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { accessAnswered() }
    private val accessPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { accessAnswered() }

    private val pickModel = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        chosen?.invoke(uri)
        chosen = null
    }
    private val pickForPage = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        pageChoice?.onReceiveValue(uris.toTypedArray())
        pageChoice = null
    }
    private val createDocument = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        val (bytes, done) = saved ?: return@registerForActivityResult
        saved = null
        done(uri != null && runCatching { contentResolver.openOutputStream(uri)!!.use { it.write(bytes) } }.isSuccess)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        bridge = Bridge(applicationContext, this)
        frame = FrameLayout(this).apply { setBackgroundColor(0xff0b0d12.toInt()) }
        // The page is kept clear of the bars, the cutouts and the keyboard, at whatever size the window has.
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val clear = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(clear.left, clear.top, clear.right, clear.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(frame)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val page = web
                if (page != null && page.canGoBack()) page.goBack() else finish()
            }
        })
        if (!open(HOME, safe = false)) {
            Toast.makeText(this, "Update Android System WebView to use Red Drowse.", Toast.LENGTH_LONG).show()
            finish()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun open(url: String, safe: Boolean): Boolean {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) || !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return false
        val loader = WebViewAssetLoader.Builder().addPathHandler("/", WebAssets(assets)).build()
        val page = WebView(this)
        page.setBackgroundColor(0xff0b0d12.toInt())
        page.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            offscreenPreRaster = true
            mediaPlaybackRequiresUserGesture = true
        }
        // The page is what the person is looking at: the system should not reclaim it before what is behind.
        page.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        WebViewCompat.addWebMessageListener(page, "drowseNative", setOf(ORIGIN)) { _, message, _, isMainFrame, reply ->
            if (isMainFrame) bridge.receive(message.data ?: return@addWebMessageListener, reply)
        }
        WebViewCompat.addDocumentStartJavaScript(page, SAVE_DOWNLOADS, setOf(ORIGIN))
        // (Written where lib/river/guard looks: two losses just now are what make it draw plain lines.)
        if (safe) WebViewCompat.addDocumentStartJavaScript(page, "try{if(!sessionStorage.getItem('rd.safe')){sessionStorage.setItem('rd.safe','1');localStorage.setItem('drowse.graphics.losses',JSON.stringify([Date.now()-5000,Date.now()]))}}catch{}", setOf(ORIGIN))
        page.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.host == Uri.parse(ORIGIN).host) return false
                if (request.url.scheme == "https" || request.url.scheme == "mailto") {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                }
                return true
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                if (view !== web) return true
                val where = view.url ?: HOME
                frame.removeView(view)
                view.destroy()
                web = null
                Toast.makeText(this@MainActivity, "The page stopped; opening it again with plain graphics.", Toast.LENGTH_LONG).show()
                open(where, safe = true)
                return true
            }
        }
        page.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                pageChoice?.onReceiveValue(null)
                pageChoice = callback
                return runCatching { pickForPage.launch(arrayOf("*/*")) }.isSuccess
            }
        }
        frame.addView(page, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        web = page
        page.loadUrl(url)
        return true
    }

    override fun pickModelFile(done: (Uri?) -> Unit) {
        chosen?.invoke(null)
        chosen = done
        pickModel.launch(arrayOf("*/*"))
    }

    override fun saveFile(name: String, mime: String, bytes: ByteArray, done: (Boolean) -> Unit) {
        saved?.second?.invoke(false)
        saved = bytes to done
        createDocument.launch(name)
    }

    private fun accessAnswered() {
        accessAsked?.invoke()
        accessAsked = null
    }

    override fun askFileAccess(done: () -> Unit) {
        accessAnswered()
        accessAsked = done
        runCatching {
            if (Build.VERSION.SDK_INT >= 30) {
                val own = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.fromParts("package", packageName, null))
                runCatching { accessSettings.launch(own) }
                    .recoverCatching { accessSettings.launch(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)) }
                    .getOrThrow()
            } else accessPermission.launch(Manifest.permission.READ_EXTERNAL_STORAGE)
        }.onFailure { accessAnswered() }
    }

    override fun keepScreenOn(on: Boolean) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    override fun onDestroy() {
        web?.destroy()
        web = null
        bridge.close()
        super.onDestroy()
    }
}

/** The page saves files as browsers do, by following a link to a blob; here that is given to Android's file picker. */
private const val SAVE_DOWNLOADS = """
(() => {
  const ours = (a) => a instanceof HTMLAnchorElement && a.hasAttribute('download') && /^(blob|data):/.test(a.href);
  const save = async (a) => {
    const name = a.download || 'drowse-export';
    const blob = await (await fetch(a.href)).blob();
    const reader = new FileReader();
    reader.onload = () => window.drowseNative.postMessage(JSON.stringify({ id: 0, method: 'export.save', params: { name, mime: blob.type || 'application/octet-stream', base64: String(reader.result).split(',')[1] || '' } }));
    reader.readAsDataURL(blob);
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (ours(this)) return void save(this); click.call(this); };
  addEventListener('click', (event) => { const a = event.target && event.target.closest && event.target.closest('a[download]'); if (a && ours(a)) { event.preventDefault(); void save(a); } }, true);
})();
"""
