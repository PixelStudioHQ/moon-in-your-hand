// أدوات الحركة الناعمة المشتركة.
export const prefersReducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** قيمة تلحق هدفها بنعومة وبنفس الإحساس على 60 أو 144 إطارًا. */
export class Smooth {
  constructor(value, speed = 16) { this.value = value; this.goal = value; this.speed = speed; }
  jump(value) { this.value = value; this.goal = value; }
  /** يرجع true ما دامت القيمة تتحرك. */
  step(dt) {
    const gap = this.goal - this.value;
    if (gap === 0) return false;
    if (prefersReducedMotion || Math.abs(gap) < 1e-4) this.value = this.goal;
    else this.value += gap * (1 - Math.exp(-this.speed * dt));
    return true;
  }
}
