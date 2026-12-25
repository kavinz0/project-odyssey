/**
 * What the rest of the interface may ask of the 3D view. This file does not import three.js, so a page without a
 * viewport never downloads it.
 */
export const bridge = {
  /** Renders now and returns the picture, scaled down to `width` pixels if it is larger. Null while no 3D view is running. */
  capture: null as null | ((type?: string, width?: number) => string),
  fps: 0,
  /** Frames drawn since start-up. */
  frames: 0,
};
