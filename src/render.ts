import { encodeBest, encodeQr, type Ecl, type QrMatrix } from "./qr";
import { loadLogo, resizeLogo, type Logo } from "./logo";
import { encodeIndexedPng } from "./png";

const QUIET = 2; // transparent margin, in modules
const TARGET_PX = 560; // aim for roughly this width; pixels per module adapt to the code's size
const MIN_SCALE = 4;
const MAX_SCALE = 24;

/** Largest logo diameter, as a fraction of the code's width. Stronger error correction allows a bigger logo. */
export const LOGO_FRACTION: Record<Ecl, number> = { H: 0.3, Q: 0.24, M: 0.18 };
const PAD = 0.3; // modules of clear space kept around the logo
/** Share of each block's correctable codewords the logo may use; the rest is headroom for print and camera noise. */
const ERROR_BUDGET = 0.6;

export interface RenderOptions {
  /** Multiplies the logo size. Only used by tests to probe error-correction headroom. */
  logoScale?: number;
  /** Force an error-correction level instead of picking the strongest that fits. Tests only. */
  ecl?: Ecl;
}

/** Distance (module units) from the code's centre to the nearest point of module (mx, my). */
function distanceToModule(size: number, mx: number, my: number): number {
  const c = size / 2;
  return Math.hypot(Math.max(Math.abs(mx + 0.5 - c) - 0.5, 0), Math.max(Math.abs(my + 0.5 - c) - 0.5, 0));
}

/** True if wiping the modules under a logo of radius `r` stays within the error budget of every block. */
function withinBudget(qr: QrMatrix, r: number): boolean {
  const { size, modules, codewordOf, blockOf, maxErrorsPerBlock } = qr;
  const hit = new Uint8Array(blockOf.length);
  const perBlock = new Uint16Array(Math.max(...blockOf) + 1);
  const allowed = Math.floor(maxErrorsPerBlock * ERROR_BUDGET);
  for (let my = 0; my < size; my++) {
    for (let mx = 0; mx < size; mx++) {
      const i = my * size + mx;
      const cw = codewordOf[i];
      if (cw < 0 || hit[cw]) continue;
      const dist = distanceToModule(size, mx, my);
      // Worst case: a scanner reads the logo's own dark/light pixels, so any module the logo touches
      // may come out wrong. In the clear margin around it, only a dark module turning light is an error.
      const bad = dist < r || (dist < r + PAD && modules[i] === 1);
      if (!bad) continue;
      hit[cw] = 1;
      if (++perBlock[blockOf[cw]] > allowed) return false;
    }
  }
  return true;
}

/**
 * Chooses the logo radius (in modules): as big as the level allows, kept clear of the timing
 * patterns (row/column 6), and shrunk until the damage it does is safely correctable.
 */
export function planLogo(qr: QrMatrix, logoScale = 1): number {
  const c = qr.size / 2;
  let r = Math.min((LOGO_FRACTION[qr.ecl] * logoScale * qr.size) / 2, c - 7 - PAD - 0.01);
  while (r > 0 && !withinBudget(qr, r)) r *= 0.96;
  return Math.max(r, 0);
}

/** Wipes the modules under the logo, in place. */
function clearForLogo(qr: QrMatrix, r: number): void {
  const { size, modules } = qr;
  for (let my = 0; my < size; my++) {
    for (let mx = 0; mx < size; mx++) {
      if (distanceToModule(size, mx, my) < r + PAD) modules[my * size + mx] = 0;
    }
  }
}

// A logo of a given diameter always comes out the same, so keep recent ones around (per isolate).
const resized = new Map<number, Uint8Array>();
function logoAt(logo: Logo, d: number): Uint8Array {
  let img = resized.get(d);
  if (!img) {
    img = resizeLogo(logo, d);
    if (resized.size >= 24) resized.delete(resized.keys().next().value as number);
    resized.set(d, img);
  }
  return img;
}

export async function renderQrPng(text: string, options: RenderOptions = {}): Promise<Uint8Array<ArrayBuffer>> {
  const qr = options.ecl ? encodeQr(text, options.ecl) : encodeBest(text);
  const { size, modules } = qr;
  const logo = await loadLogo();
  const r = planLogo(qr, options.logoScale ?? 1);
  clearForLogo(qr, r);

  const total = size + QUIET * 2;
  const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.floor(TARGET_PX / total)));
  const dim = total * scale;

  // Output palette = the logo's palette plus one extra opaque-black entry for the modules.
  const BLACK = logo.count;
  const TRANSPARENT = 0;
  const palette = new Uint8Array((logo.count + 1) * 4);
  palette.set(logo.palette);
  palette.set([0, 0, 0, 255], logo.count * 4);

  const px = new Uint8Array(dim * dim).fill(TRANSPARENT);
  for (let my = 0; my < size; my++) {
    const rowStart = (my + QUIET) * scale * dim;
    for (let mx = 0; mx < size; mx++) {
      if (!modules[my * size + mx]) continue;
      const x0 = (mx + QUIET) * scale;
      px.fill(BLACK, rowStart + x0, rowStart + x0 + scale);
    }
    for (let k = 1; k < scale; k++) px.copyWithin(rowStart + k * dim, rowStart, rowStart + dim);
  }

  // Logo, centred on the code. Only its visible pixels are written; everything under it was cleared.
  const d = Math.round(2 * r * scale);
  const small = logoAt(logo, d);
  const left = Math.round(dim / 2 - d / 2);
  const top = left;
  for (let y = 0; y < d; y++) {
    for (let x = 0; x < d; x++) {
      const idx = small[y * d + x];
      if (idx !== TRANSPARENT) px[(top + y) * dim + left + x] = idx;
    }
  }

  return encodeIndexedPng(dim, dim, px, palette);
}
