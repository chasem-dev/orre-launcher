'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const stage = require('../src/play-stage');

const SIZES = [[900, 600], [1080, 760], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440], [900, 1000], [2560, 900]];
const PORTS = ['colosseum', 'xd'];
const TITLES = [...PORTS, 'legacy'];

function geometry(W, H, active, panel, extra = {}) {
  const pageTop = 105 + (H > 800 ? 24 : 16), foot = H - 48 - pageTop;
  return {
    W, active, panel, columns: stage.columns(active, panel),
    aspect: { colosseum: 540 / 224, xd: 545 / 221, legacy: 1216 / 492 },
    playTop: foot - 131, visibleBottom: foot, banner: null,
    band: Math.min(Math.max(66, H * 0.14), 160), headlineHeight: 24, ...extra
  };
}

test('the title panels fill the window in story order, with space for the selected game and its setup', () => {
  for (const active of PORTS) for (const panel of [false, true]) {
    const cols = stage.columns(active, panel);
    assert.equal(cols.colosseum[0], 0);
    assert.equal(cols.colosseum[1], cols.xd[0]);
    assert.equal(cols.xd[1], cols.legacy[0]);
    assert.equal(cols.legacy[1], 100);
    for (const id of TITLES) {
      const width = cols[id][1] - cols[id][0];
      if (id === active) assert.ok(width >= (panel ? 50 : 40));
      else assert.ok(width >= 24);
    }
  }
});

test('all three logos and their controls stay inside the panels and clear of Play', () => {
  for (const [W, H] of SIZES) for (const active of PORTS) for (const panel of [false, true]) {
    const g = geometry(W, H, active, panel), places = stage.layout(g);
    for (const id of TITLES) {
      const label = `${W}x${H} ${active}${panel ? ' setting up' : ''}: ${id}`;
      const { cx, cy, w, h } = places[id], [left, right] = g.columns[id].map(value => W * value / 100);
      const half = Math.max(w, id === 'legacy' ? 110 : 90) / 2;
      assert.ok(w > 0 && cy - h / 2 >= -0.01, label);
      assert.ok(cx - half >= left + stage.EDGE - 0.01 && cx + half <= right - stage.EDGE + 0.01, label);
      assert.ok(Math.abs(cx - (left + right) / 2) < 0.01, label);
      let lowerEdge = g.visibleBottom;
      if (panel && id === active) lowerEdge = g.band;
      if (!panel && id !== 'legacy') lowerEdge = g.playTop - stage.PLAY_GAP;
      if (id === 'legacy') assert.ok(cy - h / 2 >= g.visibleBottom / 2 - 0.01, label);
      assert.ok(cy + h / 2 + stage.STATE <= lowerEdge + 0.01, label);
    }
    if (panel) assert.equal(places.headline, undefined);
    else {
      const { headline, [active]: logo } = places;
      assert.equal(headline.cx, logo.cx);
      assert.ok(headline.top >= logo.cy + logo.h / 2 + stage.STATE);
      assert.ok(headline.top + g.headlineHeight <= g.playTop - stage.PLAY_GAP + 0.01);
      assert.ok(headline.maxWidth <= W * 0.4);
    }
  }
});

test('ready titles are centred in their available space, and the chosen logo grows from the setup band', () => {
  for (const [W, H] of SIZES) for (const active of PORTS) {
    const g = geometry(W, H, active, false), places = stage.layout(g);
    for (const id of TITLES) {
      const { cy, h } = places[id], [top, bottom] = stage.room(g, id);
      const end = active === id ? places.headline.top + g.headlineHeight : cy + h / 2 + stage.STATE;
      assert.ok(Math.abs((cy - h / 2 - top) - (bottom - end)) < 0.01);
    }
    const setup = stage.layout(geometry(W, H, active, true));
    assert.ok(setup[active].cy - setup[active].h / 2 < 10);
    assert.ok(places[active].w > setup[active].w * 1.5);
  }
});

test('setup keeps the other disc title centred and the campaign title below the portrait even if the form scrolls', () => {
  for (const active of PORTS) {
    const g = geometry(900, 600, active, true, { playTop: 800 });
    const places = stage.layout(g);
    const other = PORTS.find(id => id !== active);
    assert.equal(places[other].cy, (g.visibleBottom - stage.STATE) / 2);
    assert.equal(places.legacy.cy, (1.5 * g.visibleBottom - stage.STATE) / 2);
  }
});

test('titles with a Steam banner, fallback text, tall logos or a wrapped headline still fit', () => {
  for (const [W, H] of SIZES) for (const active of PORTS) {
    const center = W * (active === 'xd' ? 0.5 : 0.2);
    const banner = { left: center - 160, right: center + 160, bottom: 70 };
    for (const aspect of [{}, { colosseum: 1, xd: 0.8, legacy: 2.47 }]) {
      const g = geometry(W, H, active, false, { banner, aspect, headlineHeight: 44 });
      const places = stage.layout(g), logo = places[active];
      assert.ok(logo.cy - logo.h / 2 >= banner.bottom + stage.PLAY_GAP - 0.01);
      assert.ok(places.headline.top + g.headlineHeight <= g.playTop - stage.PLAY_GAP + 0.01);
      for (const id of TITLES) assert.ok(places[id].w > 0);
    }
  }
});
