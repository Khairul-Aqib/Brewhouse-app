// Zoom, for Brewhouse's own window and for pages in the browser part. The steps are the ones Chrome uses.
const STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

// The factor after 'in', 'out' or 'reset'.
export function zoomed(now, action) {
  if (action === 'in') return STEPS.find((step) => step > now + 0.001) ?? STEPS.at(-1);
  if (action === 'out') return STEPS.findLast((step) => step < now - 0.001) ?? STEPS[0];
  return 1;
}

export const zoomFactor = (value) => (Number.isFinite(value) ? Math.min(STEPS.at(-1), Math.max(STEPS[0], value)) : 1);

// 'in', 'out', 'reset' or null. input has the shape of Electron's before-input-event, as for previewKey.
export function zoomKey(input) {
  if (!input || (input.type && input.type !== 'keyDown') || !input.control || input.alt || input.meta) return null;
  if (input.key === '+' || input.key === '=') return 'in';
  if (input.key === '-' || input.key === '_') return 'out';
  if (input.key === '0' && !input.shift) return 'reset';
  return null;
}
