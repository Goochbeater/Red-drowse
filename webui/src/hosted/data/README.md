# Recorded landing preset

`neighbor-example.json` contains seven actual Gemma 3 4B Instruct generations from a locally verified WebGPU model/core-pack closure. It is a curated example, not a multi-prompt or multi-seed evaluation. The model and steering payload hashes, runtime bundle hash, prompt, sampling settings, complete replies, and token-level alternatives are retained in the file.

The probabilities are the runtime's sampling probabilities after temperature, with top-p 1 and no top-k cutoff. They are not raw logits, trait scores, or probabilities of whole sentences. Alternative lists can omit special tokens; the UI groups all unlisted probability mass together and includes the generated token when it is outside the leading alternatives.

The recorder ran on the MLC runtime and was retired with it; a new recording needs a recorder on melatonin. Do not hand-edit generated wording, token identities, or log probabilities. The identity describes the actual local recording closure (the MLC runtime it ran on), not an attestation that it is the currently published hosted model.

```sh
cd webui
node scripts/recorded-demo.test.mjs
```

# Recorded 404 messages

`not-found-messages.json` contains 37 unique replies from 50 independent, unsteered Gemma 3 4B Instruct generations. The complete recording, including duplicate replies, seeds, sampling settings, token probabilities, alternatives, natural completion receipts, and verified artifact hashes, is served at `/recordings/404-gemma3-4b.json`. Its SHA-256 is pinned in the compact dataset.

The prompt requests one sentence beginning with `Error 404:` and explicitly excludes introductions and lists. Temperature is 1, top-p is 0.9, and the browser runtime's default top-k is 1024 (`top_k: 0` selects that default). Eight alternatives were requested per token; the post-filter distribution can contain fewer. The model uses the verified local `q4f32_1` closure, with no steering or live instruments. Each run uses a distinct recorded seed and the same independent prompt.

Deduplication uses the exact reply after trimming outside whitespace. Each unique message retains the token data from its first occurrence and the indices of every matching run. Wording and token probabilities are never edited or combined across runs. The page samples uniformly over unique messages and avoids an immediate repeat when session storage is available. The recording is static: the 404 page does not load model weights or run inference.

Highlights use the same monotonic surprise ramp as the chat UI. The detail card reports surprisal as `-log2(p)` in bits, from the recorded **post-temperature, post-top-k/top-p sampling probability**. It is not a raw model probability or a whole-sentence probability.

The recording was made on the MLC runtime; its recorder and preparation step (which required 50 distinct seeds, natural EOS completion, exact text/token reconstruction, and valid probabilities) were retired with it. The UI recording download preserves all 50 original outputs.

```sh
cd webui
node scripts/not-found-recording.test.mjs
```

# Recorded reply on the models page

`sea.json` is one reply of Qwen3 1.7B to "Describe the sea at night in one sentence.", recorded on 2026-12-25 in Drowse itself (Chrome, WebGPU, melatonin; temperature 1, top-p 0.95, seed 1, no steering). It is what someone reads while a model downloads. Nothing in it is written or changed by hand.

- `reply` and `odds`: its tokens, and at each the model's own probabilities at temperature 1, before top-p (the eight likeliest, and the token that was drawn).
- `layers`: for each layer the four likeliest words of the R lens at every position, the R lens's share of the depth rule (`trust`), the reply's own token there, and in the first layers, where that share is under one half, the five words the S lens puts first.
- `push`: the five neurons with the largest contribution to each token (direct logit attribution, in logits), with the label of an MLP neuron where one is known well enough. An attention neuron (`ov`) of this model is synthetic: one of the directions fitted to what its heads carry.
- `before`: the tokens the model had before its reply, and `drew`: for each token of the reply the five earlier words that did the most for it or against it, with the head that says the most of each: its layer, its number, the row it looked at, the weight, what that did in logits, how much of the match came from where the two stand, and the query, key and output neuron it is told by. (Beside a query or key neuron stands the weight there would have been without it, -1 where that was not computed; beside an output neuron its share of what was carried.)
- `neurons`: the synthetic attention neurons with a name: the words each is told by, how much of its firing on ordinary text they hold, and how alike they are.
- `ways`: 34 forks, each the reply up to one token, another token put in its place, and what the model wrote after it.

Probabilities are rounded to 1e-4. The R lens at the last layer equals the recorded odds to within 1.2e-5. Labels are Neuron Lens's, by Claude Haiku 5.5. The attention was recorded again on 2026-12-26 with the same settings, which gave the same reply. `sample/sea.ts` reads the file.
