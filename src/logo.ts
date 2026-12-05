import { LOGO_PALETTE, LOGO_PIXELS, LOGO_SIZE } from "./logo-data";

/**
 * The logo ships as a small palette-indexed master image (see scripts/build-logo.py).
 * Per request it is area-averaged down to the exact size a QR code needs, then
 * snapped back to that same palette so the output PNG can stay palette-based.
 */

export interface Logo {
  /** RGBA, 4 bytes per palette entry. Entry 0 is fully transparent. */
  palette: Uint8Array;
  count: number;
  pixels: Uint8Array; // LOGO_SIZE * LOGO_SIZE palette indices
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let cached: Logo | null = null;

/** Decodes the embedded logo. Only the finished result is cached, never a pending promise. */
export async function loadLogo(): Promise<Logo> {
  if (cached) return cached;
  const compressed = fromBase64(LOGO_PIXELS);
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate"));
  const pixels = new Uint8Array(await new Response(stream).arrayBuffer());
  const palette = fromBase64(LOGO_PALETTE);
  cached = { palette, count: palette.length / 4, pixels };
  return cached;
}

/**
 * Returns a `d` x `d` image of palette indices (entry 0 = transparent).
 * Uses premultiplied-alpha box filtering, then picks the nearest palette entry.
 */
export function resizeLogo(logo: Logo, d: number): Uint8Array {
  const { palette, count, pixels } = logo;
  const n = LOGO_SIZE;
  const f = n / d;
  const out = new Uint8Array(d * d);

  // Premultiplied palette, so blending is a plain weighted sum.
  const pre = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const a = palette[i * 4 + 3] / 255;
    pre[i * 4] = palette[i * 4] * a;
    pre[i * 4 + 1] = palette[i * 4 + 1] * a;
    pre[i * 4 + 2] = palette[i * 4 + 2] * a;
    pre[i * 4 + 3] = a * 255;
  }

  // Nearest-entry lookups, memoised on a 4-bit-per-channel key of the blended colour.
  const memo = new Int16Array(1 << 16).fill(-1);
  const nearest = (r: number, g: number, b: number, a: number): number => {
    const key = ((r >> 4) << 12) | ((g >> 4) << 8) | ((b >> 4) << 4) | (a >> 4);
    const hit = memo[key];
    if (hit >= 0) return hit;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < count; i++) {
      const dr = pre[i * 4] - r;
      const dg = pre[i * 4 + 1] - g;
      const db = pre[i * 4 + 2] - b;
      const da = pre[i * 4 + 3] - a;
      const dist = dr * dr + dg * dg + db * db + da * da;
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    memo[key] = best;
    return best;
  };

  for (let ty = 0; ty < d; ty++) {
    const sy0 = ty * f;
    const sy1 = sy0 + f;
    for (let tx = 0; tx < d; tx++) {
      const sx0 = tx * f;
      const sx1 = sx0 + f;
      let r = 0, g = 0, b = 0, a = 0, wsum = 0;
      for (let iy = Math.floor(sy0); iy < Math.ceil(sy1) && iy < n; iy++) {
        const wy = Math.min(iy + 1, sy1) - Math.max(iy, sy0);
        for (let ix = Math.floor(sx0); ix < Math.ceil(sx1) && ix < n; ix++) {
          const w = wy * (Math.min(ix + 1, sx1) - Math.max(ix, sx0));
          const p = pixels[iy * n + ix] * 4;
          r += w * pre[p];
          g += w * pre[p + 1];
          b += w * pre[p + 2];
          a += w * pre[p + 3];
          wsum += w;
        }
      }
      const inv = 1 / wsum;
      out[ty * d + tx] = nearest(r * inv, g * inv, b * inv, a * inv);
    }
  }
  return out;
}
