export const MIN_ZOOM = 50;
export const MAX_ZOOM = 300;

export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** Wheel movement in pixels, along whichever axis moved. Browsers turn Shift + wheel into sideways movement. */
export function wheelPixels(event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'>): number {
  const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
  return delta * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 600 : 1);
}

/** One notch of a mouse wheel is about 10%. Trackpads send many small steps, which add up the same way. */
export function zoomByWheel(zoom: number, pixels: number): number {
  return clampZoom(zoom * Math.exp(-pixels / 1000));
}
