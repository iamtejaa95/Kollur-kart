import test from 'node:test';
import assert from 'node:assert/strict';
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

test('classifyConnectivityState returns offline only after repeated failures when probe also fails', () => {
  assert.equal(
    classifyConnectivityState({
      navigatorOnline: true,
      serverReachable: false,
      internetProbeReachable: false,
      consecutiveServerErrors: 1,
    }),
    'server_waking'
  );
  assert.equal(
    classifyConnectivityState({
      navigatorOnline: true,
      serverReachable: false,
      internetProbeReachable: false,
      consecutiveServerErrors: 2,
    }),
    'offline'
  );
});
