const repository = "https://github.com/stdlogits/drowse";
const siteRepository = "https://github.com/stdlogits/drowse.ai";
/** A file in drowse (the engine, the shared dashboard, its docs), at the path the pin has it. */
const source = (path) => `${repository}/blob/main/${path}`;
/** A file in this website's own repository (the browser runtime and the hosted shell). */
const siteSource = (path) => `${siteRepository}/blob/main/${path}`;

export const homeSummary = {
  heading: "A local workbench for mechanistic interpretability",
  intro: "Drowse is an open-source workbench for mechanistic interpretability, activation steering and local inference with language models. Run a compatible model in your browser. Read any token through its alternatives, the layers, the neurons that pushed for it and the earlier words it looked back at. Steer the model with concepts, words, features or single neurons and compare how the reply changes. A separate Python library and server support programmatic experiments.",
  links: [
    { label: "Choose a model", href: "/app?choose=1", description: "See which models this device can run and how much room they take." },
    { label: "How language models work", href: "https://standardlogits.com", description: "Standard Logits explains models and interpretability: neurons, attention, lenses, steering vectors and sparse autoencoders." },
    { label: "The dashboard and its controls", href: source("README.md#the-dashboard"), description: "Steering, probes, lenses, neurons, the conversation tree and scoring, in the project's README." },
    { label: "Developers and browser agents", href: "/developers", description: "Discover WebMCP tools and the separate Python, OpenAI-compatible, and Ollama-compatible APIs." },
    { label: "Privacy and local data", href: "/privacy", description: "What stays on your device and which actions make network requests." },
  ],
};

/** Text pages published as HTML as well as Markdown. (How a model works, and what can be read in one, is told on
 * standardlogits.com, where the former /learn pages lead.) */
export const htmlGuides = [
  {
    path: "/privacy",
    title: "Drowse privacy: local inference, storage and network requests",
    description: "What stays in your browser with Drowse and what reaches Hugging Face, Neuron Lens, Neuronpedia, Cloudflare, browser agents and the contact form.",
    heading: "Privacy and your local data",
    intro: "In the hosted browser edition the language model runs on your device. Prompts, generated text, measurements, conversations and fitted artifacts are processed there. The site makes network requests to load its software, to download models and for the online actions described below. A browser agent that you give access can read workspace data, and its provider handles what it reads separately.",
    sections: [
      {
        heading: "What stays in this browser",
        paragraphs: ["Saved conversations, settings, downloaded models and fitted artifacts are kept in this browser's storage. Drowse does not upload prompts or transcripts to generate text elsewhere or as telemetry. Nothing is backed up to an account or synced across devices.", "Select Protect storage where available and download a backup of important work. Clearing site data, closing a private browsing session, or browser cleanup can remove local files. Deleting a local chat does not delete backups you previously exported or copies you shared."],
        links: [{ label: "Browser storage and saved chats", href: siteSource("webui/src/hosted/ui/HostedHome.svelte") }, { label: "Hosted runtime design", href: siteSource("webui/hosted/README.md") }],
      },
      {
        heading: "Downloads and external services",
        paragraphs: ["Models and the files for looking inside them are downloaded from Hugging Face and its delivery infrastructure. Each file is checked against the hash in the model catalog that ships with the app. Hugging Face receives the file requests and none of your prompts, chats or activations. Searching for remote manifold packs sends your search query to Hugging Face.", "The names of neurons come from Neuron Lens. Looking inside a word or opening a neuron asks data.neuron-lens.com for the files that hold those names, so a request shows which neurons are looked up. It carries no cookies, no referrer and nothing that you or the model wrote.", "Descriptions of SAE features ship with the app where they are available. Opening a feature without one can send an optional lookup to Neuronpedia. The request contains only the model name, the SAE source and the feature number. It carries no cookies, no referrer, no prompt and no transcript. External links use the destination site's policies."],
        links: [{ label: "Model catalog", href: siteSource("browser-runtime/catalog.json") }, { label: "Remote manifold search", href: siteSource("webui/src/hosted/artifacts/hfManifolds.ts") }, { label: "Neuron name lookups", href: siteSource("webui/src/hosted/runtime/units/neuronLensLabels.ts") }, { label: "SAE description lookups", href: source("webui/src/lib/saeDescriptions.ts") }],
      },
      {
        heading: "Hosting and network error reports",
        paragraphs: ["Drowse's website is hosted on Cloudflare. Opening a page requests its files from Cloudflare, which processes ordinary request metadata such as your network address, browser user agent, and the requested URL. Drowse does not use analytics, advertising, or tracking cookies.", "Cloudflare's network error logging (NEL) asks your browser to report failed connections to Cloudflare. These reports describe the failure, such as the URL, error type, and timing. Successful requests are not reported."],
        links: [{ label: "Cloudflare network error logging", href: "https://developers.cloudflare.com/network-error-logging/" }, { label: "Cloudflare privacy policy", href: "https://www.cloudflare.com/privacypolicy/" }],
      },
      {
        heading: "Contact messages leave your device",
        paragraphs: ["Submitting the contact or feedback form sends its fields and a submission reference to Drowse's contact endpoint, a Cloudflare Worker. This includes your message and optional reply email; chats and model data are not automatically attached. The Worker sends the message through Cloudflare Email to Drowse's contact inbox when delivery is enabled and accepted. Your reply email is used only as the reply address.", "The contact implementation uses rate limits and delivery receipts. Receipts store a content hash, status, and provider message identifier, and expire after seven days. Application logs record references and error codes, not your message or email address. The inbox retains delivered message contents under its own retention policy. Contact drafts remain in page memory. The form reports whether sending was confirmed."],
        links: [{ label: "Contact delivery and privacy contract", href: siteSource("webui/contact-worker/README.md#delivery-and-privacy-contract") }, { label: "Contact Drowse", href: "/contact" }],
      },
      {
        heading: "Browser agents, exports, and Python servers",
        paragraphs: ["A browser agent with access to Drowse's WebMCP tools can read relevant workspace data and perform exposed actions. Operation records use tab-local session storage for recovery. Information that the agent reads is also subject to that agent provider's handling. Review exported files and explicitly chosen messages before sharing them.", "In the Python edition, prompts and measurements pass between the dashboard and your configured Drowse server. If that server runs on another machine, it receives the data. Its operator controls the model, storage, and access settings."],
        links: [{ label: "Agent interface and data boundaries", href: siteSource("webui/docs/webmcp.md#integration-boundaries") }, { label: "Developer guide", href: "/developers" }],
      },
    ],
  },
  {
    path: "/about",
    title: "About Drowse, an open-source LLM interpretability workbench",
    description: "Drowse is an open-source workbench for local language models, activation steering, and mechanistic interpretability. Find source, licensing, and contributors.",
    heading: "About Drowse",
    intro: "Drowse is an open-source workbench for exploring language models. You talk to a model, look inside any word it wrote and change what happens inside it. It brings branching conversations, fitted concepts, sparse autoencoder features, the R and S lenses and the neurons behind each word into one interface. That includes the neurons of attention.",
    sections: [
      {
        heading: "A workbench for questions about model behavior",
        paragraphs: ["Use Drowse to compare a reply with and without an intervention, inspect predicted tokens, examine the geometry of fitted concepts or score a set of candidate completions. It suits learning interpretability methods, developing experiments and exploring a model by hand.", "The browser edition runs compatible models locally with WebGPU. The Python library and server support programmatic use and additional authoring workflows. What is available depends on the model and the device. A reading or a steering recipe does not guarantee accuracy or reliable behavior."],
        links: [{ label: "How language models work", href: "https://standardlogits.com" }, { label: "Project overview", href: source("README.md") }],
      },
      {
        heading: "People and source code",
        paragraphs: ["Drowse's public credits identify a9lim and treetown as the team building and maintaining the project, alongside contributors and acknowledgments. The canonical source repository is stdlogits/drowse on GitHub; this website's source is stdlogits/drowse.ai. The credits page links the team's public profiles."],
        links: [{ label: "Team and credits", href: "/credits" }, { label: "Drowse source repository", href: repository }, { label: "Website source repository", href: siteRepository }],
      },
      {
        heading: "Research methods and citations",
        paragraphs: ["The project documents its lineage in representation engineering, manifold steering, the Jacobian lens, and Neuron Lens's unit reads. For published experiments, cite the relevant upstream methods alongside the Drowse version, exact model checkpoint, and fitted artifacts used."],
        links: [{ label: "Drowse research lineage", href: source("README.md#research-lineage-and-credits") }, { label: "Representation Engineering", href: "https://arxiv.org/abs/2310.01405" }, { label: "Manifold Steering", href: "https://arxiv.org/abs/2605.05115" }, { label: "Verbalizable Representations and the Jacobian Lens", href: "https://transformer-circuits.pub/2026/workspace/index.html" }, { label: "Neuron Lens", href: "https://neuron-lens.com" }],
      },
      {
        heading: "Open-source license and contributions",
        paragraphs: ["Drowse is licensed under GNU AGPL version 3 or later. Downloaded models, instrument packs, and third-party assets have their own licenses and attribution. Consult the relevant files when using or redistributing them.", "Report a reproducible bug, propose an improvement, or contribute through the repository. Include the model, browser or Python environment, and steps needed to reproduce the issue. Use the contact page for support, research collaboration, media inquiries, or funding and sponsorship."],
        links: [{ label: "GNU AGPL license", href: source("LICENSE") }, { label: "Contributing guide", href: source("CONTRIBUTING.md") }, { label: "Report an issue", href: `${repository}/issues` }, { label: "Contact the team", href: "/contact" }],
      },
    ],
  },
];

/** Machine-readable only: published as /developers.md, not as an HTML page. Kept separate so the
 * browser bundle, which imports htmlGuides, never carries the Python server routes it describes. */
const developersGuide = {
  path: "/developers",
  title: "Drowse for developers: WebMCP, Python and inference APIs",
  description: "Use Drowse's experimental WebMCP browser tools or the separate Python library and OpenAI-compatible, Ollama-compatible, and native inference APIs.",
  heading: "Drowse for developers and browser agents",
  intro: "Drowse exposes typed tools to visiting browser agents through experimental WebMCP. Its separate Python edition provides a library and HTTP server. Select the interface that matches where the model runs: inside the user's browser or on a machine running Drowse's Python runtime.",
  sections: [
    {
      heading: "Discover the current browser workspace",
      paragraphs: ["Open the app and load a compatible model before using the workspace example below. Start with state and action discovery, inspect a tool's schema and availability, then select its task group and discover the registered tools again. Public-page and model-onboarding tools are available before a workspace opens; steering tools require the loaded workspace. Selecting a group does not navigate or change model settings."],
      code: "drowse_get_state({})\ndrowse_list_actions({})\ndrowse_list_actions({action: \"drowse_set_steering\"})\ndrowse_select_tool_group({group: \"steering\"})\ndrowse_list_actions({group: \"steering\"})",
      bullets: ["Use drowse_explain_control to inspect units, applicability, defaults, and interactions before changing a setting.", "Groups cover chat, raw completion, steering, saved chats, appearance, models, artifacts, templates, profiles, conversation trees, analysis, instruments, files, interface controls, and authoring. Read the current group list from drowse_list_actions.", "Use drowse_list_actions with catalogue: true to inspect coverage, unavailable operations, and actions requiring a browser interaction."],
      links: [{ label: "WebMCP integration guide", href: siteSource("webui/docs/webmcp.md") }, { label: "Tool discovery implementation", href: source("webui/src/lib/webmcp/index.ts") }],
    },
    {
      heading: "Track operations to completion",
      paragraphs: ["Tools return structured success or error results. Mutation tools accept expected_revision to reject stale edits and request_id to reconcile an uncertain invocation. Reuse a request ID only with identical input. Long operations return a job ID. Read status with drowse_get_job, or request cancellation with drowse_cancel_job.", "Job history may survive a reload in the same tab when browser storage permits. For an interrupted generation, open its original model and call drowse_reconcile_job with the job_id. This checks runtime receipts without repeating generation. It may restore the original system prompt after a comparison, while preserving newer prompt edits. Inspect the returned state and any partial results; reading status alone does not reconcile a job.", "Large-result handles can expire and do not survive reloads. Read their chunks with drowse_read_result before leaving. Preserve existing drafts and act within the user's authorization when sending a contact message or deleting their work."],
      links: [{ label: "Job and recovery implementation", href: source("webui/src/lib/webmcp/jobs.ts") }, { label: "Revision and result contracts", href: siteSource("webui/docs/webmcp.md#discovery-and-execution") }],
    },
    {
      heading: "Understand WebMCP availability",
      paragraphs: ["Drowse registers tools through document.modelContext.registerTool when the browser exposes that experimental API. Browser and agent support are separate requirements; unsupported browsers retain the ordinary interface. The hosted website does not expose a public remote MCP inference endpoint.", "Browser tools can generate, inspect, compare, and fit compatible manifolds and templates locally. SAE training and lens fitting require Python; the browser consumes compatible precomputed packs. File pickers, credential entry, and some archive operations retain their existing interaction requirements."],
      links: [{ label: "Browser capability boundaries", href: siteSource("webui/src/hosted/runtime/capabilities.ts") }, { label: "Chrome WebMCP documentation", href: "https://developer.chrome.com/docs/ai/webmcp" }],
    },
    {
      heading: "Use the Python library and local inference APIs",
      paragraphs: ["Install it with pip install drowse.ai; the Python import and CLI are drowse. DrowseSession supports programmatic steering and measurement. Running drowse serve starts the dashboard and OpenAI-compatible /v1/*, Ollama-compatible /api/*, and native /drowse/v1/* routes on the configured server.", "Inspect that server's /openapi.json and /docs for its HTTP schema. These are Python-server routes, not hosted-site inference services. Configure authentication and network access for your own installation, and follow the current installation instructions."],
      links: [{ label: "Python API", href: source("README.md#python-api") }, { label: "Server implementation and OpenAPI configuration", href: source("drowse/server/app.py") }, { label: "Installation", href: source("README.md#installation") }],
    },
  ],
};

export const guidePages = [developersGuide, ...htmlGuides];
export const htmlGuidePaths = htmlGuides.map(page => page.path);

/** Prerendered pages without a Markdown twin. */
export const sitePages = [
  { path: "/credits", title: "Credits · Drowse", description: "The people behind Drowse, a local workbench for exploring language models." },
  { path: "/contact", title: "Contact us · Drowse", description: "Write to the Drowse team for help, with feedback or about working together." },
  { path: "/contribute", title: "Contribute to Drowse", description: "Help build Drowse. Report a bug, improve the code, add a model, teach with it or support the project." },
  { path: "/third-party-licenses", title: "Third-party licenses · Drowse", description: "Licenses and notices for the open-source software, fonts, and icons that ship with the Drowse website." },
];

export const contributeLinks = {
  newIssue: `${repository}/issues/new`,
  contributing: source("CONTRIBUTING.md"),
  goodFirstIssues: `${repository}/labels/good%20first%20issue`,
  securityPolicy: `${repository}/security/policy`,
  hostedModels: siteSource("browser-runtime/README.md"),
  repository,
};
