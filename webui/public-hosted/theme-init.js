// The hosted pages' pre-paint script, inlined into every document (its digest is in the CSP).
// It is Logprob's theme-preflight.js with the same attributes and semantics: the page opens in the look
// the tag names (dark) unless a light or dark one is stored; createTheme (lib/theme.ts) owns the theme
// after. It also points the browser's theme colour at a light paper (each page names its own dark one),
// and keeps an aborted cross-document view transition out of the console.
(function () {
  function quiet(transition) {
    if (transition) transition.ready.catch(function () {});
  }
  quiet(document.activeViewTransition);
  window.addEventListener("pageswap", function (event) { quiet(event.viewTransition); });
  window.addEventListener("pagereveal", function (event) { quiet(event.viewTransition); });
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
