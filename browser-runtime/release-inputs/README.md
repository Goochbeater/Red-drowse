# Hosted release inputs

`core-manifolds/welcoming.detached` is the model-independent seed manifold for
every required hosted core pack; the directories beside it are the seventeen
bundled concepts. Pass each as a `--manifold-source` when building a core pack: the
builder captures the same responses through each model and writes a separately
fingerprinted, steering-ready `.drowse`.

The checked-in source intentionally contains no fitted tensors. `provenance.json`
binds its corpus to the canonical baseline prompts and records authorship and
license; the release-tool validator rejects unexpected files, changed prompt
bindings, malformed corpora, and any pre-fitted payload.
