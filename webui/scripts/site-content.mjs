const repository = "https://github.com/stdlogits/drowse.ai";
/** A file in this repository. */
const source = (path) => `${repository}/blob/main/${path}`;

export const homeSummary = {
  heading: "A local workbench for mechanistic interpretability",
  intro: "Drowse is an open-source workbench for mechanistic interpretability, activation steering, and local inference with language models. Run a compatible model in your browser, read every token through probes, sparse features and two lenses, steer it with concepts, words, features or single neurons and heads, and compare how the reply changes.",
  links: [
    { label: "Activation steering", href: "/learn/activation-steering", description: "Steer with concepts, manifolds, lens words, SAE features, neurons and heads, and probe gates." },
    { label: "Inspect language models", href: "/learn/interpretability", description: "Read each token's alternatives, probes, SAE features, the R and S lenses, and the neurons and heads behind it." },
    { label: "Run a model in your browser", href: "/learn/browser-models", description: "Check WebGPU requirements, model choices, downloads, and local storage." },
    { label: "Compare experiments", href: "/learn/experiments", description: "Use branching conversations, token forks, and restricted-choice scoring." },
    { label: "Developers and browser agents", href: "/developers", description: "Discover the WebMCP tools a visiting browser agent can use." },
    { label: "Privacy and local data", href: "/privacy", description: "Understand what stays on your device and which actions make network requests." },
  ],
};

/** Guides published as HTML pages as well as Markdown, in reading order. */
export const htmlGuides = [
  {
    path: "/learn",
    title: "Learn LLM interpretability and activation steering | Drowse",
    description: "Learn to inspect language models, steer activations, run local WebGPU inference, and compare experiments in the Drowse workbench.",
    heading: "Explore language models with Drowse",
    intro: "Drowse brings language-model generation, activation steering, and mechanistic interpretability into one workbench. These guides connect the visible controls to the experiments you can run and the limits of their measurements.",
    sections: [
      {
        heading: "Start with a model and a question",
        paragraphs: ["Open the browser app, run its device check, and choose a compatible model. A chat model follows a conversation template; a base model continues raw text. Generate a baseline before changing the prompt, sampling settings, or internal activations."],
        links: [{ label: "Browser models and requirements", href: "/learn/browser-models" }, { label: "Open Drowse", href: "/app" }],
      },
      {
        heading: "Choose an experiment",
        bullets: ["Inspect a token's alternatives, its probe and feature readings, and what each layer reads and says through the S and R lenses.", "On Gemma 3 and Qwen3 models, find the neurons and heads that pushed a token, read what one writes, and push a neuron or silence a neuron or head.", "Steer with a concept, a manifold position, a lens word, an SAE feature, or a single neuron, during the whole reply or only part of it.", "Branch from a turn or token and compare continuations under controlled settings.", "Score named completion choices to inspect a distribution rather than only the sampled answer."],
        links: [{ label: "Token and representation inspection", href: "/learn/interpretability" }, { label: "Activation steering guide", href: "/learn/activation-steering" }, { label: "Branching and comparison guide", href: "/learn/experiments" }],
      },
      {
        heading: "Find your way around",
        paragraphs: ["The header holds six rooms. The Workbench is where you talk to the model, with the Inspector beside the conversation. Three more read the same conversation token by token: Units (neurons and heads), Lens (each layer through both lenses) and Probes (concepts, manifolds and SAE features), and a token chosen in one is the token in the others. Artifacts is where you fit, fetch and build what they read with: packs, probes, templates and roles. Model holds the model's layers, units, device and what is prepared for it."],
        links: [{ label: "The dashboard", href: source("README.md#the-dashboard") }],
      },
      {
        heading: "Extend the workbench",
        paragraphs: ["Visiting browser agents can use Drowse's experimental WebMCP tools when their browser supports them."],
        links: [{ label: "Developer and agent guide", href: "/developers" }, { label: "Project documentation", href: source("README.md") }],
      },
    ],
  },
  {
    path: "/learn/activation-steering",
    title: "LLM activation steering, vectors and manifolds | Drowse",
    description: "Explore activation steering without changing model weights: concepts, manifolds, lens words, SAE features, neurons and heads, ablation, and probe gates.",
    heading: "Activation steering for language models",
    intro: "Activation steering changes a language model's internal activity during inference. Drowse applies adjustable interventions to compatible model layers so you can test how a concept, word, feature or unit affects a continuation without modifying the model's weights.",
    sections: [
      {
        heading: "Concepts and fitted manifolds",
        paragraphs: ["A steering vector is a direction associated with a concept. Drowse represents these controls in one artifact family: the manifold. A two-pole concept such as formal.casual runs between its poles; a one-pole concept such as deceptive is measured from the model's own default answers, so a positive strength pushes toward it and a negative one past the default. Larger flat subspaces and curved manifolds describe several related concepts or positions.", "Use the bundled concepts or build a manifold from labeled examples. The browser supports generating concept examples, extracting concepts, fitting manifolds, merging artifacts, and creating manifolds from completion templates. Fits belong to a particular model and must be compatible with the active runtime."],
        links: [{ label: "Concepts, subspaces and manifolds", href: source("README.md#concepts-subspaces-and-manifolds") }, { label: "Browser manifold fitting source", href: source("webui/src/hosted/runtime/browserManifoldFitting.ts") }],
      },
      {
        heading: "Compose an intervention",
        paragraphs: ["In the workbench, steering is built from chips above the composer: add a concept, a manifold position, a lens word, an SAE feature or a unit, then set its signed strength, the layers it acts at, when it acts (the prompt, the response, or the first or all but the first few tokens) and, optionally, a gate on a live probe's reading. A concept can also be kept along, or removed from, another, and any direction or unit can be removed. Browser agents write the same interventions as expressions.", "For example, the expression below steers the model away from its deceptive direction and toward warmth. The values illustrate the syntax; useful strengths depend on the model, the fitted artifact, the prompt, and the behavior you want."],
        code: "-0.5 deceptive + 0.3 warm",
        links: [{ label: "Steering expression reference", href: source("README.md#steering-expressions") }],
      },
      {
        heading: "Steer words, features, neurons and heads",
        paragraphs: ["A lens word steers toward the model saying a token (its R-lens direction, jlens/) or toward having read it (its S-lens footprint, slens/). A compatible sparse autoencoder exposes learned feature directions to steer along. These controls share the workbench with concept steering, but their strengths and readout units differ. A feature description is an interpretation of that feature, not a guarantee about the resulting text.", "On Gemma 3, Qwen3, GPT-2 and Pythia models you can also steer a single unit: push a neuron along what it writes, or silence a neuron or an attention head by replacing its activity with its mean. Qwen 3.5 2B Base doesn't support unit steering."],
        links: [{ label: "Understand the instruments", href: "/learn/interpretability" }, { label: "Neurons and heads", href: source("README.md#neurons-and-heads") }],
      },
      {
        heading: "Compare behavior before drawing conclusions",
        paragraphs: ["Start with an unsteered baseline and compare branches with the same model, prompt, parent, and sampling settings. Strong interventions can cause repetition or incoherent output. Prompt instructions, sampling settings, and activation steering affect different parts of generation; a saved recipe is not a fine-tuned model. A probe named deceptive measures a fitted direction; it does not verify whether a statement is true."],
        links: [{ label: "Design a comparison", href: "/learn/experiments" }, { label: "Control semantics and observed limitations", href: source("webui/docs/webmcp.md#choosing-controls") }],
      },
    ],
  },
  {
    path: "/learn/interpretability",
    title: "LLM interpretability: tokens, lenses, SAE features and units | Drowse",
    description: "Inspect token probabilities, concept probes, sparse autoencoder features, R- and S-lens layer reads, and the neurons and heads behind a token in Drowse's local LLM workbench.",
    heading: "Inspect tokens and internal representations",
    intro: "Drowse reads every token it generates. Use the workbench to examine what the model predicted, where an activation sits relative to a fitted concept, what each layer reads and is about to say, and which neurons and heads pushed the token.",
    sections: [
      {
        heading: "Token probabilities and alternative continuations",
        paragraphs: ["Click a generated token to open it in the Inspector. It shows the chosen token and the captured alternatives with log probabilities, and you can fork from any of them to test a different continuation. The token strip at the top of each room steps through the prompt and the reply, and the token chosen there is the token every room reads.", "Captured alternatives are a limited recorded set. Their count is separate from sampling top-k, which changes how the next token is selected. A high token probability expresses the model's preference in context; it does not establish that a statement is true."],
        links: [{ label: "The dashboard", href: source("README.md#the-dashboard") }],
      },
      {
        heading: "Concept probes and representation geometry",
        paragraphs: ["Geometry probes locate activations relative to fitted concepts, subspaces, and manifolds, at every token. The Probes room shows each probe's value at the token and its trace over the conversation, then where the token sits in each manifold's fitted geometry. A probe can also gate steering, so an intervention acts only while its reading crosses a threshold.", "Coordinates, distances, fractions, and assignment probabilities have different meanings. A label describes the fitted reference examples. It should not be treated as a direct measurement of a person's beliefs, a model's private intentions, or factual correctness."],
        links: [{ label: "Control units and applicability", href: source("webui/src/lib/webmcp/controls.ts") }],
      },
      {
        heading: "The R and S lenses",
        paragraphs: ["A lens reads a vector inside the model as a ranking over tokens. The R lens reads what a layer is disposed to make the model say; the S lens reads which input tokens it looks like it has read. Each reads at two places in a layer: the block's output and the residual after attention. The S read is the faithful one early in the model and the R read late, so the Lens room shows each layer through both, weighted by depth.", "Lens readings are measurements derived from a fitted instrument, not a transcript of hidden reasoning. The browser uses precomputed lens packs fitted on the same quantized weights it runs."],
        links: [{ label: "Jacobian lenses", href: source("README.md#jacobian-lenses") }, { label: "Verbalizable Representations and the Jacobian Lens", href: "https://transformer-circuits.pub/2026/workspace/index.html" }],
      },
      {
        heading: "Neurons and heads",
        paragraphs: ["On Gemma 3 and Qwen3 models, every MLP neuron and attention head is something you can read, probe and steer. A token's anatomy lists the units that pushed it; a neuron is one push or silence away, a head one silence. The Units room shows the strongest units at a token or over the reply, a whole layer at once, and a chosen unit's activity, what it writes through the lenses, and what it reads. On GPT-2 and Pythia you can probe and steer units and follow each unit's activity, but they ship no lens packs, so they have no token anatomy and a unit's writes and reads aren't available. Qwen 3.5 2B Base is built differently and doesn't offer units.", "A unit's reading comes from its weights and its activity on your text. A label is a summary of that evidence, not proof of what the unit does in every context."],
        links: [{ label: "Neurons and heads", href: source("README.md#neurons-and-heads") }, { label: "Neuron Lens", href: "https://neuron-lens.com" }],
      },
      {
        heading: "Sparse autoencoder features",
        paragraphs: ["A compatible sparse autoencoder (SAE) pack exposes learned feature activations. Drowse shows feature strengths at each token, attaches features as probes, and steers along them. Available descriptions come from the matching dictionary; they remain interpretive labels."],
        links: [{ label: "Sparse autoencoders", href: source("README.md#sparse-autoencoders") }, { label: "Feature description provenance", href: source("webui/src/lib/saeDescriptions.ts") }],
      },
      {
        heading: "Live measurements and historical replay",
        paragraphs: ["Readings are captured live as the model writes, and earlier tokens can be read again by replay, with or without the steering that produced them. Newly attached instruments may need a replay computation. SAE and lens packs come precomputed for each model; the browser doesn't train SAEs or fit lenses."],
        links: [{ label: "Hosted instrument support", href: source("webui/hosted/README.md") }],
      },
    ],
  },
  {
    path: "/learn/browser-models",
    title: "Run local language models in your browser with WebGPU | Drowse",
    description: "Run compatible Gemma, Qwen, GPT-2, and Pythia models locally with Drowse. Learn about WebGPU, downloads, device checks, and browser storage.",
    heading: "Run a language model locally in your browser",
    intro: "The hosted Drowse app runs compatible language models on your device using WebGPU. Prompts, generated text, activations, and saved experiments stay in browser-local storage and memory during the normal inference workflow. There is nothing else to install and no inference server.",
    sections: [
      {
        heading: "Choose a chat model or a base model",
        paragraphs: ["The model catalog includes Gemma 3 and Qwen3 chat models, plus base-model entries such as GPT-2, Pythia 70M, Gemma 3 1B PT, and Qwen 3.5 2B Base. The app determines which entries can be installed and loaded for your device and current release. A listed model is not a promise that every GPU can run it.", "Chat models use a conversation template and support model-specific role and instruction behavior. Base models continue a raw text buffer. System instructions and chat-role labels do not apply to that raw-completion workflow; use a textual scaffold or compatible activation steering."],
        links: [{ label: "Open the model picker", href: "/app?choose=1" }, { label: "Browser support", href: source("README.md#browser-support") }],
      },
      {
        heading: "Check WebGPU and device requirements",
        paragraphs: ["Drowse checks for a secure context, browser workers, hardware WebGPU, and usable local storage before loading. Browser version, GPU support, available memory, and model context size affect compatibility. The compute check is a prerequisite, not a full model-load stress test.", "Drowse requires hardware WebGPU and does not provide cloud or CPU-only inference fallback. iPhone inference remains a preview with device-specific memory constraints. If a model cannot load, follow the app's device guidance."],
        links: [{ label: "Browser capability checks", href: source("webui/src/hosted/runtime/capabilities.ts") }],
      },
      {
        heading: "Download models and optional instruments",
        paragraphs: ["Models and instrument packs are downloaded from Hugging Face and checked against the file hashes in the model catalog that ships with the app. Downloads support recovery and progress reporting. Compatible lens and SAE packs add layer and feature inspection; availability depends on the chosen model and pack.", "An installed app shell is not the same as installed model weights. Offline use depends on having the required model and runtime files stored locally. New downloads, remote artifact searches, and missing external feature descriptions need a connection."],
        links: [{ label: "Hosted distribution and storage design", href: source("webui/hosted/README.md") }],
      },
      {
        heading: "Keep a backup of your work",
        paragraphs: ["Conversations autosave in this browser. Select Protect storage where available and download backups for work you want to keep. The browser can remove local data to free space, and local saves do not sync between devices."],
        links: [{ label: "Privacy and storage details", href: "/privacy" }, { label: "Saved conversation implementation", href: source("webui/src/hosted/ui/HostedHome.svelte") }],
      },
    ],
  },
  {
    path: "/learn/experiments",
    title: "Compare LLM experiments with branching and token forks | Drowse",
    description: "Compare language-model continuations with Loom branches, token forks, activation interventions, template scoring, and saved experiment recipes.",
    heading: "Compare language-model experiments",
    intro: "Drowse's Loom records a conversation as a branching tree. Keep a baseline, change a setting, and compare continuations from a shared point. Combine those branches with token inspection and completion scoring to examine what changed under a particular intervention.",
    sections: [
      {
        heading: "Branch from a turn or a token",
        paragraphs: ["Each authored or generated turn becomes a tree node. Navigate to an earlier turn, create a branch, regenerate a continuation, or compare nodes. Stars, notes, edge labels, and filters help organize a growing experiment. Saved chats preserve the tree so you can return to alternatives.", "A token fork begins at a selected generation position. Choose a captured alternative token or supply replacement text, then continue from that prefix. This makes a local change inspectable alongside its original branch."],
        links: [{ label: "Conversation and token workflows", href: source("README.md#the-dashboard") }, { label: "Loom implementation", href: source("webui/src/hosted/runtime/browserLoom.ts") }],
      },
      {
        heading: "Change one control at a time",
        paragraphs: ["Keep the model, prompt, parent branch, seed, and sampling settings fixed when testing a steering coefficient. Compare an unsteered baseline with the intervention, then inspect both text quality and the relevant instrument readings. Save the recipe and annotate anything else that changed.", "Temperature, top-p, top-k, and repetition penalties affect token selection. System instructions affect chat context. Steering affects internal activations. Seeds help comparisons within a fixed environment; identical behavior across devices, model revisions, or runtime builds is not guaranteed. One successful example is limited evidence of a general effect."],
        links: [{ label: "Activation steering guide", href: "/learn/activation-steering" }, { label: "Generation and comparison semantics", href: source("webui/docs/webmcp.md#choosing-controls") }],
      },
      {
        heading: "Score completion choices",
        paragraphs: ["The template lab defines a slot, candidate values, and one or more contexts. Restricted-choice scoring compares the model's likelihoods for those candidates, optionally under steering. Multi-token choices expose both summed log probability and a length-normalized view, with separate probabilities across the candidate set.", "Use this when you want to compare a distribution rather than only the sampled completion. The result is conditional on the chosen candidates and contexts. A template can also supply the examples for a fitted manifold, connecting authoring and evaluation."],
        links: [{ label: "Browser template scoring source", href: source("webui/src/hosted/runtime/browserManifoldFitting.ts") }],
      },
      {
        heading: "Record and share the evidence",
        paragraphs: ["Export conversations, transcripts, or compatible manifold archives for reuse. Correlation and pairwise geometry tools help compare supported fitted directions across layers. Record the model, artifact source, prompt, settings, and comparison method with your result. Exported files may contain your experiment text, so review their contents before sharing."],
        links: [{ label: "Available analysis and export actions", href: source("webui/src/lib/webmcp/catalogue.ts") }, { label: "Browser agent workflows", href: "/developers" }],
      },
    ],
  },
  {
    path: "/privacy",
    title: "Drowse privacy: local inference, storage and network requests",
    description: "What stays in your browser with Drowse, and what reaches Hugging Face, Neuronpedia, Cloudflare hosting, browser agents, and the contact form.",
    heading: "Privacy and your local data",
    intro: "In the hosted browser edition, language-model inference runs on your device. The inference runtime processes prompts, generated text, activation measurements, conversations, and fitted artifacts locally. Browser agents can read workspace data when given access, and their providers handle that information separately. The site also makes network requests to load software, download models, and perform specific online actions.",
    sections: [
      {
        heading: "What stays in this browser",
        paragraphs: ["Saved conversations, settings, downloaded models, and fitted artifacts use browser-local storage. The hosted inference runtime does not upload prompts or transcripts for cloud generation or application telemetry. Local saves do not create an account backup or sync across devices.", "Select Protect storage where available and download a backup of important work. Clearing site data, closing a private browsing session, or browser cleanup can remove local files. Deleting a local chat does not delete backups you previously exported or copies you shared."],
        links: [{ label: "Browser storage and saved chats", href: source("webui/src/hosted/ui/HostedHome.svelte") }, { label: "Hosted runtime design", href: source("webui/hosted/README.md") }],
      },
      {
        heading: "Downloads and external services",
        paragraphs: ["Model weights and compatible instrument packs are downloaded from Hugging Face and its delivery infrastructure, then checked against the file hashes in the model catalog that ships with the app. Hugging Face receives each file request; it does not receive your prompts, chats, or activations. Searching for remote manifold packs sends your search query to Hugging Face.", "SAE feature descriptions use bundled data when available. Opening a feature that has no bundled description can send an optional lookup to Neuronpedia. The request contains only the model name, SAE source, and feature number, without cookies, a referrer, your prompt, or your transcript. External links use the destination site's policies."],
        links: [{ label: "Model catalog", href: source("browser-runtime/catalog.json") }, { label: "Remote manifold search", href: source("webui/src/hosted/artifacts/hfManifolds.ts") }, { label: "SAE description lookups", href: source("webui/src/lib/saeDescriptions.ts") }],
      },
      {
        heading: "Hosting and network error reports",
        paragraphs: ["Drowse's website is hosted on Cloudflare. Opening a page requests its files from Cloudflare, which processes ordinary request metadata such as your network address, browser user agent, and the requested URL. Drowse does not use analytics, advertising, or tracking cookies.", "Cloudflare's network error logging (NEL) asks your browser to report failed connections to Cloudflare. These reports describe the failure, such as the URL, error type, and timing. Successful requests are not reported."],
        links: [{ label: "Cloudflare network error logging", href: "https://developers.cloudflare.com/network-error-logging/" }, { label: "Cloudflare privacy policy", href: "https://www.cloudflare.com/privacypolicy/" }],
      },
      {
        heading: "Contact messages leave your device",
        paragraphs: ["Submitting the contact or feedback form sends its fields and a submission reference to Drowse's contact endpoint, a Cloudflare Worker. This includes your message and optional reply email; chats and model data are not automatically attached. The Worker sends the message through Cloudflare Email to Drowse's contact inbox when delivery is enabled and accepted. Your reply email is used only as the reply address.", "The contact implementation uses rate limits and delivery receipts. Receipts store a content hash, status, and provider message identifier, and expire after seven days. Application logs record references and error codes, not your message or email address. The inbox retains delivered message contents under its own retention policy. Contact drafts remain in page memory. The form reports whether sending was confirmed."],
        links: [{ label: "Contact delivery and privacy contract", href: source("webui/contact-worker/README.md#delivery-and-privacy-contract") }, { label: "Contact Drowse", href: "/contact" }],
      },
      {
        heading: "Browser agents and exports",
        paragraphs: ["A browser agent with access to Drowse's WebMCP tools can read relevant workspace data and perform exposed actions. Operation records use tab-local session storage for recovery. Information that the agent reads is also subject to that agent provider's handling. Review exported files and explicitly chosen messages before sharing them."],
        links: [{ label: "Agent interface and data boundaries", href: source("webui/docs/webmcp.md#integration-boundaries") }, { label: "Developer guide", href: "/developers" }],
      },
    ],
  },
  {
    path: "/about",
    title: "About Drowse, an open-source LLM interpretability workbench",
    description: "Drowse is an open-source workbench for local language models, activation steering, and mechanistic interpretability. Find source, licensing, and contributors.",
    heading: "About Drowse",
    intro: "Drowse is an open-source workbench for exploring language models through generation, activation steering, and mechanistic interpretability. It brings branching conversations, token inspection, fitted concepts, sparse autoencoder features, the R and S lenses, and neuron- and head-level units into a shared interface.",
    sections: [
      {
        heading: "A workbench for questions about model behavior",
        paragraphs: ["Use Drowse to compare a baseline and an intervention, inspect predicted tokens, examine fitted representation geometry, or score a set of candidate completions. It is useful for learning interpretability methods, developing experiments, and exploring model behavior interactively.", "Compatible models run locally with WebGPU. Model, device, and instrument compatibility determine what is available; an inspection result or steering recipe is not a guarantee of accuracy or reliable behavior."],
        links: [{ label: "Learn the workbench", href: "/learn" }, { label: "Project overview", href: source("README.md") }],
      },
      {
        heading: "People and source code",
        paragraphs: ["Drowse's public credits identify a9lim and treetown as the team building and maintaining the project, alongside contributors and acknowledgments. The source, this website included, is stdlogits/drowse.ai on GitHub. The credits page links the team's public profiles."],
        links: [{ label: "Team and credits", href: "/credits" }, { label: "Source repository", href: repository }],
      },
      {
        heading: "Research methods and citations",
        paragraphs: ["The project documents its lineage in representation engineering, manifold steering, the Jacobian lens, and Neuron Lens's unit reads. For published experiments, cite the relevant upstream methods alongside the Drowse version, exact model checkpoint, and fitted artifacts used."],
        links: [{ label: "Drowse research lineage", href: source("README.md#research-lineage-and-credits") }, { label: "Representation Engineering", href: "https://arxiv.org/abs/2310.01405" }, { label: "Manifold Steering", href: "https://arxiv.org/abs/2605.05115" }, { label: "Verbalizable Representations and the Jacobian Lens", href: "https://transformer-circuits.pub/2026/workspace/index.html" }, { label: "Neuron Lens", href: "https://neuron-lens.com" }],
      },
      {
        heading: "Open-source license and contributions",
        paragraphs: ["Drowse is licensed under GNU AGPL version 3 or later. Downloaded models, instrument packs, and third-party assets have their own licenses and attribution. Consult the relevant files when using or redistributing them.", "Report a reproducible bug, propose an improvement, or contribute through the repository. Include the model, the browser, and the steps needed to reproduce the issue. Use the contact page for support, research collaboration, media inquiries, or funding and sponsorship."],
        links: [{ label: "GNU AGPL license", href: source("LICENSE") }, { label: "Contributing guide", href: source("CONTRIBUTING.md") }, { label: "Report an issue", href: `${repository}/issues` }, { label: "Contact the team", href: "/contact" }],
      },
    ],
  },
];

/** Machine-readable only: published as /developers.md, not as an HTML page. */
const developersGuide = {
  path: "/developers",
  title: "Drowse for developers: WebMCP browser tools",
  description: "Use Drowse's experimental WebMCP browser tools: discover the workspace, run and track operations, and check what is available.",
  heading: "Drowse for developers and browser agents",
  intro: "Drowse exposes typed tools to visiting browser agents through experimental WebMCP. The model runs inside the user's browser, and the tools act on the page the user has open.",
  sections: [
    {
      heading: "Discover the current browser workspace",
      paragraphs: ["Open the app and load a compatible model before using the workspace example below. Start with state and action discovery, inspect a tool's schema and availability, then select its task group and discover the registered tools again. Public-page and model-onboarding tools are available before a workspace opens; steering tools require the loaded workspace. Selecting a group does not navigate or change model settings."],
      code: "drowse_get_state({})\ndrowse_list_actions({})\ndrowse_list_actions({action: \"drowse_set_steering\"})\ndrowse_select_tool_group({group: \"steering\"})\ndrowse_list_actions({group: \"steering\"})",
      bullets: ["Use drowse_explain_control to inspect units, applicability, defaults, and interactions before changing a setting.", "Groups cover chat, raw completion, steering, saved chats, appearance, models, artifacts, templates, profiles, conversation trees, analysis, instruments, files, interface controls, and authoring. Read the current group list from drowse_list_actions.", "Use drowse_list_actions with catalogue: true to inspect coverage, unavailable operations, and actions requiring a browser interaction."],
      links: [{ label: "WebMCP integration guide", href: source("webui/docs/webmcp.md") }, { label: "Tool discovery implementation", href: source("webui/src/lib/webmcp/index.ts") }],
    },
    {
      heading: "Track operations to completion",
      paragraphs: ["Tools return structured success or error results. Mutation tools accept expected_revision to reject stale edits and request_id to reconcile an uncertain invocation. Reuse a request ID only with identical input. Long operations return a job ID. Read status with drowse_get_job, or request cancellation with drowse_cancel_job.", "Job history may survive a reload in the same tab when browser storage permits. For an interrupted generation, open its original model and call drowse_reconcile_job with the job_id. This checks runtime receipts without repeating generation. It may restore the original system prompt after a comparison, while preserving newer prompt edits. Inspect the returned state and any partial results; reading status alone does not reconcile a job.", "Large-result handles can expire and do not survive reloads. Read their chunks with drowse_read_result before leaving. Preserve existing drafts and act within the user's authorization when sending a contact message or deleting their work."],
      links: [{ label: "Job and recovery implementation", href: source("webui/src/lib/webmcp/jobs.ts") }, { label: "Revision and result contracts", href: source("webui/docs/webmcp.md#discovery-and-execution") }],
    },
    {
      heading: "Understand WebMCP availability",
      paragraphs: ["Drowse registers tools through document.modelContext.registerTool when the browser exposes that experimental API. Browser and agent support are separate requirements; unsupported browsers retain the ordinary interface. The hosted website does not expose a public remote MCP inference endpoint.", "Browser tools can generate, inspect, compare, and fit compatible manifolds and templates locally. It does not train SAEs or fit lenses; it installs compatible precomputed packs. File pickers, credential entry, and some archive operations retain their existing interaction requirements."],
      links: [{ label: "Browser capability boundaries", href: source("webui/src/hosted/runtime/capabilities.ts") }, { label: "Chrome WebMCP documentation", href: "https://developer.chrome.com/docs/ai/webmcp" }],
    },
  ],
};

export const guidePages = [...htmlGuides.slice(0, 5), developersGuide, ...htmlGuides.slice(5)];
export const htmlGuidePaths = htmlGuides.map(page => page.path);

/** Prerendered pages without a Markdown twin. */
export const sitePages = [
  { path: "/credits", title: "Credits · Drowse", description: "The people behind Drowse, a local workbench for exploring language models." },
  { path: "/contact", title: "Contact us · Drowse", description: "Get in touch with the Drowse team. Ask for help, share feedback, or discuss working together." },
  { path: "/contribute", title: "Contribute to Drowse", description: "Help build Drowse: report a bug, improve the code, add a model or pack, teach with it, or support the project." },
  { path: "/third-party-licenses", title: "Third-party licenses · Drowse", description: "Licenses and notices for the open-source software, fonts, and icons that ship with the Drowse website." },
];

export const contributeLinks = {
  newIssue: `${repository}/issues/new`,
  contributing: source("CONTRIBUTING.md"),
  goodFirstIssues: `${repository}/labels/good%20first%20issue`,
  securityPolicy: `${repository}/security/policy`,
  hostedModels: source("browser-runtime/README.md"),
  repository,
};
