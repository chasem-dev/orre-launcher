'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ColoPlayStage = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const EDGE = 18, STATE = 30, LINE_GAP = 10, TOP = 6, PLAY_GAP = 14;
  // Percentages shared with the backdrop and the setup and Play controls.
  function columns(active) {
    const selected = 75, other = (100 - selected) / 2;
    const split = active === 'colosseum' ? selected : other;
    const legacyStart = 100 - (active === 'legacy' ? selected : other);
    return { colosseum: [0, split], xd: [split, legacyStart], legacy: [legacyStart, 100] };
  }

  // Only the active panel needs to reserve room for Play.
  function room(g, id) {
    const [left, right] = g.columns[id].map(x => g.W * x / 100);
    const banner = g.banner;
    const top = banner && banner.right > left && banner.left < right ? banner.bottom + PLAY_GAP : 0;
    const bottom = Math.min(g.visibleBottom, g.playTop - PLAY_GAP);
    return [top, Math.max(top, bottom)];
  }

  function layout(g) {
    const out = {};
    for (const [id, bounds] of Object.entries(g.columns)) {
      const [left, right] = bounds.map(x => g.W * x / 100);
      const aspect = g.aspect[id] || 2.4;
      if (id !== g.active) {
        // Fixed to the visible strip, independent of page padding and setup scrolling.
        // Centre the artwork itself, leaving the badge below it and a tenth clear on each side.
        const { top, bottom, right: edge } = g.viewport;
        const visible = Math.min(right, edge) - left;
        const w = Math.max(0, Math.min(visible * 0.8, 440, aspect * (bottom - top - 2 * STATE)));
        out[id] = { cx: left + visible / 2, cy: (top + bottom) / 2, w, h: w / aspect };
        continue;
      }
      const cx = (left + right) / 2, width = right - left - 2 * EDGE;
      if (g.panel) {
        const h = Math.min(Math.max(0, g.band - TOP - STATE - 4), width * 0.45 / aspect);
        out[id] = { cx, cy: TOP + h / 2, w: h * aspect, h };
        continue;
      }
      const [top, bottom] = room(g, id);
      const below = STATE + LINE_GAP + g.headlineHeight;
      const w = Math.max(0, Math.min(width, aspect * (bottom - top - below), 660, (right - left) * 0.66));
      const h = w / aspect, cy = (top + bottom - below) / 2;
      out[id] = { cx, cy, w, h };
      out.headline = { cx, top: cy + h / 2 + STATE + LINE_GAP, maxWidth: width };
    }
    return out;
  }
  return { layout, columns, room, EDGE, STATE, PLAY_GAP };
});
