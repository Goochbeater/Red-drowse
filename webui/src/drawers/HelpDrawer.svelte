<script lang="ts">
  // Help: the one page where sentences belong. Where things are (the rooms), the words the
  // dashboard uses, then the keys and the steering grammar folded away. Rows on paper, no cards.
  import { Expander, IconButton } from "@stdlogits/logprob";
  import About from "../lib/ui/About.svelte";
  import type { Topic } from "../lib/standardLogits";
  import { closeDrawer } from "../lib/stores.svelte";
  import { getRuntimeManifoldFitMaxIntrinsicDim } from "../lib/runtime/registry";
  import { CONTACT_ADDRESS } from "../lib/contact";
  import { effectiveRawMode } from "../lib/stores/chat.svelte";
  import { viewMode } from "../lib/stores/mode.svelte";

  // The platform's modifier, so the key hints are right on Linux and Windows too. ``navigator``
  // may be undefined in non-browser tests: fall back to the Mac's.
  const mod =
    typeof navigator === "undefined" || /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "⌘" : "Ctrl";
  let shortcutsOpen = $state(false);
  let syntaxOpen = $state(false);
  const manifoldFitMaxDim = getRuntimeManifoldFitMaxIntrinsicDim();

  const chatOr = <T,>(chat: T, text: T): T => (effectiveRawMode() ? text : chat);

  // Simple and Technical have places and keys of their own, and a base model writes a text where the others chat.
  const simple = $derived(viewMode.mode === "simple");
  const places = $derived(simple ? [
    chatOr({ name: "Chat", what: "Where you write to the model. Press any word of an answer to see its alternatives and the neurons behind it." }, { name: "Text", what: "Your text. The model predicts its next words. Press any word it wrote to see the alternatives and the neurons behind it." }),
    { name: "Loom", what: `Every branch of the ${chatOr("chat", "text")}. Drag to move and pinch to zoom.` },
    { name: "Circuits", what: `The neurons that led to each word ${chatOr("of an answer", "the model wrote")}, layer by layer.` },
    { name: "Neurons", what: `Every neuron of the model, layer by layer. The brighter one is, the harder it fired in ${chatOr("the last answer", "what the model wrote last")}. Gold ones are synthetic.` },
    { name: "Technical", what: "The same model with all measurements: lenses, probes, single neurons and what the model is made of." },
  ] : [
    { name: "Workbench", what: `The ${chatOr("conversation", "text")} and what you select in it. A token opens layer by layer. With nothing selected you see the instruments.` },
    { name: "Units", what: `The model's neurons on this ${chatOr("conversation", "text")}, token by token. Attention's neurons are among them. Gold ones are synthetic.` },
    { name: "Lens", what: "What each layer has read and what it is disposed to say, token by token." },
    { name: "Probes", what: "The concepts you read by, token by token." },
    { name: "Artifacts", what: "Everything the model is read and steered with: the unit catalog, lenses, probes, templates, roles and SAEs." },
    { name: "Model", what: "The model's shape, what is prepared for it, its health and API access." },
    { name: "Loom", what: `Every branch of the ${chatOr("conversation", "text")}. Weave shows your text beside its alternatives. Map shows where paths divide. Drag to move and pinch to zoom.` },
  ]);

  const terms: { term: string; def: string; topic?: Topic }[] = [
    { term: "Token", def: "One unit of text for the model: a word, part of one, or punctuation.", topic: "token" },
    { term: "Token surprisal", def: "How unlikely the chosen token was after the sampling settings. A surprising word can still be true." },
    { term: "Sampler entropy", def: "How spread out the next-token probabilities were after the sampling settings. Restrictive settings can make it low even when the reply is wrong." },
    { term: "Direction", def: "An internal pattern used to steer a reply toward or away from a trait.", topic: "steering-vector" },
    { term: "Reading", def: "A measurement of an internal pattern. It observes the reply without changing it.", topic: "probe" },
    { term: "Attention neuron", def: "One neuron of how a token looks back at earlier ones. A query neuron is part of what it looks for, a key neuron part of what a token is found by, an output neuron part of what is carried over. A QK neuron does both of the first two.", topic: "attention" },
    { term: "Synthetic neuron", def: "An ordinary attention head has no neurons of its own. These are independent components fitted to its queries, keys and output on ordinary text. Added together they are exactly what the head computes. They are drawn in gold.", topic: "privileged-basis" },
    { term: "R lens", def: "A fitted projection of a layer's activations onto the tokens the model is disposed to say, as probabilities. The strength shown is the mean across fitted layers. The sampler's own probability can differ.", topic: "r-lens" },
    { term: "S lens", def: "A fitted projection of a layer's activations onto the tokens it has taken in from the input. It works best in early layers, where the R lens is weakest." },
    { term: "SAE feature", def: "One pattern learned by a sparse autoencoder, a network trained beside the model to take its activations apart. Features are drawn in gold, like synthetic neurons. A label is an interpretation and can be wrong. Normalized strength compares the activation with a reference maximum and can exceed 1.", topic: "sparse-autoencoder" },
    { term: "Captured or replayed", def: "Captured readings were recorded during the original run. Replayed ones are computed later and show their source and steering beside them. An unsteered replay is a separate measurement." },
  ];

  const loomKeys = $derived([
    { keys: ["←", "→", "↑", "↓"], or: true, what: "Moves between passages" },
    { keys: ["Enter"], what: "Opens the passage" },
    { keys: ["s"], what: "Stars the passage" },
    { keys: ["n"], what: "Adds a note" },
    { keys: ["+", "−"], or: true, what: "Zooms in or out" },
    { keys: ["0"], what: "Shows the whole loom" },
    { keys: ["/"], what: `Searches the ${chatOr("conversation", "text")}` },
  ]);
  const write = $derived(chatOr({ group: simple ? "Chat" : "Composer", rows: [
    { keys: ["Enter"], what: "Sends the message" },
    { keys: ["Shift", "Enter"], what: "Starts a new line" },
  ] }, simple ? { group: "Text", rows: [
    { keys: [mod, "Enter"], what: "Continues the text" },
    { keys: [mod, "Z"], what: "Takes back what the model wrote last" },
    { keys: [mod === "⌘" ? "⌥" : "Alt", "Enter"], what: "Shows the alternatives of the word at the caret" },
  ] } : { group: "Composer", rows: [{ keys: [mod, "Enter"], what: "Continues the text" }] }));
  const keys = $derived<{ group: string; rows: { keys: string[]; or?: boolean; what: string }[] }[]>([
    { group: "Anywhere", rows: [
      { keys: [mod, "K"], what: "Searches everything" },
      { keys: ["Esc"], what: simple ? "Closes what is open or stops the model" : "Closes a dialog or an open steering term, stops a generation, or clears the selection" },
    ] },
    ...(simple ? [write,
      { group: "Loom", rows: loomKeys },
      { group: "Circuits", rows: [
        { keys: ["←", "→"], or: true, what: "Moves between words" },
        { keys: ["↑", "↓"], or: true, what: "Moves between layers" },
        { keys: ["+", "−"], or: true, what: "Zooms in or out" },
      ] },
      { group: "Neurons", rows: [
        { keys: ["←", "→", "↑", "↓"], or: true, what: "Moves between neurons" },
        { keys: ["Page Up", "Page Down"], or: true, what: "Moves a layer up or down" },
      ] },
    ] : [
      { group: "Units, Lens and Probes", rows: [
        { keys: ["←", "→"], or: true, what: "Moves to the previous or next token, across turns" },
        { keys: ["Home", "End"], or: true, what: "Moves to the first or last token of the turn's thinking or text" },
      ] },
      write,
      { group: "Workbench", rows: [
        { keys: [mod, "R"], what: `Generates another ${chatOr("answer", "continuation")}` },
        { keys: [mod, "E"], what: "Edits the current turn" },
        { keys: [mod, "B"], what: "Branches from the current turn" },
        { keys: [mod, "N"], what: "Opens the map navigator" },
        { keys: [mod, "D"], what: "Deletes the branch and its continuations" },
      ] },
      { group: "Loom, while it has focus", rows: loomKeys },
    ]),
  ]);

  const examples = [
    { expr: "-0.3 deceptive", what: "A light push past the default, toward honesty" },
    { expr: "0.4 warm@response", what: "Warmth only during the reply" },
    { expr: "0.5 personas%pirate", what: "The pirate point on the persona manifold" },
    { expr: "!sycophantic", what: "The sycophantic direction removed" },
    { expr: "0.3 a + 0.5 b", what: "Two directions together" },
    { expr: "0.5 L8/n344", what: "One neuron turned up" },
    { expr: "!L3/ov165", what: "One neuron silenced" },
  ];

  // The grammar as rows (name, then its forms), so it lines up without a monospace face.
  const grammar = [
    { name: "expr", forms: ["term ((\"+\" | \"-\") term)*"] },
    { name: "term", forms: ["[coeff \"*\"?] [\"!\"] selector [\"@\" trigger]"] },
    { name: "selector", forms: ["atom ((\"~\" | \"|\") atom | \"%\" position)?"] },
    { name: "position", forms: ["signed_num (\",\" signed_num)* | label"] },
    { name: "atom", forms: ["[ns \"/\"] NAME [\".\" NAME] [\":\" variant] | \"sae/\" INT"] },
    { name: "trigger", forms: ["before | after | both | thinking | response", "prompt | generated | when:<probe><op><num>"] },
    { name: "variant", forms: ["raw | sae | sae-<release>", "role-<name> | from-<source>"] },
  ];
</script>

<section class="help" aria-label="Help drawer">
  <header class="dlg-head">
    <h2>Help</h2>
    <IconButton icon="close" label="Close" onclick={closeDrawer} />
  </header>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard access for overflow content) -->
  <div class="body" role="region" aria-label="Help reference" tabindex="0">
    <section class="dw-sec" aria-labelledby="help-places">
      <span class="head" id="help-places">Where things are</span>
      <dl class="rows">
        {#each places as place (place.name)}
          <div class="row"><dt>{place.name}</dt><dd>{place.what}</dd></div>
        {/each}
        {#if !simple && manifoldFitMaxDim !== null}
          <div class="row"><dt>Browser fitting</dt><dd>Up to {manifoldFitMaxDim} dimensions.</dd></div>
        {/if}
      </dl>
    </section>

    <section class="dw-sec" aria-labelledby="help-terms">
      <span class="head" id="help-terms">Words</span>
      <dl class="rows">
        {#each terms as row (row.term)}
          <div class="row"><dt>{row.term}</dt><dd>{row.def}{#if row.topic} <About topic={row.topic} text="More" />{/if}</dd></div>
        {/each}
      </dl>
    </section>

    <div class="folds">
      <Expander bind:open={shortcutsOpen} label="Keyboard shortcuts">
        <div class="keys">
          {#each keys as group (group.group)}
            <section class="dw-sec">
              <span class="head">{group.group}</span>
              <div class="rows">
                {#each group.rows as row (row.what)}
                  <div class="row">
                    <span class="combo">{#each row.keys as key, i (i)}{#if i > 0}<span class="join">{row.or ? "/" : "+"}</span>{/if}<kbd>{key}</kbd>{/each}</span>
                    <span class="what">{row.what}</span>
                  </div>
                {/each}
              </div>
            </section>
          {/each}
        </div>
      </Expander>

      <Expander bind:open={syntaxOpen} label="Steering expressions">
        <div class="syntax">
          <section class="dw-sec">
            <span class="head">Examples</span>
            <div class="rows">
              {#each examples as row (row.expr)}
                <div class="row"><code class="expr">{row.expr}</code><span class="what">{row.what}</span></div>
              {/each}
            </div>
          </section>
          <section class="dw-sec">
            <span class="head">Grammar</span>
            <dl class="rows grammar" aria-label="Steering expression grammar">
              {#each grammar as rule (rule.name)}
                <div class="row">
                  <dt><code class="expr">{rule.name}</code></dt>
                  <dd class="forms">{#each rule.forms as form (form)}<code>{form}</code>{/each}</dd>
                </div>
              {/each}
            </dl>
          </section>
        </div>
      </Expander>
    </div>

    <p class="contact">Questions or feedback: <a class="prose-link" href={`mailto:${CONTACT_ADDRESS}`}>{CONTACT_ADDRESS}</a></p>
  </div>
</section>

<style>
  .help { display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--ink2); }
  .dlg-head { display: flex; flex: none; align-items: center; justify-content: space-between; gap: var(--s4); padding: var(--dlg-top) var(--dlg) 0; }
  .dlg-head h2 { margin: 0; color: var(--ink); font: var(--type-mark); }
  .body { display: grid; flex: 1 1 auto; grid-template-columns: minmax(0, 1fr); gap: var(--s6); align-content: start; min-height: 0; padding: var(--s5) var(--dlg) var(--dlg); overflow-y: auto; overscroll-behavior: contain; }
  .body:focus-visible { outline-offset: -2px; }

  /* A name and what it is, on one line where there is room. */
  .rows { display: grid; gap: var(--s2); margin: 0; }
  .row { display: grid; grid-template-columns: 160px minmax(0, 1fr); gap: var(--s1) var(--s4); align-items: baseline; }
  .row dt { color: var(--ink); font: var(--type-control); }
  .row dd { margin: 0; color: var(--ink2); font: var(--type-small); text-wrap: pretty; }
  .what { color: var(--ink2); font: var(--type-small); }

  .folds { display: grid; gap: var(--s2); }
  .keys, .syntax { display: grid; gap: var(--s5); padding-bottom: var(--s2); }
  .combo { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: var(--s1); }
  .join { color: var(--ink3); font: var(--type-meta); }
  kbd { display: inline-block; min-width: 24px; padding: 0 var(--s2); border-radius: var(--r-chip); background: var(--wash); color: var(--ink); font: var(--type-meta); text-align: center; }
  code { font: inherit; }
  .expr { color: var(--ink); font: var(--type-control); overflow-wrap: anywhere; }
  .forms { display: grid; gap: 2px; min-width: 0; color: var(--ink2); font: var(--type-small); overflow-wrap: anywhere; }

  .contact { color: var(--ink3); font: var(--type-meta); }

  @media (max-width: 720px) {
    .rows { gap: var(--s3); }
    .row { grid-template-columns: minmax(0, 1fr); }
    .grammar .row { grid-template-columns: 80px minmax(0, 1fr); }
  }
  /* Phones and touch screens: every target 44 px, Logprob's close and fold toggles included. */
  @media (max-width: 720px), (pointer: coarse) {
    .dlg-head :global(.icon) { width: 44px; height: 44px; }
    .folds :global(.expander > .toggle) { height: 44px; }
  }
</style>
