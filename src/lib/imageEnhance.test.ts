import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDimensionLadder,
  computeSharpDimensions,
  enhanceProductPixels,
} from './imageEnhance';

test('computeSharpDimensions preserves aspect ratio without upscaling small images', () => {
  const small = computeSharpDimensions(400, 300, 800, 640);
  assert.deepEqual(small, { width: 400, height: 300 });

  const large = computeSharpDimensions(2400, 1800, 800, 640);
  assert.deepEqual(large, { width: 800, height: 600 });

  const tall = computeSharpDimensions(1080, 1920, 800, 640);
  assert.equal(tall.height, 800);
  assert.equal(tall.width, 450);
});

test('buildDimensionLadder never drops below crisp catalog pixel floor', () => {
  const ladder = buildDimensionLadder(800, 640);
  assert.equal(ladder[0], 800);
  assert.ok(ladder.every((dim) => dim >= 640));
  assert.equal(ladder[ladder.length - 1], 640);
});

test('enhanceProductPixels sharpens edges and preserves alpha', () => {
  // 5x5 grayscale patch with a bright center pixel to verify sharpening kernel increases edge contrast
  const width = 5;
  const height = 5;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const isCenter = i === 12;
    const v = isCenter ? 180 : 120;
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }

  const out = enhanceProductPixels({ width, height, data }, { sharpenAmount: 0.35 });
  assert.equal(out[12 * 4 + 3], 255);
  const origDiff = data[12 * 4] - data[11 * 4];
  const newDiff = out[12 * 4] - out[11 * 4];
  assert.ok(newDiff > origDiff, `expected edge contrast ${newDiff} > ${origDiff}`);
});

test('enhanceProductPixels lifts hazy low-contrast photos gently without clipping', () => {
  const width = 4;
  const height = 4;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const v = 90 + i * 3; // narrow hazy midtone band [90..135]
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }

  const out = enhanceProductPixels({ width, height, data }, { sharpenAmount: 0 });
  const origSpan = data[15 * 4] - data[0];
  const outSpan = out[15 * 4] - out[0];
  assert.ok(outSpan >= origSpan, `expected enhanced span ${outSpan} >= ${origSpan}`);
  assert.ok(out[15 * 4] < 255, 'should not clip natural tones to pure white');
});
