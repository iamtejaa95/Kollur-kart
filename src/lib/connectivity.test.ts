import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LIVE_API_BASE, sanitizeLiveApiBase } from './api';
import { classifyConnectivityState } from './connectivity';

test('classifyConnectivityState returns offline immediately when navigator reports offline', () => {
  assert.equal(
    classifyConnectivityState({ navigatorOnline: false, serverReachable: false }),
    'offline'
  );
  assert.equal(
    classifyConnectivityState({ navigatorOnline: false, serverReachable: true }),
    'offline'
  );
});

test('classifyConnectivityState returns online when server responds', () => {
  assert.equal(
    classifyConnectivityState({ navigatorOnline: true, serverReachable: true }),
    'online'
  );
});

test('classifyConnectivityState returns server_waking (not offline) when internet probe works', () => {
  assert.equal(
    classifyConnectivityState({
      navigatorOnline: true,
      serverReachable: false,
      internetProbeReachable: true,
      consecutiveServerErrors: 5,
    }),
    'server_waking'
  );
});

test('classifyConnectivityState returns offline when both server and internet probe fail', () => {
  assert.equal(
    classifyConnectivityState({
      navigatorOnline: true,
      serverReachable: false,
      internetProbeReachable: false,
      consecutiveServerErrors: 1,
    }),
    'offline'
  );
  assert.equal(
    classifyConnectivityState({
      navigatorOnline: true,
      serverReachable: false,
      internetProbeReachable: false,
      consecutiveServerErrors: 5,
    }),
    'offline'
  );
  assert.equal(
    classifyConnectivityState({
      navigatorOnline: true,
      serverReachable: false,
      internetProbeReachable: false,
      consecutiveServerErrors: 0,
    }),
    'server_waking'
  );
});

test('sanitizeLiveApiBase rejects localhost URLs and falls back to live Render backend', () => {
  assert.equal(sanitizeLiveApiBase('', true), DEFAULT_LIVE_API_BASE);
  assert.equal(sanitizeLiveApiBase('http://localhost:3000', true), DEFAULT_LIVE_API_BASE);
  assert.equal(sanitizeLiveApiBase('https://localhost', true), DEFAULT_LIVE_API_BASE);
  assert.equal(sanitizeLiveApiBase('http://127.0.0.1:3000/', true), DEFAULT_LIVE_API_BASE);
  assert.equal(sanitizeLiveApiBase('http://10.0.2.2:3000', true), DEFAULT_LIVE_API_BASE);
  assert.equal(sanitizeLiveApiBase('https://custom.kollurkart.in/', true), 'https://custom.kollurkart.in');
  assert.equal(sanitizeLiveApiBase('', false), '');
});
