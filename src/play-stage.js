'use strict';
// Three vertical title panels. The GameCube game being configured needs extra room
// for its setup steps. Shadow Legacy opens its own dialog from the right panel.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ColoPlayStage = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const EDGE = 18, STATE = 30, LINE_GAP = 10, TOP = 6, PLAY_GAP = 14;
  // Percentages shared with the backdrop and the setup and Play controls.
  function columns(active, panel) {
    const selected = panel ? 52 : 40, other = (100 - selected) / 2;
    const split = active === 'xd' ? other : selected;
    return { colosseum: [0, split], xd: [split, 100 - other], legacy: [100 - other, 100] };
  }

  // Heights are relative to the top of the Play page. The portrait has its own
  // column clear of Play, with the upper half reserved for Wes's face.
  function room(g, id) {
    const [left, right] = g.columns[id].map(x => g.W * x / 100);
    const banner = g.banner;
    const top = banner && banner.right > left && banner.left < right ? banner.bottom + PLAY_GAP : 0;
    if (id === 'legacy') return [Math.max(top, g.visibleBottom / 2), g.visibleBottom];
    const bottom = g.panel ? g.visibleBottom : Math.min(g.visibleBottom, g.playTop - PLAY_GAP);
    return [top, Math.max(top, bottom)];
  }

  function layout(g) {
    const out = {};
    for (const [id, [left, right]] of Object.entries(g.columns)) {
      const cx = g.W * (left + right) / 200;
      const width = g.W * (right - left) / 100 - 2 * EDGE;
      const aspect = g.aspect[id] || 2.4;
      const chosen = id === g.active;
      if (chosen && g.panel) {
        const h = Math.min(Math.max(0, g.band - TOP - STATE - 4), width * 0.45 / aspect);
        out[id] = { cx, cy: TOP + h / 2, w: h * aspect, h };
        continue;
      }
      const [top, bottom] = room(g, id);
      const below = STATE + (chosen ? LINE_GAP + g.headlineHeight : 0);
      const w = Math.max(0, Math.min(width, aspect * (bottom - top - below), chosen ? 660 : 440));
      const h = w / aspect, cy = (top + bottom - below) / 2;
      out[id] = { cx, cy, w, h };
      if (chosen) out.headline = { cx, top: cy + h / 2 + STATE + LINE_GAP, maxWidth: width };
    }
    return out;
  }
  return { layout, columns, room, EDGE, STATE, PLAY_GAP };
});
