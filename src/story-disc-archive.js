'use strict';

// Write an edited file back into the space already allocated to it on the
// player's disc. Nothing moves in the filesystem, not even the next member of
// the archive. Compression matches fsys.lzss, including overlapping copies.
const { entries, lzss } = require('./fsys');

function compress(bytes) {
  const n = bytes.length;
  const heads = new Int32Array(65536).fill(-1), previous = new Int32Array(n);
  for (let i = 0; i < n - 2; i++) {
    const key = (bytes[i] * 257 + bytes[i + 1] * 17 + bytes[i + 2]) & 65535;
    previous[i] = heads[key];
    heads[key] = i;
  }
  // Find a low-cost parse. A literal takes nine bits, a back-reference 17.
  // Limit the candidates per prefix so runs of similar rows remain cheap.
  const bits = new Uint32Array(n + 1), take = new Uint8Array(n), from = new Uint16Array(n);
  for (let i = n - 1; i >= 0; i--) {
    bits[i] = 9 + bits[i + 1];
    take[i] = 1;
    const max = Math.min(18, n - i);
    if (max < 3) continue;
    let best = 2, tries = 0;
    for (let j = previous[i]; j >= 0 && i - j <= 4096 && tries++ < 128; j = previous[j]) {
      if (bytes[j + best] !== bytes[i + best]) continue;
      let m = 0;
      while (m < max && bytes[j + m] === bytes[i + m]) m++;
      for (let k = best + 1; k <= m; k++) {
        const cost = 17 + bits[i + k];
        if (cost <= bits[i]) {
          bits[i] = cost;
          take[i] = k;
          from[i] = (0xfee + j) & 4095;
        }
      }
      if (m === max) break;
      if (m > best) best = m;
    }
  }
  const out = Buffer.alloc(16 + n + Math.ceil(n / 8));
  out.write('LZSS');
  out.writeUInt32BE(n, 4);
  let at = 16;
  for (let i = 0; i < n;) {
    const flags = at++;
    for (let bit = 1; bit < 256 && i < n; bit <<= 1) {
      if (take[i] === 1) {
        out[flags] |= bit;
        out[at++] = bytes[i];
      } else {
        out[at++] = from[i] & 255;
        out[at++] = (from[i] >>> 4 & 0xf0) | (take[i] - 3);
      }
      i += take[i];
    }
  }
  out.writeUInt32BE(at, 8);
  return out.subarray(0, at);
}

function editable(archive) {
  const copies = new Map(), files = entries(archive);
  const table = archive.readUInt32BE(archive.readUInt32BE(0x18));
  const records = files.map((file, i) => {
    const record = archive.readUInt32BE(table + i * 4);
    return { ...file, record, start: archive.readUInt32BE(record + 4), size: archive.readUInt32BE(record + 8),
      stored: archive.readUInt32BE(record + 20), compressed: !!(archive.readUInt32BE(record + 12) & 0x80000000) };
  });
  return {
    get(name, matches) {
      const file = records.find(row => row.name === name && (!matches || matches(row.data())));
      if (!file) throw new Error(`This disc has no matching ${name} file.`);
      if (!copies.has(file)) copies.set(file, Buffer.from(file.data()));
      return copies.get(file);
    },
    finish() {
      const out = Buffer.from(archive);
      for (const [row, bytes] of copies) {
        if (bytes.equals(row.data())) continue;
        const { record, start, size, stored, compressed } = row;
        const data = compressed ? compress(bytes) : bytes;
        const end = Math.min(archive.length - 4, ...records.filter(r => r.start > start).map(r => r.start));
        const room = Math.min(end - start, (stored + 31) & ~31);
        if (bytes.length !== size || !stored || start + stored > end || data.length > room ||
            start < table + files.length * 4 || archive.subarray(start + stored, start + data.length).some(Boolean))
          throw new Error(`The edited ${row.name} data does not fit on this disc. Try fewer changes.`);
        if (compressed && !lzss(data).equals(bytes)) throw new Error('Could not verify the repacked data.');
        out.writeUInt32BE(data.length, record + 20);
        data.copy(out, start);
        if (stored > data.length) out.fill(0, start + data.length, start + stored);
      }
      for (const [row, bytes] of copies) {
        if (!entries(out)[records.indexOf(row)].data().equals(bytes)) throw new Error(`Could not verify ${row.name}.`);
      }
      return out;
    }
  };
}

module.exports = { editable, compress };
