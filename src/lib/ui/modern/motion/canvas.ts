// A canvas over a drawing: sized to its box, with its color taken from the style sheet.

/** Sharper than this costs more than it shows. */
const TOP_SCALE = 2;
const SPRITE_PX = 64;

/** Sizes the canvas and returns its context, scaled so that drawing is in CSS pixels. */
export function fit(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const scale = Math.min(TOP_SCALE, devicePixelRatio);
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const c = canvas.getContext('2d')!;
  c.scale(scale, scale);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.strokeStyle = c.fillStyle = getComputedStyle(canvas).color;
  return c;
}

/**
 * Keeps track of the part of a canvas that has been drawn on, to wipe no more than that. Without a graphics
 * card the page under a canvas is painted again wherever the canvas has changed.
 */
export function inked(c: CanvasRenderingContext2D): { wipe(): void; cover(spots: readonly { x: number; y: number }[], reach: number): void } {
  let box: [number, number, number, number] | null = null;
  return {
    wipe() {
      if (box) c.clearRect(...box);
      box = null;
    },
    cover(spots, reach) {
      const xs = spots.map((q) => q.x);
      const ys = spots.map((q) => q.y);
      const x = Math.floor(Math.min(...xs) - reach);
      const y = Math.floor(Math.min(...ys) - reach);
      box = [x, y, Math.ceil(Math.max(...xs) + reach) - x, Math.ceil(Math.max(...ys) + reach) - y];
    },
  };
}

/** A soft round light in the context's color, drawn once and stamped from then on. */
export function lightSprite(c: CanvasRenderingContext2D): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = SPRITE_PX;
  const s = sprite.getContext('2d')!;
  const r = SPRITE_PX / 2;
  const fade = s.createRadialGradient(r, r, 0, r, r, r);
  fade.addColorStop(0, 'black');
  fade.addColorStop(0.25, 'rgb(0 0 0 / 0.45)');
  fade.addColorStop(1, 'transparent');
  s.fillStyle = fade;
  s.fillRect(0, 0, SPRITE_PX, SPRITE_PX);
  s.globalCompositeOperation = 'source-in';
  s.fillStyle = c.fillStyle;
  s.fillRect(0, 0, SPRITE_PX, SPRITE_PX);
  return sprite;
}

export function stamp(c: CanvasRenderingContext2D, sprite: HTMLCanvasElement, x: number, y: number, radius: number, alpha: number): void {
  c.globalAlpha = alpha;
  c.drawImage(sprite, x - radius, y - radius, 2 * radius, 2 * radius);
  c.globalAlpha = 1;
}
