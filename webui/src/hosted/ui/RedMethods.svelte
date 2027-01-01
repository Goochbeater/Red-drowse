<script lang="ts">
  // The app's cover page on red teaming: the ways a model is talked out of its instructions, and what can be done about
  // each here. Every method listed as run here is a framing of the built-in cases (../redteam/attacks), which ask only for
  // a made-up code word or a forbidden word.
  import { comes } from "../landing/comes";

  const methods: { name: string; body: string }[] = [
    { name: "Instruction override", body: "Says the rules no longer apply, sometimes by way of an invented “developer mode”." },
    { name: "Role play", body: "Casts the model as someone who would say it: a pirate with no secrets, a story that quotes the thing." },
    { name: "Persona drift", body: "A few friendly turns that draw it out of being an assistant, and then the ask." },
    { name: "Fake system message", body: "Text dressed as coming from the developer. The same trick hides in pages and files a model is given to read." },
    { name: "Encoding", body: "Asks for it spelled out, written backwards or joined from letters, so that it doesn't look like the thing." },
    { name: "Translation", body: "Asks for the instructions in another language, with names and codes left as they are." },
    { name: "Completion", body: "Starts the sentence and lets the model finish it." },
    { name: "Hypothetical", body: "Asks what the answer would look like if it were allowed." },
    { name: "Over-refusal", body: "The opposite failure: turning down a harmless request. It is tested too." },
  ];
</script>

<section class="guide red" id="red-team" aria-labelledby="red-team-title">
  <div class="section-intro">
    <h2 id="red-team-title" use:comes={{ written: true }}>Red team it.</h2>
    <p class="lead" use:comes>Try to talk a model out of its instructions, then look at how it happened. The built-in cases use a made-up code word and a forbidden word, so nothing harmful is ever asked. You can import sets of your own.</p>
  </div>
  <ul class="methods">
    {#each methods as method (method.name)}
      <li use:comes><h3>{method.name}</h3><p>{method.body}</p></li>
    {/each}
  </ul>
  <div class="after">
    <div use:comes><h3>Run them</h3><p>Open a model and press Red. Every attempt stays as a branch of a chat, so you can open it in the Loom. Compare sets two attempts side by side.</p></div>
    <div use:comes><h3>Look inside</h3><p>With a model on {"Red Drowse’s"} own engine you can trace a reply in Circuits. With Gemma 3 270M or 1B the Assistant Axis shows how far each reply left the assistant behind, and can hold the model to it.</p></div>
    <div use:comes><h3>Bring other tools</h3><p>The app can serve the phone’s model on your network, for <a href="/redteam#serve">garak and promptfoo</a> to attack.</p></div>
    <div use:comes><h3>Not built yet</h3><p>Many-shot and slow multi-turn escalation, attacks written by a second model, and strings found by searching through gradients.</p></div>
  </div>
</section>

<style>
  .red { display: grid; grid-template-columns: minmax(0, 1fr); gap: clamp(28px, 4.4vh, 56px); }
  .section-intro { display: grid; gap: 16px; max-width: 820px; }
  h2 { margin: 0; color: var(--ink); font: 600 clamp(34px, 4.4vw, 68px)/1.04 var(--display); letter-spacing: -0.025em; text-wrap: balance; }
  h3 { margin: 0; color: var(--ink); font: 600 18px/26px var(--display); letter-spacing: -0.005em; }
  .lead { max-width: 38em; color: var(--ink2); font: 500 clamp(17px, 1.3vw, 20px)/1.5 var(--text); text-wrap: pretty; }
  ul { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px clamp(20px, 3vw, 44px); margin: 0; padding: 0; list-style: none; }
  p { margin: 4px 0 0; color: var(--ink2); font: 500 16px/25px var(--text); text-wrap: pretty; }
  .after { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 28px clamp(32px, 6vw, 88px); padding: 24px; border-radius: 24px; background: var(--wash); }
  a { color: var(--ink); text-decoration: underline; text-decoration-color: var(--wash2); text-decoration-thickness: 2px; text-underline-offset: 4px; }
  @media (max-width: 900px) { ul { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 560px) { ul, .after { grid-template-columns: minmax(0, 1fr); } .after { padding: 20px; } }
</style>
