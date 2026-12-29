// How much of the page's foot a phone's own keyboard lies over. The page stays as high as it was under it, so what has to
// be at hand while someone writes is moved up by that much.
class Keyboard {
  covers = $state(0);
  private users = 0;
  private off: (() => void) | null = null;
  /** While something on the page asks. */
  watch(): () => void {
    this.users += 1;
    const port = typeof window === "undefined" ? null : window.visualViewport;
    if (!this.off && port) {
      // (A page that is pinched larger is not one with a keyboard over it.)
      const look = () => { const by = port.scale > 1.02 ? 0 : Math.round(innerHeight - port.height - port.offsetTop); this.covers = by > 90 ? by : 0; };
      port.addEventListener("resize", look);
      port.addEventListener("scroll", look);
      look();
      this.off = () => { port.removeEventListener("resize", look); port.removeEventListener("scroll", look); this.covers = 0; };
    }
    return () => { this.users -= 1; if (!this.users) { this.off?.(); this.off = null; } };
  }
}
export const keyboard = new Keyboard();
