import { getAuthToken, resolveApiUrl } from './api';
import {
  buildDimensionLadder,
  computeSharpDimensions,
  enhanceProductPixels,
} from './imageEnhance';

export interface CompressImageOptions {
  /** Maximum width or height in pixels. Defaults to 800px for crisp catalog thumbnails. */
  maxDim?: number;
  /** Minimum long-edge floor in pixels during compression (prevents blurry downscaling). */
  minDim?: number;
  /** Target encoding quality between 0.4 and 0.95. Defaults to 0.84. */
  quality?: number;
  /** Target compressed payload size in bytes (~95 KB default for sharp catalog photos). */
  targetMaxBytes?: number;
  /** Applies gentle auto-contrast, subtle vibrance, and crisp 3x3 unsharp mask after resize. */
  enhance?: boolean;
}

export interface UploadImageOptions extends CompressImageOptions {
  folder?: 'products' | 'proofs';
}

const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024;
const DEFAULT_PRODUCT_TARGET_BYTES = 95 * 1024;
const DEFAULT_PROOF_TARGET_BYTES = 65 * 1024;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to load the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported image format. Please choose a JPG, PNG, or WebP photo.'));
    img.src = src;
  });
}

function approxDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64Len = commaIdx >= 0 ? dataUrl.length - commaIdx - 1 : dataUrl.length;
  return Math.floor((b64Len * 3) / 4);
}

/**
 * Automatically enhances clarity/sharpness (for catalog product photos) and
 * compresses photos to crisp exact pixel targets as compact WebP (or JPEG fallback).
 */
export async function compressImageFile(
  file: File,
  options: CompressImageOptions = {}
): Promise<string> {
  if (!file || !file.type || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Image is too large (max 15 MB). Please pick a smaller photo.');
  }

  const maxDim = Math.max(240, Math.min(1200, Math.round(options.maxDim ?? 800)));
  const minDim = Math.max(240, Math.min(maxDim, Math.round(options.minDim ?? 640)));
  const initialQuality = Math.max(0.45, Math.min(0.95, options.quality ?? 0.84));
  const targetMaxBytes = Math.max(
    24 * 1024,
    options.targetMaxBytes ?? DEFAULT_PRODUCT_TARGET_BYTES
  );
  const shouldEnhance = options.enhance !== false;

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const srcW = img.naturalWidth || img.width || 1;
  const srcH = img.naturalHeight || img.height || 1;

  const renderAtScale = (dimLimit: number) => {
    const { width: targetW, height: targetH } = computeSharpDimensions(
      srcW,
      srcH,
      dimLimit,
      minDim
    );
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // Paint clean white background so transparent PNGs never turn black in lossy encoding.
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    if (shouldEnhance) {
      try {
        const imageData = ctx.getImageData(0, 0, targetW, targetH);
        const sharpened = enhanceProductPixels({
          width: targetW,
          height: targetH,
          data: imageData.data,
        });
        imageData.data.set(sharpened);
        ctx.putImageData(imageData, 0, 0);
      } catch {
        // Gracefully keep high-quality resized canvas if pixel readback is restricted
      }
    }

    return canvas;
  };

  const firstCanvas = renderAtScale(maxDim);
  if (!firstCanvas) {
    return rawDataUrl;
  }

  const webpCandidate = firstCanvas.toDataURL('image/webp', initialQuality);
  const useWebp = webpCandidate.startsWith('data:image/webp');
  const mimeType = useWebp ? 'image/webp' : 'image/jpeg';

  let bestUrl = useWebp ? webpCandidate : firstCanvas.toDataURL('image/jpeg', initialQuality);
  if (approxDataUrlBytes(bestUrl) <= targetMaxBytes) {
    return bestUrl;
  }

  const dimLadder = buildDimensionLadder(maxDim, minDim);
  const qualitySteps = shouldEnhance ? [0.8, 0.76, 0.72] : [0.7, 0.62, 0.54];
  for (const dim of dimLadder) {
    const canvas = dim === maxDim ? firstCanvas : renderAtScale(dim);
    if (!canvas) continue;
    for (const q of qualitySteps) {
      if (dim === maxDim && q >= initialQuality) continue;
      const candidate = canvas.toDataURL(mimeType, q);
      if (candidate.startsWith(`data:${mimeType}`)) {
        bestUrl = candidate;
        if (approxDataUrlBytes(bestUrl) <= targetMaxBytes) {
          return bestUrl;
        }
      }
    }
  }

  return bestUrl;
}

/**
 * Resolves uploaded image paths against the live backend URL when running cross-origin
 * (e.g. inside AI Studio preview, installed PWA, or Capacitor APK).
 */
export function resolveAssetUrl(url?: string | null): string {
  const clean = (url || '').trim();
  if (!clean) return '';
  if (/^(https?:|data:|blob:)/i.test(clean)) return clean;
  if (clean.startsWith('/uploads/')) return resolveApiUrl(clean);
  if (clean.startsWith('uploads/')) return resolveApiUrl(`/${clean}`);
  if (
    typeof window !== 'undefined' &&
    window.location?.protocol === 'file:' &&
    (clean.startsWith('/src/') || clean.startsWith('/assets/'))
  ) {
    return `.${clean}`;
  }
  return clean;
}

/**
 * Automatically compresses the chosen photo and uploads it to the server
 * (Cloudinary / ImgBB / inline Neon persistence for proofs), gracefully falling back to the compact data URL.
 */
export async function uploadCompressedImage(
  file: File,
  options: UploadImageOptions = {}
): Promise<string> {
  const folder = options.folder || 'products';
  const isProduct = folder === 'products';
  const dataUrl = await compressImageFile(file, {
    maxDim: options.maxDim ?? (isProduct ? 800 : 720),
    minDim: options.minDim ?? (isProduct ? 640 : 540),
    quality: options.quality ?? (isProduct ? 0.84 : 0.72),
    targetMaxBytes:
      options.targetMaxBytes ?? (isProduct ? DEFAULT_PRODUCT_TARGET_BYTES : DEFAULT_PROOF_TARGET_BYTES),
    enhance: options.enhance ?? isProduct,
  });

  try {
    const token = getAuthToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), 30000)
        : null;
    try {
      const res = await fetch(resolveApiUrl('/api/upload-image'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ data_url: dataUrl, folder }),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (res.ok) {
        const json = (await res.json()) as { url?: string };
        if (json && typeof json.url === 'string' && json.url.trim()) {
          return resolveAssetUrl(json.url);
        }
      }
    } finally {
      if (timer !== null && typeof window !== 'undefined') {
        window.clearTimeout(timer);
      }
    }
  } catch {
    // Fall back to compact compressed data URL when server upload is unavailable
  }

  return dataUrl;
}
