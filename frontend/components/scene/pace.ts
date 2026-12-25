/** Below this rate for three seconds the picture gets simpler. */
const LOW_FPS = 38;
/** A frame that keeps the browser busy for longer than this, in ms, is followed by a rest of the same length. */
const LONG_FRAME = 100;
const LONGEST_REST = 2000;

/**
 * Timing of the 3D view, in milliseconds. It measures the frame rate, says when the quality should drop, and leaves
 * the rest of the page time to respond when one frame takes long, as it does without a graphics card.
 */
export class Pace {
  fps = 0;
  private frames = 0;
  private since = 0;
  private low = 0;
  private last = -Infinity;
  private cost = 0;
  private until = 0;

  /** Time left until the next frame may be drawn. Zero means now. */
  wait(now: number): number {
    return Math.max(0, this.until - now);
  }

  /** Call when a frame is drawn. True when the frame rate has been low for three seconds. */
  drawn(now: number): boolean {
    // The view is only drawn when something changes, so a gap is a pause unless the last frame itself took that long.
    const paused = now - this.last > Math.max(250, 4 * this.cost);
    this.last = now;
    if (paused) {
      this.frames = 0;
      this.since = now;
      this.low = 0;
      return false;
    }
    this.frames++;
    const span = now - this.since;
    if (span <= 1000) return false;
    this.fps = Math.round((this.frames * 1000) / span);
    this.low = this.fps < LOW_FPS ? this.low + 1 : 0;
    this.frames = 0;
    this.since = now;
    if (this.low < 3) return false;
    this.low = 0;
    return true;
  }

  /** Call when the browser is ready for the frame after the one just drawn. */
  ready(now: number) {
    this.cost = now - this.last;
    this.until = this.cost > LONG_FRAME ? now + Math.min(this.cost, LONGEST_REST) : 0;
  }
}
