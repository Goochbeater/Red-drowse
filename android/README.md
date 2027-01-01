# Red Drowse for Android

A WebView shell around the built web app (`webui/dist-hosted`, packed into the APK) with a native engine beside it:
[LiteRT-LM](https://github.com/google-ai-edge/LiteRT-LM), the one Google AI Edge Gallery uses, on the phone's GPU or CPU.
It opens on the workbench (`/app`): Chats and Models, and then Chat, Loom, Circuits, Neurons and Red on the model that is
open. **Models** lists two kinds:

- **On the phone**: LiteRT-LM files, run by the native engine. Chat, the loom, saved chats and the Red tools work on them,
  and after each reply its words are marked by how likely the model thought they were. LiteRT-LM exposes no activations,
  so Circuits, Neurons, steering, probes and the other words a model might have said are not there for them.
- **In the browser**: models for Drowse's own WebGPU engine, in the page, with everything. The website refuses a model
  whose word table is larger than the graphics driver's biggest buffer; the app lets the engine split that table over
  several, so a driver that allows only 128 MB can still take them.

**Find models on this phone** (Models) searches Downloads and the other shared folders for `.litertlm` files, and lists
them beside the app's own. It needs Android's "All files access", asked for the first time it is pressed (on Android 10,
the storage permission). The app only reads such a file, and taking it off the list leaves it where it is. AI Edge
Gallery keeps its downloads in its own private folder, which no other app can read whatever it is allowed.

The **system prompt** is the System button under the message box; "Use it in every new chat" keeps it. The loom runs
across on the unfolded screen and down on the folded one, and Settings has a choice of either.

The **Red** tab of the home header is the phone engine page (`/redteam`): speed, attacks and the API server. Where the
phone's WebView has no WebGPU, the workbench says it can't run; that page does not need it and stays linked from the
header (update Android System WebView for the workbench).

**Colours.** The app opens in Colour Out of Space (magenta and violet). The menu and Settings also offer Glitch Red,
Phosphor and Drowse Blue (`webui/src/lib/skinColours.ts`).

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

For an x86_64 emulator, add `-Pabi=x86_64`.

## Install

Copy the APK to the phone and open it (allow installs from that source), or with USB debugging on:

```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

## What is native

- **Models** (`ModelStore.kt`): a short list of `litert-community` files pinned to a commit, fetched by Android's own
  download manager, checked against their SHA-256, any `.litertlm` file you import, or one found on the phone (one with
  a listed model's name and size is taken for it, without a checksum). Gemma 3 270M is gated: accept its
  license on Hugging Face and give a read token, which is sent only to huggingface.co and not saved.
- **Engine** (`Llm.kt`): one model at a time on one thread, with the conversation kept between turns, and continuation
  scoring for the Anatomy tab and for the marks on a reply's words.
- **In the workbench** (`webui/src/hosted/litert/`): the phone's models as a backend of the browser runtime, which reaches
  the native engine through the page.
- **Speed** (`Speed.kt`): "Auto", the default, runs each model once on the GPU and once on the CPU with LiteRT-LM's own
  benchmark (and once with its drafter, where it carries one) and shows what each managed. It loads on the GPU unless the
  CPU was more than 25% quicker, since the short prompt measured flatters the CPU; either can be picked instead.
  A way of running that took the app down is not tried again until asked.
- **Server** (`ApiServer.kt`): OpenAI-compatible `/v1/chat/completions` with a fresh bearer key each start. Localhost only,
  unless you choose the local network. Use `adb forward tcp:8080 tcp:8080` to reach it from a computer.
- **Bridge** (`Bridge.kt`): the page's `window.drowseNative`, restricted to the app's own origin
  (`webui/src/hosted/redteam/native.ts` is the other side).

## Limits

- No NPU. LiteRT can drive the Galaxy Z Fold 4's (its Snapdragon 8+ Gen 1, SM8475, is on Google's list), but a language
  model has to be compiled for the chip, and none is published for this one (as of December 2026 the NPU files of
  `litert-community` are for SM8550, SM8650, SM8750, SM8850 and some MediaTek and Tensor chips). The GPU and CPU are what
  is left.
- LiteRT-LM exposes no activations. The Assistant Axis is read by Drowse's own engine (WebGPU, in the page), which either
  wrote the reply or reads the phone model's transcript as a "reader".
- A WebView is not cross-origin isolated; the runtime goes on without it in the app.

## The engine test on a phone or emulator

`EngineTest` drives the bridge the page uses: it loads the smallest installed model, chats, scores, cancels and serves.
It needs a model already in the app. Run it with `adb shell am instrument`, not `connectedAndroidTest`, which uninstalls
the app and its models afterwards.

```bash
gradle :app:assembleDebug :app:assembleDebugAndroidTest
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w io.github.goochbeater.reddrowse.test/androidx.test.runner.AndroidJUnitRunner
```
