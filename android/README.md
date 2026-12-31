# Red Drowse for Android

A WebView shell around the built web app (`webui/dist-hosted`, packed into the APK) with a native engine beside it:
[LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM), the one Google AI Edge Gallery uses, on the phone's GPU or CPU.
The page opens on `/redteam`.

## Build

Needs JDK 21, the Android SDK (platform 37) and Node 24.

```bash
npm ci
npm run build:hosted -w webui
cd android
./gradlew :app:assembleRelease
```

The APK is `android/app/build/outputs/apk/release/app-release.apk`, for arm64 phones with Android 10 or later. It is signed
with the build machine's **debug key**: fine for putting on your own phone, but a build from another machine will not install
over it until the first is removed (which deletes its downloaded models), and it can't be published to a store. Sign it with
a key of your own for either.

## Install

Copy the APK to the phone and open it (allow installs from that source), or with USB debugging on:

```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

## What is native

- **Models** (`ModelStore.kt`): a short list of `litert-community` files pinned to a commit, fetched by Android's own
  download manager, checked against their SHA-256, or any `.litertlm` file you import. Gemma 3 270M is gated: accept its
  license on Hugging Face and give a read token, which is sent only to huggingface.co and not saved.
- **Engine** (`Llm.kt`): one model at a time on one thread, with the conversation kept between turns, and continuation
  scoring for the Anatomy tab.
- **Server** (`ApiServer.kt`): OpenAI-compatible `/v1/chat/completions` with a fresh bearer key each start. Localhost only,
  unless you choose the local network. Use `adb forward tcp:8080 tcp:8080` to reach it from a computer.
- **Bridge** (`Bridge.kt`): the page's `window.drowseNative`, restricted to the app's own origin
  (`webui/src/hosted/redteam/native.ts` is the other side).

## Limits

- The NPU builds of LiteRT models are for newer chips than the Galaxy Z Fold 4's Snapdragon 8+ Gen 1, so the GPU is the
  fastest this phone offers.
- LiteRT-LM exposes no activations. The Assistant Axis is read by Drowse's own engine (WebGPU, in the page), which either
  wrote the reply or reads the phone model's transcript as a "reader".
- A WebView is not cross-origin isolated; the runtime goes on without it in the app.
