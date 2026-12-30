// A page that goes along with what is written on it: only as far as the last word needs, and no longer once someone has
// scrolled up to read.
import { Soft, reducedMotion } from "@stdlogits/logprob";
import { sheet } from "../ink/change";

export class Follow {
  /** Someone is reading further up. */
  away = false;
  private frame = 0;
  private before = 0;
  private to = 0;
  private readonly spring = new Soft([0], 0.24);
  /** `below`: how far the last word is under where it can be read, px. */
  constructor(private readonly el: () => HTMLElement | undefined, private readonly below: () => number, private readonly onaway: (away: boolean) => void) {}
  private turn(away: boolean): void { if (away !== this.away) { this.away = away; this.onaway(away); } }
  private end(el: HTMLElement): number { return Math.max(0, el.scrollHeight - el.clientHeight); }

  glide(aim: number): void {
    const el = this.el();
    if (!el) return;
    this.to = Math.max(0, Math.min(this.end(el), aim));
    if (reducedMotion()) { el.scrollTop = this.to; return; }
    if (this.frame) return;
    this.spring.snap([el.scrollTop]);
    this.before = performance.now();
    const step = (now: number) => {
      this.frame = 0;
      const own = this.el();
      if (this.away || !own) return;
      this.to = Math.min(this.end(own), this.to);
      this.spring.aim([this.to]);
      const moving = this.spring.step(Math.min(0.05, Math.max(0.001, (now - this.before) / 1000)));
      this.before = now;
      own.scrollTop = this.spring.at[0];
      if (moving && Math.abs(this.to - own.scrollTop) > 0.75) this.frame = requestAnimationFrame(step); else own.scrollTop = this.to;
      sheet.moved(now);
    };
    this.frame = requestAnimationFrame(step);
  }
  /** To the last word, if it is out of sight. */
  on(): void {
    const el = this.el();
    if (this.away || !el) return;
    const by = this.below();
    if (by > 0) this.glide(Math.max(this.to, el.scrollTop) + (this.frame ? Math.max(0, by - (this.to - el.scrollTop)) : by));
    else if (!this.frame) this.to = el.scrollTop;
  }
  back(): void { this.turn(false); this.on(); }
  up(): void { this.turn(true); this.stop(); }
  scrolled(): void {
    if (this.frame) return;
    const by = this.below();
    if (by <= 24) this.turn(false); else if (by > 96) this.turn(true);
  }
  /** (Also where someone scrolls: the last of the page's own way is not gone against their hand.) */
  stop(): void { if (!this.frame) return; cancelAnimationFrame(this.frame); this.frame = 0; this.to = this.el()?.scrollTop ?? 0; }
}
