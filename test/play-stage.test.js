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
    W, active, panel, columns: stage.columns(active), viewport: { top: 105, bottom: H - 36, right: W },
    aspect: { colosseum: 540 / 224, xd: 545 / 221, legacy: 1971 / 798 },
    playTop: foot - 131, visibleBottom: foot, banner: null,
    band: Math.min(Math.max(66, H * 0.14), 160), headlineHeight: 24, ...extra
  };
}

test('the active game fills 75% of the window and the others split the rest in story order', () => {
  for (const active of TITLES) {
    const cols = stage.columns(active);
    assert.equal(cols.colosseum[0], 0);
    assert.equal(cols.colosseum[1], cols.xd[0]);
    assert.equal(cols.xd[1], cols.legacy[0]);
    assert.equal(cols.legacy[1], 100);
    for (const id of TITLES) {
      const width = cols[id][1] - cols[id][0];
      assert.equal(width, id === active ? 75 : 12.5);
    }
  }
});

test('all three logos and their controls stay inside the panels and clear of Play', () => {
  for (const [W, H] of SIZES) for (const active of TITLES) for (const panel of [false, true]) {
    const g = geometry(W, H, active, panel), places = stage.layout(g);
    for (const id of TITLES) {
      const label = `${W}x${H} ${active}${panel ? ' setting up' : ''}: ${id}`;
      const { cx, cy, w, h } = places[id], [left, right] = g.columns[id].map(value => W * value / 100);
      const half = Math.max(w, 90) / 2, inset = id === active ? stage.EDGE : (right - left) / 10;
      assert.ok(w > 0 && cy - h / 2 >= -0.01, label);
      assert.ok(cx - half >= left + inset - 0.01 && cx + half <= right - inset + 0.01, label);
      assert.ok(Math.abs(cx - (left + right) / 2) < 0.01, label);
      const lowerEdge = id !== active ? g.viewport.bottom : panel ? g.band : g.playTop - stage.PLAY_GAP;
      assert.ok(cy + h / 2 + stage.STATE <= lowerEdge + 0.01, label);
    }
    if (panel) assert.equal(places.headline, undefined);
    else {
      const { headline, [active]: logo } = places;
      assert.equal(headline.cx, logo.cx);
      assert.ok(headline.top >= logo.cy + logo.h / 2 + stage.STATE);
      assert.ok(headline.top + g.headlineHeight <= g.playTop - stage.PLAY_GAP + 0.01);
      assert.ok(headline.maxWidth <= W * 0.75);
    }
  }
});

test('ready titles are centred above Play, and the chosen logo grows from the setup band', () => {
  for (const [W, H] of SIZES) for (const active of PORTS) {
    const g = geometry(W, H, active, false), places = stage.layout(g);
    const { cy, h } = places[active], [top, bottom] = stage.room(g, active);
    const end = places.headline.top + g.headlineHeight;
    assert.ok(Math.abs((cy - h / 2 - top) - (bottom - end)) < 0.01);
    const setup = stage.layout(geometry(W, H, active, true));
    assert.ok(setup[active].cy - setup[active].h / 2 < 10);
    assert.ok(places[active].w > setup[active].w * 1.5);
  }
});

test('inactive artwork stays centred in the visible pane, excluding the scrollbar and badge', () => {
  for (const active of TITLES) for (const scrollbar of [0, 10, 15]) {
    const viewport = { top: 106, bottom: 564, right: 900 - scrollbar };
    const g = geometry(900, 600, active, true, { playTop: 800, viewport });
    const places = stage.layout(g);
    for (const id of TITLES.filter(id => id !== active)) {
      const [left, right] = g.columns[id].map(pct => Math.min(pct * 9, viewport.right));
      const { cx, cy, w } = places[id];
      assert.equal(cy, (viewport.top + viewport.bottom) / 2);
      assert.equal(cx, (left + right) / 2);
      assert.ok(w <= (right - left) * 0.8);
    }
  }
});

test('titles with a Steam banner, fallback text, tall logos or a wrapped headline still fit', () => {
  for (const [W, H] of SIZES) for (const active of PORTS) {
    const center = W * (active === 'xd' ? 0.5 : 0.375);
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
