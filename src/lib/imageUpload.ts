import { getAuthToken, resolveApiUrl } from './api';
import {
  buildDimensionLadder,
  computeSharpDimensions,
  enhanceProductPixels,
} from './imageEnhance';
import {
  CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_UPLOAD_PRESET,
  SUPABASE_ANON_KEY,
  SUPABASE_STORAGE_BUCKET,
  SUPABASE_URL,
  recordCloudinaryUploadToSupabase,
} from './supabase';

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
  folder?: 'products' | 'proofs' | 'categories';
  refId?: string;
  uploadedBy?: string;
}

const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024;
const DEFAULT_PRODUCT_TARGET_BYTES = 95 * 1024;
const DEFAULT_PROOF_TARGET_BYTES = 65 * 1024;
const IMAGE_FILENAME_RE = /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i;

/**
 * Validates whether a File/Blob from Android WebView, iOS, or desktop browser
 * is an image candidate. Android Gallery/Screenshots pickers frequently return an empty
 * `type` (`""`) or `"application/octet-stream"`, so we permit those when the file
 * is not explicitly a non-image MIME (like PDF/video/audio) and let Image decoding verify it.
 */
export function isSupportedImageCandidate(file: Pick<File, 'type' | 'name' | 'size'> | null | undefined): boolean {
  if (!file || typeof file.size !== 'number' || file.size <= 0) return false;
  const mime = (file.type || '').trim().toLowerCase();
  if (!mime || mime === 'application/octet-stream') {
    if (!file.name) return true;
    return IMAGE_FILENAME_RE.test(file.name) || !/\.[a-z0-9]{2,5}$/i.test(file.name);
  }
  return mime.startsWith('image/');
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(0, commaIdx);
    const base64 = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/^data:([^;]+);base64$/i);
    const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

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
    img.onerror = () =>
      reject(new Error('Unsupported image format. Please choose a JPG, PNG, or WebP photo.'));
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
  if (!isSupportedImageCandidate(file)) {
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

  let objectUrl: string | null = null;
  let img: HTMLImageElement;
  let rawDataUrl: string | null = null;
  try {
    rawDataUrl = await readFileAsDataUrl(file);
    img = await loadImageElement(rawDataUrl);
  } catch (readErr) {
    // Some Android WebViews fail FileReader on content:// URIs but decode object URLs cleanly
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      objectUrl = URL.createObjectURL(file);
      img = await loadImageElement(objectUrl);
    } else {
      throw readErr;
    }
  } finally {
    if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }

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
    if (rawDataUrl) return rawDataUrl;
    throw new Error('Could not process selected photo.');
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

async function uploadDirectToCloudinary(
  dataUrl: string,
  folder: 'products' | 'proofs' | 'categories'
): Promise<string | null> {
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_UPLOAD_PRESET || typeof fetch === 'undefined') {
    return null;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 22000)
      : null;
  try {
    const form = new FormData();
    const blob = dataUrlToBlob(dataUrl);
    if (blob) {
      const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/png' ? 'png' : 'webp';
      form.append('file', blob, `upload-${Date.now()}.${ext}`);
    } else {
      form.append('file', dataUrl);
    }
    form.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);
    form.append('folder', `kollur-kart/${folder}`);

    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(CLOUDINARY_CLOUD_NAME)}/image/upload`,
      {
        method: 'POST',
        body: form,
        ...(controller ? { signal: controller.signal } : {}),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { secure_url?: string };
    if (json?.secure_url && /^https:\/\//i.test(json.secure_url)) {
      return json.secure_url;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

async function uploadDirectToSupabaseStorage(
  dataUrl: string,
  folder: 'products' | 'proofs' | 'categories'
): Promise<string | null> {
  if (!SUPABASE_STORAGE_BUCKET || !SUPABASE_URL || !SUPABASE_ANON_KEY || typeof fetch === 'undefined') {
    return null;
  }
  const blob = dataUrlToBlob(dataUrl);
  if (!blob) return null;
  const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/png' ? 'png' : 'webp';
  const objectPath = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 20000)
      : null;
  try {
    const uploadUrl = `${SUPABASE_URL}/storage/v1/object/${encodeURIComponent(SUPABASE_STORAGE_BUCKET)}/${objectPath}`;
    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': blob.type || 'image/webp',
        'x-upsert': 'true',
      },
      body: blob,
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return null;
    return `${SUPABASE_URL}/storage/v1/object/public/${encodeURIComponent(SUPABASE_STORAGE_BUCKET)}/${objectPath}`;
  } catch {
    return null;
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

/**
 * Automatically compresses the chosen photo and uploads it directly to Cloudinary
 * (`secure_url`), falls back to Supabase Storage (when `VITE_SUPABASE_STORAGE_BUCKET` is set),
 * then backend proxy (`/api/upload-image`), and finally compact compressed data URL offline.
 */
export async function uploadCompressedImage(
  file: File,
  options: UploadImageOptions = {}
): Promise<string> {
  const folder = options.folder || 'products';
  const isProduct = folder === 'products' || folder === 'categories';
  const dataUrl = await compressImageFile(file, {
    maxDim: options.maxDim ?? (isProduct ? 800 : 720),
    minDim: options.minDim ?? (isProduct ? 640 : 540),
    quality: options.quality ?? (isProduct ? 0.84 : 0.72),
    targetMaxBytes:
      options.targetMaxBytes ?? (isProduct ? DEFAULT_PRODUCT_TARGET_BYTES : DEFAULT_PROOF_TARGET_BYTES),
    enhance: options.enhance ?? isProduct,
  });

  // 1. Direct upload to Cloudinary REST API -> get secure_url -> mirror to Supabase
  const cloudinaryUrl = await uploadDirectToCloudinary(dataUrl, folder);
  if (cloudinaryUrl) {
    void recordCloudinaryUploadToSupabase({
      secureUrl: cloudinaryUrl,
      folder,
      refId: options.refId ?? null,
      uploadedBy: options.uploadedBy ?? null,
    });
    return cloudinaryUrl;
  }

  // 2. Optional direct upload to Supabase Storage public bucket (bypasses Render completely)
  const supabaseStorageUrl = await uploadDirectToSupabaseStorage(dataUrl, folder);
  if (supabaseStorageUrl) {
    void recordCloudinaryUploadToSupabase({
      secureUrl: supabaseStorageUrl,
      folder,
      refId: options.refId ?? null,
      uploadedBy: options.uploadedBy ?? null,
    });
    return supabaseStorageUrl;
  }

  // 3. Fallback to backend /api/upload-image (which also uploads to Cloudinary + mirrors to Supabase)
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
          const finalUrl = resolveAssetUrl(json.url);
          if (/^https:\/\//i.test(finalUrl)) {
            void recordCloudinaryUploadToSupabase({
              secureUrl: finalUrl,
              folder,
              refId: options.refId ?? null,
              uploadedBy: options.uploadedBy ?? null,
            });
          }
          return finalUrl;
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
