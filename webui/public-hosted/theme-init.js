// The hosted pages' pre-paint script, inlined into every document (its digest is in the CSP).
// It is Logprob's theme-preflight.js with the same attributes and semantics: the page opens in the look
// the tag names (dark) unless a light or dark one is stored; createTheme (lib/theme.ts) owns the theme
// after. It also points the browser's theme colour at a light paper (each page names its own dark one),
// keeps an aborted cross-document view transition out of the console, and asks again for a page whose
// script is gone.
(function () {
  function quiet(transition) {
    if (transition) transition.ready.catch(function () {});
  }
  quiet(document.activeViewTransition);
  window.addEventListener("pageswap", function (event) { quiet(event.viewTransition); });
  window.addEventListener("pagereveal", function (event) { quiet(event.viewTransition); });
  // For a little while a release can reach a visitor in parts: the page as it was before, and its script gone. The page is
  // asked for again, each time a little later, and says so where the first time doesn't help.
  window.addEventListener("error", function (event) {
    var lost = event.target, url = new URL(location.href);
    if (!lost || lost.tagName !== "SCRIPT" || lost.type !== "module" || lost.src.indexOf(url.origin + "/assets/") !== 0) return;
    var turn = Number((/^entry:(\d)$/.exec(url.searchParams.get("app-recovery") || "") || [0, 0])[1]);
    var again = turn < 6 && navigator.onLine !== false, app = document.getElementById("app");
    if (app && !app.firstElementChild && (turn || !again)) {
      app.textContent = again ? "Drowse has just been updated. One moment." : "Drowse could not load. Check your connection, then reload this page.";
      app.style.cssText = "padding:40vh 24px 0;text-align:center";
    }
    if (!again) return;
    url.searchParams.set("app-recovery", "entry:" + (turn + 1));
    setTimeout(function () { location.replace(url.href); }, 1500 * (turn + 1));
  }, true);
  // The Android app is Red Drowse: its longer name is set smaller (lib/style/drowse.css).
  if (typeof location !== "undefined" && location.hostname === "appassets.androidplatform.net") document.documentElement.dataset.app = "red";
  // The colour scheme (lib/skin.svelte.ts): the kept one, else in the Android app, Red Drowse's own.
  try {
    var skin = localStorage.getItem("drowse.skin") || (typeof location !== "undefined" && location.hostname === "appassets.androidplatform.net" ? "cos" : "");
    if (skin && skin !== "drowse") document.documentElement.dataset.skin = skin;
  } catch (error) {}
  var script = document.currentScript;
  var mode = script && script.getAttribute("data-logprob-theme-home");
  try {
    var stored = localStorage.getItem(script.getAttribute("data-logprob-theme-key"));
    if (stored === "light" || stored === "dark") mode = stored;
  } catch (error) {}
  if (mode !== "light" && mode !== "dark") return;
  document.documentElement.dataset.theme = mode;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta && mode === "light") meta.content = "#ffffff";
})();
