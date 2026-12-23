export interface StudioImageResult {
  dataUrl: string;
  originalDataUrl: string;
  width: number;
  height: number;
  removedBgPct: number;
}

function readFileAsImage(file: File): Promise<{ img: HTMLImageElement; originalDataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read selected image file'));
    reader.onload = () => {
      const originalDataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => resolve({ img, originalDataUrl });
      img.onerror = () => reject(new Error('Unsupported or corrupted image file'));
      img.src = originalDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image for studio enhancement'));
    img.src = src;
  });
}

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

/**
 * Client-side studio background remover + color/vibrance enhancer.
 * 1) Samples perimeter pixels to detect background color(s) (works great on walls, tables, countertops, packaging).
 * 2) Runs border-seeded color-distance flood fill so interior product whites/highlights stay intact.
 * 3) Softens perimeter alpha edges and enhances subject contrast + saturation gently.
 * 4) Composites onto a clean neutral warm studio backdrop with subtle soft drop-shadow.
 */
export async function processProductStudioImage(
  source: File | string,
  options?: {
    sensitivity?: number; // 18..68, default 38
    enhanceColors?: boolean;
    backdropStyle?: 'warm_stone' | 'pure_ivory' | 'soft_sage';
  }
): Promise<StudioImageResult> {
  const sensitivity = Math.max(16, Math.min(72, options?.sensitivity ?? 38));
  const enhanceColors = options?.enhanceColors ?? true;
  const backdropStyle = options?.backdropStyle ?? 'warm_stone';

  let img: HTMLImageElement;
  let originalDataUrl = '';
  if (typeof source === 'string') {
    originalDataUrl = source;
    img = await loadImageFromSrc(source);
  } else {
    const loaded = await readFileAsImage(source);
    img = loaded.img;
    originalDataUrl = loaded.originalDataUrl;
  }

  const maxWorkDim = 480;
  const scale = Math.min(1, maxWorkDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(64, Math.round((img.naturalWidth || 320) * scale));
  const h = Math.max(64, Math.round((img.naturalHeight || 320) * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!workCtx) {
    throw new Error('Canvas 2D context unavailable');
  }
  workCtx.drawImage(img, 0, 0, w, h);

  const imgData = workCtx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const totalPixels = w * h;

  // Sample corners + edge midpoints for representative background tones
  const sampleCoords: Array<[number, number]> = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
    [Math.floor(w * 0.5), 2],
    [Math.floor(w * 0.5), h - 3],
    [2, Math.floor(h * 0.5)],
    [w - 3, Math.floor(h * 0.5)],
  ];
  const seeds = sampleCoords.map(([x, y]) => {
    const idx = (y * w + x) * 4;
    return [data[idx], data[idx + 1], data[idx + 2]] as const;
  });

  const colorDistToBg = (idx: number): number => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    let best = 999;
    for (let s = 0; s < seeds.length; s += 1) {
      const dr = r - seeds[s][0];
      const dg = g - seeds[s][1];
      const db = b - seeds[s][2];
      const d = Math.sqrt(dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11);
      if (d < best) best = d;
    }
    return best;
  };

  // BFS flood fill from all border pixels so closed interior highlights are protected
  const visited = new Uint8Array(totalPixels);
  const bgMask = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const pos = y * w + x;
    if (visited[pos]) return;
    const dist = colorDistToBg(pos * 4);
    if (dist <= sensitivity * 1.12) {
      visited[pos] = 1;
      bgMask[pos] = 1;
      queue[tail++] = pos;
    }
  };

  for (let x = 0; x < w; x += 1) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 0; y < h; y += 1) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  let bgCount = tail;
  while (head < tail) {
    const pos = queue[head++];
    const x = pos % w;
    const y = (pos - x) / w;
    const baseIdx = pos * 4;
    const br = data[baseIdx];
    const bg = data[baseIdx + 1];
    const bb = data[baseIdx + 2];

    const neighbors = [
      x > 0 ? pos - 1 : -1,
      x + 1 < w ? pos + 1 : -1,
      y > 0 ? pos - w : -1,
      y + 1 < h ? pos + w : -1,
    ];
    for (let n = 0; n < 4; n += 1) {
      const np = neighbors[n];
      if (np < 0 || visited[np]) continue;
      visited[np] = 1;
      const nIdx = np * 4;
      const distSeed = colorDistToBg(nIdx);
      const localDr = data[nIdx] - br;
      const localDg = data[nIdx + 1] - bg;
      const localDb = data[nIdx + 2] - bb;
      const localDist = Math.sqrt(localDr * localDr + localDg * localDg + localDb * localDb);

      if (distSeed <= sensitivity || (distSeed <= sensitivity * 1.35 && localDist <= 18)) {
        bgMask[np] = 1;
        bgCount += 1;
        queue[tail++] = np;
      }
    }
  }

  // Feather edges + enhance foreground color vibrance & crispness
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const pos = y * w + x;
      const idx = pos * 4;
      if (bgMask[pos]) {
        data[idx + 3] = 0;
        continue;
      }

      // Check 4-neighbors to feather edge halo
      let bgNeighbors = 0;
      if (x > 0 && bgMask[pos - 1]) bgNeighbors += 1;
      if (x + 1 < w && bgMask[pos + 1]) bgNeighbors += 1;
      if (y > 0 && bgMask[pos - w]) bgNeighbors += 1;
      if (y + 1 < h && bgMask[pos + w]) bgNeighbors += 1;
      if (bgNeighbors > 0) {
        data[idx + 3] = bgNeighbors >= 2 ? 120 : 200;
      }

      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (enhanceColors) {
        let r = data[idx];
        let g = data[idx + 1];
        let b = data[idx + 2];
        // Subtle S-curve contrast (+8%) + natural vibrance boost (+18% chroma)
        r = (r - 128) * 1.08 + 131;
        g = (g - 128) * 1.08 + 131;
        b = (b - 128) * 1.08 + 131;
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        r = luma + (r - luma) * 1.18;
        g = luma + (g - luma) * 1.18;
        b = luma + (b - luma) * 1.18;
        data[idx] = clampByte(r);
        data[idx + 1] = clampByte(g);
        data[idx + 2] = clampByte(b);
      }
    }
  }

  workCtx.putImageData(imgData, 0, 0);

  // If foreground box collapsed (e.g., all background matched), fall back to full image
  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = w - 1;
    maxY = h - 1;
  }

  const outW = 600;
  const outH = 450; // 4:3 product frame
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('Canvas 2D output context unavailable');
  }

  // Paint clean studio backdrop
  const palette =
    backdropStyle === 'pure_ivory'
      ? { inner: '#FFFFFF', outer: '#F4EFE7', shadow: 'rgba(42, 34, 24, 0.12)' }
      : backdropStyle === 'soft_sage'
        ? { inner: '#F7FAF7', outer: '#E5EFE8', shadow: 'rgba(26, 67, 45, 0.13)' }
        : { inner: '#FBF8F3', outer: '#EDE4D6', shadow: 'rgba(44, 34, 23, 0.14)' };

  const bgGrad = outCtx.createRadialGradient(outW * 0.5, outH * 0.42, 40, outW * 0.5, outH * 0.5, outW * 0.7);
  bgGrad.addColorStop(0, palette.inner);
  bgGrad.addColorStop(1, palette.outer);
  outCtx.fillStyle = bgGrad;
  outCtx.fillRect(0, 0, outW, outH);

  // Fit extracted subject cleanly with generous studio breathing room
  const cropW = Math.max(1, maxX - minX + 1);
  const cropH = Math.max(1, maxY - minY + 1);
  const pad = 42;
  const fitScale = Math.min((outW - pad * 2) / cropW, (outH - pad * 2) / cropH);
  const drawW = Math.round(cropW * fitScale);
  const drawH = Math.round(cropH * fitScale);
  const drawX = Math.round((outW - drawW) / 2);
  const drawY = Math.round((outH - drawH) / 2);

  // Subtle grounded contact shadow beneath centered subject
  outCtx.save();
  outCtx.fillStyle = palette.shadow;
  outCtx.filter = 'blur(12px)';
  outCtx.beginPath();
  outCtx.ellipse(outW / 2, drawY + drawH - 8, Math.max(40, drawW * 0.36), 14, 0, 0, Math.PI * 2);
  outCtx.fill();
  outCtx.restore();

  outCtx.drawImage(workCanvas, minX, minY, cropW, cropH, drawX, drawY, drawW, drawH);

  // Prefer crisp WebP when supported, fallback cleanly to JPEG
  let dataUrl = outCanvas.toDataURL('image/webp', 0.86);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = outCanvas.toDataURL('image/jpeg', 0.86);
  }

  return {
    dataUrl,
    originalDataUrl,
    width: outW,
    height: outH,
    removedBgPct: Math.round((bgCount / Math.max(1, totalPixels)) * 100),
  };
}
