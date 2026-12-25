'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ColoPlayStage = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const timing = { duration: 750, easing: 'cubic-bezier(.7, 0, .25, 1)' };

  // Keep the other titles in story order around the selected disc.
  function slot(index, active) {
    return (index - active + 4) % 3 - 1;
  }

  function discPath(from, to) {
    const at = (x, y = 0, opacity = 1) => ({ transform: `translate(${x * 100}%, ${y}%)`, opacity });
    // The far disc goes around the back instead of crossing the selected one.
    if (Math.abs(to - from) === 2)
      return [at(from), at(from * 1.18, 6, 0), at(to * 1.18, 6, 0), at(to)];
    return [at(from), at((from + to) / 2, -6), at(to)];
  }

  function logoPath(title, disc, side) {
    // The title grows out of the printed logo on the small disc. Bend the
    // incoming and outgoing paths away from each other as they pass.
    const x = disc.left + disc.width / 2 - title.left - title.width / 2;
    const y = disc.top + disc.height * .72 - title.top - title.height / 2;
    const scale = disc.width * .68 / title.width;
    const at = (dx, dy, size, opacity) => ({ transform: `translate(${dx}px, ${dy}px) scale(${size})`, opacity });
    return [at(x, y, scale, 0), at(x, y, scale, 0),
      at(x * .64 + side * disc.width, y * .64, .42, .75), at(x * .33, y * .33, .7, 1), at(0, 0, 1, 1)];
  }

  function carousel($, ids) {
    let animations = [], selected = -1;
    function animate(node, frames) {
      animations.push(node.animate(frames, timing));
    }
    return function select(id, motion) {
      const before = selected;
      selected = ids.indexOf(id);
      if (before === selected) return;
      for (const animation of animations) animation.cancel();
      animations = [];
      const tween = motion && before >= 0 && typeof $('game-picker').animate === 'function';
      const previous = ids[before], side = slot(selected, before);
      const newDisc = tween && $('disc-' + id).getBoundingClientRect();
      $('game-art').dataset.active = id;
      ids.forEach((name, index) => {
        const tab = $('game-' + name), active = index === selected;
        tab.dataset.slot = String(slot(index, selected));
        tab.setAttribute('aria-pressed', String(active));
        $('game-art-' + name).classList.toggle('selected', active);
        $('game-mark-' + name).classList.toggle('selected', active);
      });
      if (!tween) return;
      const oldDisc = $('disc-' + previous).getBoundingClientRect();
      const title = $('game-titles').getBoundingClientRect();
      ids.forEach((name, index) => {
        const active = index === selected;
        animate($('game-' + name), discPath(slot(index, before), slot(index, selected)));
        if (active || index === before) {
          const sizes = [{ transform: 'translateY(15%) scale(.69)', opacity: .88 }, { transform: 'translateY(0) scale(1)', opacity: 1 }];
          animate($('disc-' + name), active ? sizes : sizes.reverse());
        }
      });

      // Keep both paintings edge to edge during the wipe. The outgoing
      // painting stays underneath until the new one covers the window.
      const from = side === 1 ? 'inset(0 0 0 100%)' : 'inset(0 100% 0 0)';
      animate($('game-art-' + previous), [{ opacity: 1 }, { opacity: 1 }]);
      animate($('game-art-' + id), [{ clipPath: from }, { clipPath: 'inset(0 0 0 0)' }]);
      animate($('scene-' + previous), [{ transform: 'none' }, { transform: `translateX(${-side * 10}%)` }]);
      animate($('scene-' + id), [{ transform: `translateX(${side * 10}%)` }, { transform: 'none' }]);

      if (title.width && title.height) {
        animate($('game-mark-' + previous), logoPath(title, oldDisc, -side).reverse());
        animate($('game-mark-' + id), logoPath(title, newDisc, side));
      }
      for (const name of ['home-headline', 'launch-panel'])
        animate($(name), [{ opacity: 1 }, { opacity: 0 }, { opacity: 0 }, { opacity: 1 }]);
    };
  }
  return { carousel, slot, discPath, logoPath };
});
