import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_ZOOM, MIN_ZOOM, wheelPixels, zoomByWheel } from './zoom';

test('a wheel notch zooms by about 10%, and back again', () => {
  const closer = zoomByWheel(100, -100);
  assert.ok(closer > 109 && closer < 112);
  assert.ok(Math.abs(zoomByWheel(closer, 100) - 100) < 1e-9);
});

test('zoom stays within its limits', () => {
  assert.equal(zoomByWheel(100, -100000), MAX_ZOOM);
  assert.equal(zoomByWheel(100, 100000), MIN_ZOOM);
});

test('the wheel axis that moved is used, in pixels', () => {
  assert.equal(wheelPixels({ deltaX: 120, deltaY: 0, deltaMode: 0 }), 120);
  assert.equal(wheelPixels({ deltaX: 0, deltaY: -3, deltaMode: 1 }), -99);
});
