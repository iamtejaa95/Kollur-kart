import assert from 'node:assert/strict';
import test from 'node:test';
import { dataUrlToBlob, isSupportedImageCandidate } from './imageUpload';
import {
  CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_UPLOAD_PRESET,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
} from './supabase';

test('isSupportedImageCandidate accepts standard images and Android WebView empty/octet-stream picks', () => {
  assert.equal(isSupportedImageCandidate({ type: 'image/jpeg', name: 'proof.jpg', size: 2048 }), true);
  assert.equal(isSupportedImageCandidate({ type: 'image/png', name: 'screenshot.png', size: 4096 }), true);
  assert.equal(isSupportedImageCandidate({ type: 'image/webp', name: 'photo.webp', size: 1024 }), true);

  // Android ContentResolver / Gallery often provides empty type or application/octet-stream
  assert.equal(isSupportedImageCandidate({ type: '', name: 'Screenshot_20261225.jpg', size: 42000 }), true);
  assert.equal(isSupportedImageCandidate({ type: 'application/octet-stream', name: 'IMG_001.heic', size: 55000 }), true);
  assert.equal(isSupportedImageCandidate({ type: '', name: 'content_pick_1234', size: 18000 }), true);

  // Rejects explicit non-image formats or empty 0-byte files
  assert.equal(isSupportedImageCandidate({ type: 'application/pdf', name: 'bill.pdf', size: 12000 }), false);
  assert.equal(isSupportedImageCandidate({ type: 'video/mp4', name: 'clip.mp4', size: 120000 }), false);
  assert.equal(isSupportedImageCandidate({ type: 'image/jpeg', name: 'empty.jpg', size: 0 }), false);
  assert.equal(isSupportedImageCandidate(null), false);
});

test('dataUrlToBlob decodes compressed base64 image data URLs into binary Blobs', () => {
  const sample = 'data:image/png;base64,iVBORw0KGgo=';
  const blob = dataUrlToBlob(sample);
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'image/png');
  assert.equal(blob.size, 8);
  assert.equal(dataUrlToBlob('not-a-data-url'), null);
});

test('Cloudinary and Supabase public configuration defaults match project config', () => {
  assert.equal(CLOUDINARY_CLOUD_NAME, 'bda6geek');
  assert.equal(CLOUDINARY_UPLOAD_PRESET, 'app_uploads');
  assert.equal(SUPABASE_URL, 'https://gopneeeggqqsyahbrgvr.supabase.co');
  assert.ok(SUPABASE_ANON_KEY.startsWith('sb_publishable_'));
});
