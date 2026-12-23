import { getAuthToken, resolveApiUrl } from './api';

export interface CompressImageOptions {
  /** Maximum width or height in pixels. Defaults to 720px for crisp thumbnails. */
  maxDim?: number;
  /** Target encoding quality between 0.4 and 0.95. Defaults to 0.82. */
  quality?: number;
  /** Target compressed payload size in bytes (~95 KB default for fast uploads). */
  targetMaxBytes?: number;
}

export interface UploadImageOptions extends CompressImageOptions {
  folder?: 'products' | 'proofs';
}

const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024;
const DEFAULT_TARGET_BYTES = 55 * 1024;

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
 * Silently resizes and compresses any user-selected or camera-captured photo
 * in the browser/WebView to a compact WebP (or JPEG fallback) targeting <= 55 KB.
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

  const maxDim = Math.max(240, Math.min(1200, Math.round(options.maxDim ?? 600)));
  const initialQuality = Math.max(0.35, Math.min(0.92, options.quality ?? 0.72));
  const targetMaxBytes = Math.max(24 * 1024, options.targetMaxBytes ?? DEFAULT_TARGET_BYTES);

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const srcW = img.naturalWidth || img.width || 1;
  const srcH = img.naturalHeight || img.height || 1;

  const renderAtScale = (dimLimit: number) => {
    const scale = Math.min(1, dimLimit / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // Paint clean white background so transparent PNGs never turn black in lossy encoding.
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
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

  for (const dimFactor of [1, 0.75, 0.56]) {
    const canvas = dimFactor === 1 ? firstCanvas : renderAtScale(Math.round(maxDim * dimFactor));
    if (!canvas) continue;
    for (const q of [0.68, 0.56, 0.45]) {
      if (dimFactor === 1 && q >= initialQuality) continue;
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
 * Automatically compresses the chosen photo and uploads it to the server
 * (Cloudinary / ImgBB / local /uploads store), gracefully falling back to the compact data URL.
 */
export async function uploadCompressedImage(
  file: File,
  options: UploadImageOptions = {}
): Promise<string> {
  const dataUrl = await compressImageFile(file, options);
  const folder = options.folder || 'products';

  try {
    const token = getAuthToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(resolveApiUrl('/api/upload-image'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ data_url: dataUrl, folder }),
    });
    if (res.ok) {
      const json = (await res.json()) as { url?: string };
      if (json && typeof json.url === 'string' && json.url.trim()) {
        return json.url.trim();
      }
    }
  } catch {
    // Fall back to compact compressed data URL when server upload is unavailable
  }

  return dataUrl;
}
