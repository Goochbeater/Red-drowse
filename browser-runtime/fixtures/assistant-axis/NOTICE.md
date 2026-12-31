# Assistant Axis inputs

`roles.json`, `default.json` and `questions.json` are a subset of the role instructions, the default-Assistant
system prompts and the first 64 extraction questions of
[safety-research/assistant-axis](https://github.com/safety-research/assistant-axis) (MIT licence), the code and data of
*The Assistant Axis: Situating and Stabilizing the Default Persona of Language Models*
([arXiv 2601.10387](https://arxiv.org/abs/2601.10387)).

`browser-runtime/assistant_axis.py` turns them into the axis files the red-team page reads
(`webui/public-hosted/axis/`).
