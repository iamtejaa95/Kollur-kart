import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../data/seed';
import {
  COMPLEX_ZONES,
  KOLLUR_MAP_CENTER,
  ensurePointInsideComplex,
  estimateEtaMinutes,
  getBlockCoordinates,
  haversineMeters,
  inferComplexFromBlock,
  parseBlockNumber,
} from './mapCoords';

test('KOLLUR_MAP_CENTER aligns with real Kollur 2BHK Hyderabad coordinates', () => {
  assert.ok(KOLLUR_MAP_CENTER.lat > 17.42 && KOLLUR_MAP_CENTER.lat < 17.445);
  assert.ok(KOLLUR_MAP_CENTER.lng > 78.25 && KOLLUR_MAP_CENTER.lng < 78.27);
});

test('parseBlockNumber and inferComplexFromBlock resolve Blocks 1-118 cleanly', () => {
  assert.equal(parseBlockNumber('Block 12'), 12);
  assert.equal(parseBlockNumber('Block 58'), 58);
  assert.equal(parseBlockNumber('Block 118'), 118);
  assert.equal(parseBlockNumber('Gate'), null);

  assert.equal(inferComplexFromBlock(12), 1);
  assert.equal(inferComplexFromBlock(41), 2);
  assert.equal(inferComplexFromBlock(104), 3);
});

test('getBlockCoordinates maps blocks inside their matching complex zone bounds', () => {
  const b5 = getBlockCoordinates(1, 'Block 5');
  const b55 = getBlockCoordinates(2, 'Block 55');
  const b105 = getBlockCoordinates(3, 'Block 105');

  const c1Dist = haversineMeters(b5, COMPLEX_ZONES[0].center);
  const c2Dist = haversineMeters(b55, COMPLEX_ZONES[1].center);
  const c3Dist = haversineMeters(b105, COMPLEX_ZONES[2].center);

  assert.ok(c1Dist < COMPLEX_ZONES[0].radiusMeters);
  assert.ok(c2Dist < COMPLEX_ZONES[1].radiusMeters);
  assert.ok(c3Dist < COMPLEX_ZONES[2].radiusMeters);
});

test('all seeded shops sit strictly inside their assigned Complex 1-3 zones', () => {
  const seed = createSeedState();
  for (const shop of seed.shops) {
    const zone = COMPLEX_ZONES.find((z) => z.id === shop.complex_id);
    assert.ok(zone, `Missing complex zone for ${shop.id}`);
    const dist = haversineMeters({ lat: shop.lat, lng: shop.lng }, zone.center);
    assert.ok(
      dist < zone.radiusMeters,
      `${shop.id} is ${dist}m from Complex ${zone.id} center (limit ${zone.radiusMeters}m)`
    );
  }
});

test('ensurePointInsideComplex clamps out-of-bounds points inside their complex zone', () => {
  const clamped = ensurePointInsideComplex(2, { lat: 17.5, lng: 78.4 }, 1);
  const dist = haversineMeters(clamped, COMPLEX_ZONES[1].center);
  assert.ok(dist < COMPLEX_ZONES[1].radiusMeters);
});

test('estimateEtaMinutes returns fast local neighborhood ETA across complexes', () => {
  const shop = COMPLEX_ZONES[0].center;
  const flat = COMPLEX_ZONES[2].center;
  const mins = estimateEtaMinutes(shop, flat);
  assert.ok(mins >= 2 && mins <= 15);
});
