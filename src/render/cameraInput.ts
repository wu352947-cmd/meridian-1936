/**
 * Pure camera helpers for trackpad pinch/pan, mouse-wheel zoom, Safari
 * gesture events, and touch pinch. No DOM writes — unit-tested in isolation.
 */

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.38;
export const MAX_ZOOM = 5.5;

/** Pixel-mode |deltaY| at or above this, with ~0 deltaX, is a mouse-wheel notch. */
export const MOUSE_WHEEL_PIXEL_THRESHOLD = 40;

/** exp(k * 100) ≈ 1.18, matching the previous per-notch mouse-wheel step. */
export const MOUSE_WHEEL_ZOOM_PIXEL_SENSITIVITY = 0.00165;
/** Per CSS pixel of ctrl+wheel / trackpad-pinch deltaY. */
export const PINCH_ZOOM_PIXEL_SENSITIVITY = 0.01;

export type WheelIntent = 'zoom' | 'pan';
export type WheelZoomKind = 'pinch' | 'mouse';

export function clampZoom(zoom: number, min = MIN_ZOOM, max = MAX_ZOOM): number {
  return Math.max(min, Math.min(max, zoom));
}

/** Convert a wheel delta to CSS pixels (deltaMode: 0=px, 1=lines, 2=pages). */
export function normalizeWheelDeltaPx(delta: number, deltaMode: number): number {
  if (deltaMode === 1) return delta * 16;
  if (deltaMode === 2) return delta * 16 * 16;
  return delta;
}

export function classifyWheelEvent(e: {
  ctrlKey: boolean;
  metaKey?: boolean;
  deltaX: number;
  deltaY: number;
  deltaMode: number;
}): { intent: WheelIntent; kind?: WheelZoomKind } {
  const ax = Math.abs(e.deltaX);
  const ay = Math.abs(e.deltaY);
  const looksLikeMouseNotch = e.deltaMode !== 0 || (ay >= MOUSE_WHEEL_PIXEL_THRESHOLD && ax <= 1);

  // Trackpad pinch: Chrome/Edge fire wheel with ctrlKey and small pixel deltas.
  // Ctrl/Meta + a mouse-wheel notch still uses mouse sensitivity so one notch
  // does not jump by a factor of ~2.
  if (e.ctrlKey || e.metaKey) {
    return { intent: 'zoom', kind: looksLikeMouseNotch ? 'mouse' : 'pinch' };
  }
  if (looksLikeMouseNotch) return { intent: 'zoom', kind: 'mouse' };
  return { intent: 'pan' };
}

export function wheelZoomFactor(deltaY: number, deltaMode: number, kind: WheelZoomKind): number {
  let dy = normalizeWheelDeltaPx(deltaY, deltaMode);
  const maxStep = kind === 'mouse' ? 180 : 80;
  dy = Math.max(-maxStep, Math.min(maxStep, dy));
  const k = kind === 'pinch' ? PINCH_ZOOM_PIXEL_SENSITIVITY : MOUSE_WHEEL_ZOOM_PIXEL_SENSITIVITY;
  return Math.exp(-dy * k);
}

/**
 * Zoom so the world point currently under (sx, sy) stays under (sx, sy).
 * Screen origin is the viewport top-left; (vw/2, vh/2) is the camera center.
 */
export function zoomAroundScreenPoint(
  cam: CameraState,
  nextZoom: number,
  sx: number,
  sy: number,
  vw: number,
  vh: number,
  minZoom = MIN_ZOOM,
  maxZoom = MAX_ZOOM,
): CameraState {
  const z1 = clampZoom(nextZoom, minZoom, maxZoom);
  const worldX = cam.x + (sx - vw * 0.5) / cam.zoom;
  const worldY = cam.y + (sy - vh * 0.5) / cam.zoom;
  return {
    x: worldX - (sx - vw * 0.5) / z1,
    y: worldY - (sy - vh * 0.5) / z1,
    zoom: z1,
  };
}

/** Pan by a screen-space delta (positive dx moves the map right, camera left). */
export function panByScreenDelta(cam: CameraState, dx: number, dy: number): CameraState {
  return {
    x: cam.x - dx / cam.zoom,
    y: cam.y - dy / cam.zoom,
    zoom: cam.zoom,
  };
}

export function applyWheelToCamera(
  cam: CameraState,
  event: {
    ctrlKey: boolean;
    metaKey?: boolean;
    deltaX: number;
    deltaY: number;
    deltaMode: number;
  },
  sx: number,
  sy: number,
  vw: number,
  vh: number,
  minZoom = MIN_ZOOM,
  maxZoom = MAX_ZOOM,
): { cam: CameraState; intent: WheelIntent } {
  const { intent, kind } = classifyWheelEvent(event);
  if (intent === 'pan') {
    // Natural-scrolling trackpad: fingers swipe up → positive deltaY (page
    // scroll). Negate so the map follows the fingers, same as click-drag.
    const dx = normalizeWheelDeltaPx(event.deltaX, event.deltaMode);
    const dy = normalizeWheelDeltaPx(event.deltaY, event.deltaMode);
    return { cam: panByScreenDelta(cam, -dx, -dy), intent };
  }
  const factor = wheelZoomFactor(event.deltaY, event.deltaMode, kind ?? 'mouse');
  return {
    cam: zoomAroundScreenPoint(cam, cam.zoom * factor, sx, sy, vw, vh, minZoom, maxZoom),
    intent,
  };
}

/** Safari gesturechange: `scale` is cumulative from gesturestart (1 = no change). */
export function applyGestureScaleToCamera(
  start: CameraState,
  scale: number,
  sx: number,
  sy: number,
  vw: number,
  vh: number,
  minZoom = MIN_ZOOM,
  maxZoom = MAX_ZOOM,
): CameraState {
  return zoomAroundScreenPoint(start, start.zoom * scale, sx, sy, vw, vh, minZoom, maxZoom);
}

export interface PinchContact {
  x: number;
  y: number;
}

export function pinchCentroid(a: PinchContact, b: PinchContact): PinchContact {
  return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
}

export function pinchDistance(a: PinchContact, b: PinchContact): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Two-finger pinch: zoom by the distance ratio around the previous midpoint,
 * then pan so the midpoint follows the fingers.
 */
export function applyPinchToCamera(
  cam: CameraState,
  prevA: PinchContact,
  prevB: PinchContact,
  nextA: PinchContact,
  nextB: PinchContact,
  vw: number,
  vh: number,
  minZoom = MIN_ZOOM,
  maxZoom = MAX_ZOOM,
): CameraState {
  const prevMid = pinchCentroid(prevA, prevB);
  const nextMid = pinchCentroid(nextA, nextB);
  const prevDist = pinchDistance(prevA, prevB);
  const nextDist = pinchDistance(nextA, nextB);
  const scale = prevDist > 0.5 ? nextDist / prevDist : 1;
  const zoomed = zoomAroundScreenPoint(cam, cam.zoom * scale, prevMid.x, prevMid.y, vw, vh, minZoom, maxZoom);
  return panByScreenDelta(zoomed, nextMid.x - prevMid.x, nextMid.y - prevMid.y);
}
