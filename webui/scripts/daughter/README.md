# Daughter

What `src/hosted/daughter` (the page at `/daughter`) is made from, and how to make it again. Run everything from `webui/`; each
script says at its head what it needs.

Daughter is a character-level model of 638,976 numbers, 491,520 of them trained, that OpenAI's EIM-1 agents made on Chinese poetry of
their own ([the report](https://openai.com/index/surprising-agent-behavior-in-eim1/), [the weights](https://huggingface.co/Sauers/daughter-eim1)).
Melatonin has no kernels for its architecture (heads with a learned decay, neurons without gates, and a head that copies), and at
well under a tenth of a millisecond a character it gains nothing from a GPU. So the page has an engine of its own, on the CPU, in a
worker (`mind/`). It is the site's one page that runs a model without WebGPU: see `ARCHITECTURE.md`.

| In `src/hosted/daughter/` | Made by | From |
| --- | --- | --- |
| `data/daughter.mind`, `data/attention.mind` | `weights.py` | the weights; the lens and the fitted attention neurons of [stdlogits/rs-lenses-daughter](https://huggingface.co/stdlogits/rs-lenses-daughter) (MIT) |
| `data/neurons.json` | `strengths.mjs`, then `neurons.mjs` | Neuron Lens's catalog of Daughter, whose labels are [stdlogits/neuron-lens-daughter](https://huggingface.co/datasets/stdlogits/neuron-lens-daughter)'s (CC BY 4.0) |
| `data/glossary.json` | copied | Neuron Lens's page of Daughter |
| `data/interpreter.mind` | `interpreter.py` | Qwen3-8B's translations (below) |
| `data/translator.mind` | `student.py` | Mozilla's Chinese to English (MPL 2.0), taught further by Hy-MT3 7B's translations (below) |
| `data/listener.mind` | `translator.py`, with `stand-ins.json` | Mozilla's English to Chinese (MPL 2.0) |
| `data/sayings.json` | by hand | the 1,657 sentences Daughter says most often and two rarer ones, as `translator.mind` translates them, corrected where it was wrong |
| `data/heard.json` | by hand | what people often write to it, in Daughter's characters, and what that says where it can't say the same |
| `data/strokes.json` | `strokes.py` | [Make Me a Hanzi](https://github.com/skishore/makemeahanzi)'s strokes, from npm's `hanzi-writer-data` 2.0.1 (Arphic Public License) |
| `data/song.woff2`, `data/song-characters.txt` | `song.py` | Noto Serif TC (OFL) |
| `mind/kernel.ts` | `wat2wasm kernel.wat` | `kernel.wat` |

`public-hosted/icons/daughter-*.png` are drawn by `icons.mjs`. What a link to the page shows, `public-hosted/social/daughter.jpg`, is the end of the film of
the page (54.2 s), drawn again at 1200 x 630.

## The translators

The page puts Daughter's verses into English, and what a visitor writes in English into Daughter's characters. It uses
`interpreter.mind` (2 MB) for both until `translator.mind` (17 MB) and `listener.mind` (21 MB) have been downloaded. Two of the three were
trained on the translations of open models, Qwen3-8B and Hy-MT3 7B (Apache 2.0), of Daughter's own verses, of English sentences from
[Tatoeba](https://tatoeba.org) (CC BY 2.0 FR), and of lines that Qwen3-8B wrote as a visitor might. What was translated or corrected by
hand is in `heard.json`, `sayings.json` and `stand-ins.json`, and nothing was trained on it.

With `$work` a folder outside the repository, and Mozilla's files unpacked where `translator.py` says:

```sh
D=scripts/daughter
python $D/teacher.py lines $work eng_sentences.tsv.bz2       # what people say, in Daughter's characters
node $D/verses.mjs $work 100000                              # what Daughter answers
python $D/teacher.py phrases $work                           # its phrases in English, by Qwen3-8B
python $D/interpreter.py train $work
python $D/interpreter.py pack $work src/hosted/daughter/data/interpreter.mind

python $D/teacher.py verses $work                            # whole verses in English, by Hy-MT3 7B
python $D/student.py pairs $work
python $D/student.py train $work $mozilla/zh_hant-en cut.mind 8000
python $D/student.py pack $work $mozilla/zh_hant-en src/hosted/daughter/data/translator.mind
```

`cut.mind` is Mozilla's model as `translator.py` cuts it, before any training here. On 876 sentences kept out of the training, the
student's translation is the same as Hy-MT3's for 27% of Daughter's and 35% of the visitors'; for Mozilla's own model it is 9% and 18%.

In the settings a visitor can also download a larger translator, Tencent's Hy-MT2-1.8B, from Hugging Face (`mind/closer.ts`).

## Which verse the page shows

OpenAI's page writes one verse for a line and a seed. This one drafts up to 400 in about 200 ms and shows the one with the best score
(`choose` in `mind/writer.ts`). The score is mostly how much likelier the verse is after the visitor's line than without it. It counts for a
verse that it takes up a word of the line and, when a neuron is steered, that the neuron fires as asked while it is written; it counts
against it that it repeats itself or an earlier verse, or runs long. With a seed set and no neuron steered, the page shows that seed's
verse.

## Tests

`../daughter.test.mjs` (`npm run test:daughter`) compares the engine, in WebAssembly and in plain JavaScript, with two records:
`reference.json`, which is what Daughter's own published code gives for a few lines (`reference.py`), and `samples.json`, poems taken from
[OpenAI's page for it](https://cdn.openai.com/ctf-cdn/daughter-poetry-sampler/ee89db84-2c67-4b71-8e74-06f09fb077b5/index.html) with their
seeds. Neither is an output of Drowse's engine or of Melatonin, the kind of record that `AGENTS.md` rules out under Parity.

A verse is drawn on a canvas and becomes the page's own text once it is dry, so both have to set it alike. `setting.mjs` draws the same
words both ways in Chromium, WebKit and Firefox and compares the ink in strips half a letter wide. It is run by hand.
