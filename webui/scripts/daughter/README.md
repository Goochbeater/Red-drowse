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
| `data/sayings.json` | by hand | the 1,657 sentences Daughter says most and two rarer ones, as `translator.mind` has them, put right where that was wrong |
| `data/song.woff2`, `data/song-characters.txt` | `song.py` | Noto Serif TC (OFL) |
| `mind/kernel.ts` | `wat2wasm kernel.wat` | `kernel.wat` |

`public-hosted/social/daughter.png` and `public-hosted/icons/daughter-*.png` are painted from the page itself by `card.mjs`.

## The translators

The page puts Daughter's verses into English, and what a visitor writes in English into Daughter's characters. While the larger
files are on their way it has `interpreter.mind` (2 MB) for both. Then `translator.mind` (17 MB) and `listener.mind` (21 MB) take over.
Two of the three were taught by open models, Qwen3-8B and Hy-MT3 7B (Apache 2.0), on Daughter's own verses, on English sentences from
[Tatoeba](https://tatoeba.org) (CC BY 2.0 FR), and on lines that Qwen3-8B wrote as a visitor might. The corrections by hand are in `sayings.json` and `stand-ins.json`, and nothing was trained on them.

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

`cut.mind` is what `translator.py` alone makes of Mozilla's model, which the page had before the student. On 876 sentences kept back from
the training, the student writes what Hy-MT3 does in 27% of Daughter's and 35% of the visitors'; Mozilla's own does in 9% and 18%.

A visitor may also ask for a larger translator, Hy-MT2-1.8B, which is Tencent's and is fetched from Hugging Face (`mind/closer.ts`).

## What the tests hold it to

`../daughter.test.mjs` (`npm run test:daughter`) holds the engine to two records, in WebAssembly and in plain JavaScript:
`reference.json`, which is what Daughter's own published code gives for a few lines (`reference.py`), and `samples.json`, poems taken from
[OpenAI's page for it](https://cdn.openai.com/ctf-cdn/daughter-poetry-sampler/ee89db84-2c67-4b71-8e74-06f09fb077b5/index.html) with their
seeds. Neither is an output of drowse's engine or of melatonin, which the rule on parity in `AGENTS.md` is about.
