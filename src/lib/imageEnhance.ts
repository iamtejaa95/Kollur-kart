/**
 * Pure image resolution planning & pixel enhancement helpers for crisp,
 * sharp catalog product thumbnails without blurry downscaling.
 */

export interface TargetImageDimensions {
  width: number;
  height: number;
}

export interface RgbaBufferLike {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * Computes crisp exact target pixel dimensions while preserving aspect ratio.
 * Never drops the long edge below `minLongEdge` unless the source image itself is smaller,
 * preventing soft/blurry catalog thumbnails caused by aggressive resizing.
 */
export function computeSharpDimensions(
  srcWidth: number,
  srcHeight: number,
  maxLongEdge: number,
  minLongEdge = 640
): TargetImageDimensions {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const longEdge = Math.max(safeW, safeH);
  const clampedTarget = Math.max(
    Math.min(longEdge, Math.max(240, Math.round(minLongEdge))),
    Math.round(maxLongEdge)
  );
  const scale = Math.min(1, clampedTarget / longEdge);
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

/**
 * Computes an adaptive step ladder of pixel dimensions for size-targeted encoding,
 * strictly enforcing `minLongEdge` so catalog product images remain razor sharp.
 */
export function buildDimensionLadder(
  maxDim: number,
  minLongEdge: number
): number[] {
  const top = Math.max(240, Math.round(maxDim));
  const floor = Math.min(top, Math.max(240, Math.round(minLongEdge)));
  const raw = [top, Math.round(top * 0.9), Math.round(top * 0.8), floor];
  const out: number[] = [];
  for (const val of raw) {
    const clamped = Math.max(floor, val);
    if (!out.includes(clamped)) out.push(clamped);
  }
  return out;
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
}

/**
 * Gentle automatic product-photo clarity pass (runs in-memory on RGBA pixels):
 * 1) Mild percentile-based auto-levels/contrast stretch (removes flat/hazy phone lighting)
 * 2) Subtle saturation lift (+8%) for vivid produce & packaging
 * 3) Crisp 3x3 unsharp-mask convolution kernel (restores micro-edge sharpness after resize)
 */
export function enhanceProductPixels(
  buf: RgbaBufferLike,
  options: { sharpenAmount?: number; saturationBoost?: number; maxStretchGain?: number } = {}
): Uint8ClampedArray {
  const { width, height, data } = buf;
  const totalPixels = width * height;
  if (totalPixels === 0 || data.length < totalPixels * 4) {
    return new Uint8ClampedArray(data);
  }

  const sharpenAmount = Math.max(0, Math.min(0.65, options.sharpenAmount ?? 0.34));
  const saturationBoost = Math.max(1, Math.min(1.22, options.saturationBoost ?? 1.07));
  const maxGain = Math.max(1, Math.min(1.38, options.maxStretchGain ?? 1.24));

  // Build luminance histogram for gentle auto-contrast (1.5% -> 98.5% window)
  const hist = new Uint32Array(256);
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const lum = Math.min(255, Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]));
    hist[lum] += 1;
  }

  const lowTarget = Math.floor(totalPixels * 0.015);
  const highTarget = Math.floor(totalPixels * 0.985);
  let cumulative = 0;
  let low = 0;
  let high = 255;
  for (let v = 0; v < 256; v++) {
    cumulative += hist[v];
    if (cumulative >= lowTarget) {
      low = v;
      break;
    }
  }
  cumulative = 0;
  for (let v = 0; v < 256; v++) {
    cumulative += hist[v];
    if (cumulative >= highTarget) {
      high = v;
      break;
    }
  }

  const span = Math.max(32, high - low);
  const stretchGain = Math.min(maxGain, Math.max(1, 240 / span));
  const blend = 0.55; // Keep natural skin/wood/cream tones without harsh clipping

  // Step 1 + 2: Gentle auto-levels & micro-saturation boost
  const balanced = new Uint8ClampedArray(data.length);
  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const r0 = data[idx];
    const g0 = data[idx + 1];
    const b0 = data[idx + 2];

    const rStretched = (r0 - low) * stretchGain;
    const gStretched = (g0 - low) * stretchGain;
    const bStretched = (b0 - low) * stretchGain;

    let r = r0 + (rStretched - r0) * blend;
    let g = g0 + (gStretched - g0) * blend;
    let b = b0 + (bStretched - b0) * blend;

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    r = lum + (r - lum) * saturationBoost;
    g = lum + (g - lum) * saturationBoost;
    b = lum + (b - lum) * saturationBoost;

    balanced[idx] = clampByte(r);
    balanced[idx + 1] = clampByte(g);
    balanced[idx + 2] = clampByte(b);
    balanced[idx + 3] = data[idx + 3];
  }

  if (sharpenAmount <= 0 || width < 3 || height < 3) {
    return balanced;
  }

  // Step 3: Light 3x3 unsharp kernel (center = 1 + 4*a, cardinal neighbors = -a)
  const out = new Uint8ClampedArray(balanced);
  const centerWeight = 1 + 4 * sharpenAmount;
  for (let y = 1; y < height - 1; y++) {
    const rowOff = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = (rowOff + x) * 4;
      const up = idx - width * 4;
      const down = idx + width * 4;
      const left = idx - 4;
      const right = idx + 4;

      for (let c = 0; c < 3; c++) {
        const val =
          balanced[idx + c] * centerWeight -
          (balanced[up + c] + balanced[down + c] + balanced[left + c] + balanced[right + c]) * sharpenAmount;
        out[idx + c] = clampByte(val);
      }
    }
  }

  return out;
}
