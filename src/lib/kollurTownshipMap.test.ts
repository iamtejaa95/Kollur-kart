import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TOWNSHIP_BLOCK_PADS,
  TOWNSHIP_COMPLEX_HUBS,
  TOWNSHIP_GEO_BOUNDS,
  TOWNSHIP_VIEWBOX,
  buildTownshipStreetRoute,
  isPointNearTownship,
  projectGeoToTownship,
  resolveRiderTownshipPosition,
  resolveTownshipBlockPoint,
  sampleTownshipPolyline,
} from './kollurTownshipMap';

test('places Complex 1 lower-left, Complex 2 center main road, Complex 3 lower-right', () => {
  assert.equal(TOWNSHIP_COMPLEX_HUBS.length, 3);
  const c1 = TOWNSHIP_COMPLEX_HUBS.find((h) => h.id === 1)!;
  const c2 = TOWNSHIP_COMPLEX_HUBS.find((h) => h.id === 2)!;
  const c3 = TOWNSHIP_COMPLEX_HUBS.find((h) => h.id === 3)!;

  assert.ok(c1.x < c2.x && c2.x < c3.x, 'Expected horizontal order C1 < C2 < C3');
  assert.ok(c2.y < c1.y && c2.y < c3.y, 'Expected Complex 2 further north near center bus stops');
  assert.ok(c1.y > 330 && c3.y > 330, 'Expected C1 and C3 near the lower boulevard');
});

test('projects live GPS coordinates inside the visible Kollur township grid and clamps outliers', () => {
  const nw = projectGeoToTownship({
    lat: TOWNSHIP_GEO_BOUNDS.latMax,
    lng: TOWNSHIP_GEO_BOUNDS.lngMin,
  });
  const se = projectGeoToTownship({
    lat: TOWNSHIP_GEO_BOUNDS.latMin,
    lng: TOWNSHIP_GEO_BOUNDS.lngMax,
  });
  assert.ok(nw.x < se.x && nw.y < se.y);
  assert.ok(nw.x >= 0 && se.x <= TOWNSHIP_VIEWBOX.width);
  assert.ok(nw.y >= 0 && se.y <= TOWNSHIP_VIEWBOX.height);

  const far = projectGeoToTownship({ lat: 18.9, lng: 79.9 });
  assert.ok(far.x <= TOWNSHIP_VIEWBOX.width && far.y >= 0);
  assert.equal(isPointNearTownship({ lat: 0, lng: 0 }), false);
  assert.equal(isPointNearTownship({ lat: 17.4335, lng: 78.2572 }), true);
});

test('street route connects hubs to blocks and polyline sampler clamps cleanly', () => {
  const c2 = TOWNSHIP_COMPLEX_HUBS[1];
  const dest = resolveTownshipBlockPoint(1, 'Block 14');
  assert.equal(dest.blockNumber, 14);
  assert.ok(TOWNSHIP_BLOCK_PADS.length >= 40);

  const route = buildTownshipStreetRoute({ x: c2.x, y: c2.y }, dest.point);
  assert.ok(route.points.length >= 2);
  assert.ok(route.svgPath.startsWith('M '));

  const start = sampleTownshipPolyline(route.points, -1);
  const end = sampleTownshipPolyline(route.points, 2);
  assert.equal(start.x, c2.x);
  assert.equal(start.y, c2.y);
  assert.equal(end.x, dest.point.x);
  assert.equal(end.y, dest.point.y);
});

test('rider position uses live GPS when streaming and falls back cleanly by stage', () => {
  const c1 = TOWNSHIP_COMPLEX_HUBS[0];
  const dest = resolveTownshipBlockPoint(3, 'Block 22').point;
  const route = buildTownshipStreetRoute({ x: c1.x, y: c1.y }, dest);

  const live = resolveRiderTownshipPosition({
    status: 'out_for_delivery',
    routePoints: route.points,
    riderLocation: { lat: 17.4335, lng: 78.2572, updated_at: new Date().toISOString() },
    progressPct: 70,
  });
  assert.equal(live.source, 'live_gps');

  const packing = resolveRiderTownshipPosition({
    status: 'packing',
    routePoints: route.points,
    riderLocation: { lat: 17.4335, lng: 78.2572, updated_at: new Date().toISOString() },
    progressPct: 34,
  });
  assert.equal(packing.source, 'route_stage');
  assert.equal(packing.x, c1.x);
});

test('computes accurate top-down headingDeg for street segments and explicit GPS heading', () => {
  const north = resolveRiderTownshipPosition({
    status: 'out_for_delivery',
    routePoints: [{ x: 100, y: 300 }, { x: 100, y: 100 }],
    progressPct: 75,
  });
  assert.equal(north.headingDeg, 0);

  const east = resolveRiderTownshipPosition({
    status: 'out_for_delivery',
    routePoints: [{ x: 100, y: 200 }, { x: 300, y: 200 }],
    progressPct: 75,
  });
  assert.equal(east.headingDeg, 90);

  const west = resolveRiderTownshipPosition({
    status: 'out_for_delivery',
    routePoints: [{ x: 300, y: 200 }, { x: 100, y: 200 }],
    progressPct: 75,
  });
  assert.equal(west.headingDeg, 270);

  const explicit = resolveRiderTownshipPosition({
    status: 'out_for_delivery',
    routePoints: [{ x: 100, y: 200 }, { x: 300, y: 200 }],
    riderLocation: { lat: 17.4335, lng: 78.2572, heading: 142, updated_at: new Date().toISOString() },
    progressPct: 75,
  });
  assert.equal(explicit.headingDeg, 142);
});

