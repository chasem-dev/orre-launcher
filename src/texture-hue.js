'use strict';

// Shared by the pack baker, the story texture worker and the live trainer preview.
(function (root) {
  // Rotate HSV hue without changing value, saturation, transparent pixels or
  // the brightness of neutral highlights. Always work from the original asset.
  function rotate(rgba, degrees) {
    const output = new Uint8Array(rgba);
    for (let i = 0; i < output.length; i += 4) {
      const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
      const low = Math.min(r, g, b), high = Math.max(r, g, b), d = high - low;
      if (!d || !rgba[i + 3]) continue;
      const h = high === r ? (g - b) / d : high === g ? 2 + (b - r) / d : 4 + (r - g) / d;
      const angle = (h + 6 + degrees / 60) % 6;
      const x = Math.round(low + d * (1 - Math.abs(angle % 2 - 1)));
      switch (Math.floor(angle)) {
        case 0: output[i] = high; output[i + 1] = x; output[i + 2] = low; break;
        case 1: output[i] = x; output[i + 1] = high; output[i + 2] = low; break;
        case 2: output[i] = low; output[i + 1] = high; output[i + 2] = x; break;
        case 3: output[i] = low; output[i + 1] = x; output[i + 2] = high; break;
        case 4: output[i] = x; output[i + 1] = low; output[i + 2] = high; break;
        default: output[i] = high; output[i + 1] = low; output[i + 2] = x;
      }
    }
    return output;
  }

  if (typeof module === 'object' && module.exports) module.exports = { rotate };
  else root.coloTextureHue = { rotate };
})(globalThis);
