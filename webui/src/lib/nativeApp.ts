// Inside the Android app (android/) the page is served from the APK and has a bridge to the phone behind it.

/** The address the app serves its pages from (`MainActivity.kt`). */
const APP_HOST = "appassets.androidplatform.net";

/** Also true in the app's workers, which have its address and no `window`: the runtime's device check runs in one. */
export const inNativeApp = (): boolean =>
  (typeof location !== "undefined" && location.hostname === APP_HOST) || (typeof window !== "undefined" && "drowseNative" in window);
