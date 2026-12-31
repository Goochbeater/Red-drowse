// Inside the Android app (android/) the page is served from the APK and has a bridge to the phone behind it.
export const inNativeApp = (): boolean => typeof window !== "undefined" && "drowseNative" in window;
