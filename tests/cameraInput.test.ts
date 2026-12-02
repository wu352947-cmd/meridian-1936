import { describe, expect, it } from 'vitest';
import {
  applyGestureScaleToCamera,
  applyPinchToCamera,
  applyWheelToCamera,
  classifyWheelEvent,
  clampZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  pinchDistance,
  wheelZoomFactor,
  zoomAroundScreenPoint,
} from '../src/render/cameraInput';

const cam = { x: 1880, y: 1580, zoom: 1 };
const vw = 1440;
const vh = 900;

describe('Map camera input — wheel, trackpad pinch, and touch pinch', () => {
  it('1. classifies ctrlKey pixel-wheel (trackpad pinch) as pinch zoom, and Safari-like small deltas likewise', () => {
    expect(
      classifyWheelEvent({ ctrlKey: true, deltaX: 0, deltaY: -4.2, deltaMode: 0 }),
    ).toEqual({ intent: 'zoom', kind: 'pinch' });
    expect(
      classifyWheelEvent({ ctrlKey: false, metaKey: true, deltaX: 1, deltaY: 6, deltaMode: 0 }),
    ).toEqual({ intent: 'zoom', kind: 'pinch' });
  });

  it('2. classifies trackpad two-finger scroll (no ctrl, small pixel deltas, deltaMode 0) as pan', () => {
    expect(
      classifyWheelEvent({ ctrlKey: false, deltaX: 6, deltaY: 12, deltaMode: 0 }),
    ).toEqual({ intent: 'pan' });
    expect(
      classifyWheelEvent({ ctrlKey: false, deltaX: 0, deltaY: 18, deltaMode: 0 }),
    ).toEqual({ intent: 'pan' });
  });

  it('3. classifies mouse wheel (deltaMode 1, or large vertical-only pixel delta) as mouse zoom', () => {
    expect(
      classifyWheelEvent({ ctrlKey: false, deltaX: 0, deltaY: 100, deltaMode: 0 }),
    ).toEqual({ intent: 'zoom', kind: 'mouse' });
    expect(
      classifyWheelEvent({ ctrlKey: false, deltaX: 0, deltaY: 3, deltaMode: 1 }),
    ).toEqual({ intent: 'zoom', kind: 'mouse' });
    // Ctrl + a mouse notch stays on mouse sensitivity (not the pinch curve).
    expect(
      classifyWheelEvent({ ctrlKey: true, deltaX: 0, deltaY: -120, deltaMode: 0 }),
    ).toEqual({ intent: 'zoom', kind: 'mouse' });
  });

  it('4. zoom factor is continuous/exponential in delta, not a fixed 1.18 step', () => {
    const a = wheelZoomFactor(-10, 0, 'pinch');
    const b = wheelZoomFactor(-20, 0, 'pinch');
    const c = wheelZoomFactor(-40, 0, 'pinch');
    expect(a).toBeGreaterThan(1);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
    expect(b).toBeCloseTo(a * a, 8);
    expect(c).toBeCloseTo(a * a * a * a, 8);
    expect(a).not.toBeCloseTo(1.18, 2);
    const notch = wheelZoomFactor(100, 0, 'mouse');
    expect(1 / notch).toBeCloseTo(1.18, 2);
  });

  it('5. pinch/ctrl+wheel zooms around the cursor: the world point under the cursor stays put', () => {
    const sx = 360;
    const sy = 200;
    const worldBefore = { x: cam.x + (sx - vw * 0.5) / cam.zoom, y: cam.y + (sy - vh * 0.5) / cam.zoom };
    const { cam: next, intent } = applyWheelToCamera(
      cam,
      { ctrlKey: true, deltaX: 0, deltaY: -20, deltaMode: 0 },
      sx,
      sy,
      vw,
      vh,
    );
    expect(intent).toBe('zoom');
    expect(next.zoom).toBeGreaterThan(cam.zoom);
    const worldAfter = { x: next.x + (sx - vw * 0.5) / next.zoom, y: next.y + (sy - vh * 0.5) / next.zoom };
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 8);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 8);
  });

  it('6. trackpad pan follows the fingers (natural scroll is negated) and does not change zoom', () => {
    const { cam: next, intent } = applyWheelToCamera(
      cam,
      { ctrlKey: false, deltaX: 30, deltaY: -40, deltaMode: 0 },
      vw * 0.5,
      vh * 0.5,
      vw,
      vh,
    );
    expect(intent).toBe('pan');
    expect(next.zoom).toBe(cam.zoom);
    // Positive deltaX (fingers swipe left, natural) → camera moves right.
    expect(next.x).toBeCloseTo(cam.x + 30, 8);
    expect(next.y).toBeCloseTo(cam.y - 40, 8);
  });

  it('7. touch pinch zooms by the distance ratio around the midpoint and pans with it', () => {
    const prevA = { x: 600, y: 400 };
    const prevB = { x: 800, y: 400 };
    const nextA = { x: 500, y: 420 };
    const nextB = { x: 900, y: 420 };
    expect(pinchDistance(nextA, nextB) / pinchDistance(prevA, prevB)).toBeCloseTo(2, 8);
    const next = applyPinchToCamera(cam, prevA, prevB, nextA, nextB, vw, vh);
    expect(next.zoom).toBeCloseTo(2, 8);
    // Midpoint moved from (700, 400) to (700, 420) — map follows +20px down.
    // World under the new midpoint equals world under the old midpoint, plus pan.
    const worldOldMid = {
      x: cam.x + (700 - vw * 0.5) / cam.zoom,
      y: cam.y + (400 - vh * 0.5) / cam.zoom,
    };
    const worldNewMid = {
      x: next.x + (700 - vw * 0.5) / next.zoom,
      y: next.y + (420 - vh * 0.5) / next.zoom,
    };
    expect(worldNewMid.x).toBeCloseTo(worldOldMid.x, 6);
    expect(worldNewMid.y).toBeCloseTo(worldOldMid.y, 6);
  });

  it('8. Safari gesture scale is applied from the start camera and clamped', () => {
    const start = { x: 1880, y: 1580, zoom: 1 };
    const sx = vw * 0.5;
    const sy = vh * 0.5;
    const zoomed = applyGestureScaleToCamera(start, 2.5, sx, sy, vw, vh);
    expect(zoomed.zoom).toBeCloseTo(2.5, 8);
    expect(zoomed.x).toBeCloseTo(start.x, 8);
    const clamped = applyGestureScaleToCamera(start, 100, sx, sy, vw, vh);
    expect(clamped.zoom).toBe(MAX_ZOOM);
    const floored = zoomAroundScreenPoint(start, 0.01, sx, sy, vw, vh);
    expect(floored.zoom).toBe(MIN_ZOOM);
    expect(clampZoom(0)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
  });
});
