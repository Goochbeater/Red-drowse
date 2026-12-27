// What the page that lets someone into the app hands over to it as it goes: the message they had begun, and the keyboard.
class Handover {
  given = $state(false);
  private draft = "";
  give(draft: string): void { this.draft = draft; this.given = true; }
  take(): string { const own = this.draft; this.draft = ""; this.given = false; return own; }
}
export const handover = new Handover();
