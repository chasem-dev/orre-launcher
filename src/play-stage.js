'use strict';
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ColoPlayStage = factory();
})(typeof self !== 'undefined' ? self : this, () => {
  const timing = { duration: 750, easing: 'cubic-bezier(.7, 0, .25, 1)' };

  // Fade the old shelf out before the new one rises into place. Keep the
  // horizontal positions on the tabs so each disc animates above its own label.
  function shelfPath(entering) {
    const up = { translate: '-50% 0', opacity: 1, visibility: 'visible' };
    const down = { translate: '-50% 70%', opacity: 0, visibility: 'visible' };
    return entering ? [down, down, up] : [up, down, down];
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

  function shelf($, ids) {
    let animations = [], selected = null;
    function animate(node, frames) {
      animations.push(node.animate(frames, timing));
    }
    return function select(id, motion) {
      const previous = selected;
      if (previous === id) return;
      selected = id;
      for (const animation of animations) animation.cancel();
      animations = [];
      const tween = motion && previous && typeof $('game-picker').animate === 'function';
      const expanded = id === 'legacy', switching = expanded !== (previous === 'legacy');
      const side = ids.indexOf(id) > ids.indexOf(previous) ? 1 : -1;
      const oldDisc = tween && $('disc-' + previous).getBoundingClientRect();
      $('game-art').dataset.active = id;
      $('classics').setAttribute('aria-pressed', String(!expanded));
      $('expanded').setAttribute('aria-pressed', String(expanded));
      $('game-prev').hidden = $('game-next').hidden = expanded;
      // The GitHub disc opens a dialog and never becomes the selected game.
      $('github-open').inert = !expanded;
      for (const name of ids) {
        const tab = $('game-' + name), active = name === id;
        tab.inert = (name === 'legacy') !== expanded;
        tab.setAttribute('aria-pressed', String(active));
        $('game-art-' + name).classList.toggle('selected', active);
        $('game-mark-' + name).classList.toggle('selected', active);
      }
      if (!tween) return;
      if (switching) animate($('github-open'), shelfPath(expanded));
      const newDisc = $('disc-' + id).getBoundingClientRect();
      const title = $('game-titles').getBoundingClientRect();
      for (const name of ids) {
        if (switching) animate($('game-' + name), shelfPath((name === 'legacy') === expanded));
        else if (name === id || name === previous) {
          const sizes = [{ transform: 'translateY(15%) scale(.69)', opacity: .88 }, { transform: 'translateY(0) scale(1)', opacity: 1 }];
          animate($('disc-' + name), name === id ? sizes : sizes.reverse());
        }
      }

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
  return { shelf, shelfPath, logoPath };
});
